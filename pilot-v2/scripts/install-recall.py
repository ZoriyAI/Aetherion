#!/usr/bin/env python3
"""Install optional local CPU recall, or check it without filesystem writes."""
import argparse
import hashlib
import io
import json
import os
from pathlib import Path
import platform
import shutil
import subprocess
import sys
import urllib.request
import uuid
import zipfile

REVISION = "e8f8c211226b894fcb81acc59f3b34ba3efd5f42"
MODEL_URL = "https://huggingface.co/sentence-transformers/paraphrase-multilingual-MiniLM-L12-v2/resolve/" + REVISION
WHEEL_URL = ("https://files.pythonhosted.org/packages/6f/ad/6afd073b0f817b3e03f9e37ad626ae341805891f23c74b5292818f49ac63/"
             "sqlite_vec-0.1.9-py3-none-manylinux_2_17_x86_64.manylinux2014_x86_64.manylinux1_x86_64.whl")
WHEEL_SHA = "1515727990b49e79bcaf75fdee2ffc7d461f8b66905013231251f1c8938e7786"
PINS = dict(item.split("==") for item in """
tokenizers==0.22.2 onnxruntime==1.24.4 numpy==2.4.3
PyYAML==6.0.5 anyio==4.16.0 certifi==2026.11.20 click==8.5.1 filelock==4.7.0
flatbuffers==26.12.11 fsspec==2026.9.0 h11==0.16.0 hf-xet==1.8.2 httpcore==1.0.9
httpx==0.29.0 huggingface_hub==1.33.0 idna==3.22 mpmath==1.3.0 packaging==26.4
protobuf==7.37.1 sympy==1.14.0 tqdm==4.70.2 typing_extensions==4.16.0
""".split())
ARTIFACTS = (
    ("sqlite-vec/0.1.9/linux-x86_64/vec0.so", "5923730861b86c707cca5602b5f91092f9e52a46706dbc6e269fd4bb9c4498e8",
     WHEEL_URL, WHEEL_SHA),
    ("minilm-e8f8c21/model.onnx", "98a01d88b7de996cdea58c32ca71208c09968d143798814b2ea09d3439dc334f",
     MODEL_URL + "/onnx/model_quint8_avx2.onnx", None),
    ("minilm-e8f8c21/tokenizer.json", "2c3387be76557bd40970cec13153b3bbf80407865484b209e655e5e4729076b8",
     MODEL_URL + "/tokenizer.json", None),
)
PROBE = """
import importlib.metadata as m, json, sys
assert sys.version_info[:2] == (3, 12), 'Python 3.12 required'
pins = json.loads(sys.argv[1])
actual = {name: m.version(name) for name in pins}
assert actual == pins, 'Installed package versions differ from pins: ' + repr(actual)
print(json.dumps({'python': sys.version.split()[0], 'packages': actual}, sort_keys=True))
"""
HEALTH = """
import json, sqlite3, sys
from pathlib import Path
import numpy as np
import onnxruntime as ort
from tokenizers import Tokenizer
root = Path(sys.argv[1])
model = root / 'minilm-e8f8c21'
tok = Tokenizer.from_file(str(model / 'tokenizer.json'))
tok.enable_truncation(max_length=128)
tok.enable_padding(pad_id=tok.token_to_id('<pad>') or 0, pad_token='<pad>')
texts = ['Партия нашла ключ у старого моста.', 'The party found a key by the old bridge.',
         'Партия нашла ключ у старого моста.']
enc = tok.encode_batch(texts)
tensors = {'input_ids': [x.ids for x in enc], 'attention_mask': [x.attention_mask for x in enc],
           'token_type_ids': [x.type_ids for x in enc]}
options = ort.SessionOptions()
options.intra_op_num_threads = 2
options.inter_op_num_threads = 1
session = ort.InferenceSession(str(model / 'model.onnx'), sess_options=options, providers=['CPUExecutionProvider'])
assert session.get_providers() == ['CPUExecutionProvider'], 'Unexpected execution provider'
feed = {item.name: np.array(tensors[item.name], dtype=np.int64) for item in session.get_inputs()}
hidden = session.run(None, feed)[0]
mask = feed['attention_mask'][..., None].astype(np.float32)
vectors = (hidden * mask).sum(axis=1) / mask.sum(axis=1)
vectors /= np.linalg.norm(vectors, axis=1, keepdims=True)
assert vectors.shape == (3, 384) and np.isfinite(vectors).all(), 'Invalid embedding output'
assert np.allclose(vectors[0], vectors[2], atol=1e-6), 'Repeated text embedding changed'
assert np.allclose(np.linalg.norm(vectors, axis=1), 1, atol=1e-5), 'Not normalized'
similarity = float(vectors[0] @ vectors[1])
assert similarity > 0.4, 'Multilingual semantic smoke failed'
with sqlite3.connect(':memory:') as db:
    db.enable_load_extension(True)
    try:
        db.load_extension(str(root / 'sqlite-vec/0.1.9/linux-x86_64/vec0.so'))
    finally:
        db.enable_load_extension(False)
    version = db.execute('SELECT vec_version()').fetchone()[0]
    assert version == 'v0.1.9', 'sqlite-vec version mismatch'
    blobs = [v.astype('<f4').tobytes() for v in vectors]
    same, cross = db.execute('SELECT vec_distance_cosine(?,?), vec_distance_cosine(?,?)',
                            (blobs[0], blobs[2], blobs[0], blobs[1])).fetchone()
    assert abs(same) < 1e-5 and abs(cross - (1 - similarity)) < 1e-5, 'Vector SQL mismatch'
print(json.dumps({'sqlite': sqlite3.sqlite_version, 'sqlite_vec': version, 'dimensions': 384,
                  'provider': session.get_providers(), 'cross_language_similarity': similarity,
                  'self_distance': same, 'cross_distance': cross}, sort_keys=True))
"""


def digest(path):
    checksum = hashlib.sha256()
    with path.open("rb") as source:
        for block in iter(lambda: source.read(1024 * 1024), b""):
            checksum.update(block)
    return checksum.hexdigest()


def require_platform():
    if platform.system() != "Linux" or platform.machine() != "x86_64":
        raise RuntimeError("Only Linux x86_64 is supported")
    flags = [line.split(":", 1)[1].split() for line in Path("/proc/cpuinfo").read_text().splitlines()
             if line.startswith("flags")]
    if not flags or any("avx2" not in row for row in flags):
        raise RuntimeError("Every available CPU must expose AVX2")


def safe_path(prefix, relative):
    path = prefix / relative
    for ancestor in (path, *path.parents):
        if ancestor.is_symlink():
            raise RuntimeError("Refusing symlink in managed artifact path: " + str(ancestor))
    return path


def child(python, code, *args):
    env = {k: v for k, v in os.environ.items() if not k.startswith(("PYTHON", "HF_", "TOKENIZERS_"))}
    env.update(HF_HUB_OFFLINE="1", HF_HUB_DISABLE_TELEMETRY="1", TOKENIZERS_PARALLELISM="false")
    result = subprocess.run([str(python), "-I", "-B", "-c", code, *args], check=False,
                            capture_output=True, text=True, env=env, timeout=180)
    if result.returncode:
        raise RuntimeError("Local Python check failed: " + result.stderr.strip())
    return json.loads(result.stdout)


def preflight(prefix, check):
    missing = []
    for relative, expected, _, _ in ARTIFACTS:
        path = safe_path(prefix, relative)
        if path.exists() and (not path.is_file() or digest(path) != expected):
            raise RuntimeError("Existing artifact differs; preserved without overwrite: " + str(path))
        if not path.exists():
            missing.append(relative)
    cpu = safe_path(prefix, "minilm-e8f8c21/cpu")
    python = cpu / "bin/python"
    packages = child(python, PROBE, json.dumps(PINS)) if cpu.exists() else None
    if check and (missing or packages is None):
        raise RuntimeError("Optional recall is incomplete: " + repr(missing) + "; cpu=" + str(cpu.exists()))
    return missing, python, packages


class HttpsRedirects(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, request, response, code, message, headers, url):
        if not url.startswith("https://"):
            raise RuntimeError("Download redirect must preserve HTTPS")
        return super().redirect_request(request, response, code, message, headers, url)


def download(prefix, url, expected):
    directory = safe_path(prefix, "downloads")
    directory.mkdir(parents=True, exist_ok=True)
    path = directory / (uuid.uuid4().hex + ".part")
    total = 0
    opener = urllib.request.build_opener(HttpsRedirects())
    with opener.open(url, timeout=120) as response, path.open("xb") as target:
        if not response.url.startswith("https://"):
            raise RuntimeError("Download redirected away from HTTPS")
        while block := response.read(1024 * 1024):
            total += len(block)
            if total > 512 * 1024 * 1024:
                raise RuntimeError("Download exceeds 512 MiB; partial artifact retained")
            target.write(block)
    if digest(path) != expected:
        raise RuntimeError("Downloaded checksum differs; retained: " + str(path))
    return path


def install_artifacts(prefix, missing):
    for relative, expected, url, archive_sha in ARTIFACTS:
        if relative not in missing:
            continue
        source = download(prefix, url, archive_sha or expected)
        if archive_sha:
            with zipfile.ZipFile(source) as archive:
                names = [name for name in archive.namelist() if name == "sqlite_vec/vec0.so"]
                if len(names) != 1:
                    raise RuntimeError("Pinned wheel has no unique sqlite_vec/vec0.so")
                payload = archive.read(names[0])
            if hashlib.sha256(payload).hexdigest() != expected:
                raise RuntimeError("Library checksum differs inside pinned wheel")
        else:
            payload = source.read_bytes()
        target = safe_path(prefix, relative)
        target.parent.mkdir(parents=True, exist_ok=True)
        with target.open("xb") as output:
            shutil.copyfileobj(io.BytesIO(payload), output)
        if digest(target) != expected:
            raise RuntimeError("Installed artifact checksum differs: " + str(target))


def install_cpu(prefix, python):
    uv = shutil.which("uv")
    if not uv:
        raise RuntimeError("uv is required; install it separately using the official Astral instructions")
    work = safe_path(prefix, ".uv")
    (work / "tmp").mkdir(parents=True, exist_ok=True)
    env = {k: v for k, v in os.environ.items() if not k.startswith(("UV_", "PIP_", "PYTHON")) and k != "VIRTUAL_ENV"}
    env.update(UV_CACHE_DIR=str(work / "cache"), UV_PYTHON_INSTALL_DIR=str(work / "python"),
               UV_PYTHON_CACHE_DIR=str(work / "python-cache"), UV_PYTHON_INSTALL_BIN="0", TMPDIR=str(work / "tmp"),
               UV_PYTHON_BIN_DIR=str(work / "bin"), UV_LINK_MODE="copy")
    subprocess.run([uv, "--no-config", "venv", "--python", "3.12", str(python.parent.parent)],
                   check=True, env=env, cwd=prefix)
    subprocess.run([uv, "--no-config", "pip", "install", "--only-binary", ":all:", "--python", str(python),
                    "--default-index", "https://pypi.org/simple", *[f"{k}=={v}" for k, v in PINS.items()]],
                   check=True, env=env, cwd=prefix)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--check", action="store_true", help="Read-only, offline hashes, Python, ONNX and sqlite-vec healthcheck")
    parser.add_argument("--prefix", type=Path, default=Path.home() / ".local/share/Aetherion/pilot-v2")
    args = parser.parse_args()
    require_platform()
    prefix = Path(os.path.abspath(args.prefix.expanduser()))
    missing, python, packages = preflight(prefix, args.check)
    if not args.check:
        if packages is None and not shutil.which("uv"):
            raise RuntimeError("uv is required for a new CPU environment; no installation started")
        install_artifacts(prefix, missing)
        if packages is None:
            prefix.mkdir(parents=True, exist_ok=True)
            install_cpu(prefix, python)
        _, python, packages = preflight(prefix, True)
    result = child(python, HEALTH, str(prefix))
    print(json.dumps({"status": "ok", "mode": "check" if args.check else "install", "prefix": str(prefix),
                      "artifacts": {name: sha for name, sha, _, _ in ARTIFACTS}, "runtime": packages,
                      "health": result}, ensure_ascii=False, sort_keys=True))


if __name__ == "__main__":
    try:
        main()
    except (OSError, RuntimeError, ValueError, subprocess.SubprocessError, zipfile.BadZipFile) as error:
        print(json.dumps({"status": "failed", "error": str(error)}, ensure_ascii=False), file=sys.stderr)
        raise SystemExit(1) from error
