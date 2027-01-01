"""Local Qwen synthesis for an approved Russian narrator. No campaign storage."""
import hashlib
import json
import logging
import os
import subprocess
import sys
import time
from pathlib import Path

from gm_russian import prepare_russian, prepared_phrases
from gm_prosody import OfflineProsody

LOG = logging.getLogger("gm.timbre")
MODEL = "Qwen3-TTS-12Hz-1.7B-Base"
RATE = 24000
MAX_INPUT = 1800


def qwen_spelling(annotated):
    """Qwen reads U+0301 as a sound. Keep contextual ё and ordinary spelling."""
    return annotated.replace("\u0301", "")


def voice_settings(path):
    """Bind a single narrator to a verified local reference and transcript."""
    data = json.loads(Path(path).read_text(encoding="utf-8"))
    if set(data) - {"model", "implementation", "reference", "sha256", "transcript",
                    "port", "pronunciations", "device", "checkSpeechPort", "accentModel"}:
        raise ValueError("unexpected_voice_options")
    for key in ("port", "checkSpeechPort"):
        if type(data.get(key)) is not int or not 1024 <= data[key] <= 65535:
            raise ValueError("invalid_local_port")
    if data["port"] == data["checkSpeechPort"] or data.get("device") not in ("cuda:0", "cpu"):
        raise ValueError("invalid_voice_route")
    model, source, ref = (Path(data[k]) for k in ("model", "implementation", "reference"))
    if not all(p.is_absolute() for p in (model, source, ref)):
        raise ValueError("absolute_paths_required")
    if model.name != MODEL or not (model / "config.json").is_file() or not (source / "qwen_tts/__init__.py").is_file():
        raise ValueError("local_model_unavailable")
    if not ref.is_file() or ref.stat().st_size > 4_000_000 or hashlib.sha256(ref.read_bytes()).hexdigest() != data["sha256"]:
        raise ValueError("wrong_reference")
    if not isinstance(data["transcript"], str) or not 5 <= len(data["transcript"].strip()) <= 400:
        raise ValueError("invalid_transcript")
    if "accentModel" in data and (not isinstance(data["accentModel"], str)
                                  or not Path(data["accentModel"]).is_absolute()):
        raise ValueError("invalid_accent_model")
    prepare_russian("Проверка.", data.get("pronunciations"))
    return data


def mastered_pcm(samples, rate):
    """Match the teaser dialogue chain. Return bounded mono 48 kHz PCM."""
    import numpy as np
    signal = np.asarray(samples, dtype=np.float32)
    if signal.ndim != 1 or rate != RATE or not rate // 4 < signal.size < rate * 25:
        raise ValueError("duration_or_shape")
    if not np.isfinite(signal).all() or np.max(np.abs(signal)) < .001:
        raise ValueError("invalid_samples")
    signal = signal / max(1., np.max(np.abs(signal)) * 1.04)
    result = subprocess.run([
        "ffmpeg", "-nostdin", "-v", "error", "-threads", "1", "-f", "f32le",
        "-ar", str(rate), "-ac", "1", "-i", "pipe:0", "-af",
        "highpass=f=65,loudnorm=I=-16.2:LRA=8:TP=-2.2", "-ar", "48000",
        "-ac", "1", "-f", "f32le", "pipe:1",
    ], input=signal.astype("<f4").tobytes(), capture_output=True, timeout=5, check=True)
    audio = np.frombuffer(result.stdout, dtype="<f4")
    if not np.isfinite(audio).all() or len(audio) < 12000 or np.max(np.abs(audio)) < .001:
        raise ValueError("invalid_master")
    windows = len(audio) // 480
    level = np.sqrt(np.mean(audio[:windows * 480].reshape(-1, 480) ** 2, axis=1))
    active = np.flatnonzero(level > .003)
    if not len(active):
        raise ValueError("silent_master")
    out = audio[max(0, active[0]-9)*480:(active[-1]+18)*480].copy()
    out[:800] *= np.linspace(0, 1, 800)
    out[-1100:] *= np.linspace(1, 0, 1100)
    return (np.clip(out, -.98, .98) * 32767).astype("<i2").tobytes()


class Narrator:
    """One resident model, one immutable synthetic prompt, one utterance at a time."""
    def __init__(self, settings):
        os.environ.update(HF_HUB_OFFLINE="1", TRANSFORMERS_OFFLINE="1", TOKENIZERS_PARALLELISM="false")
        sys.path.insert(0, settings["implementation"])
        import numpy as np
        import torch
        from qwen_tts import Qwen3TTSModel
        torch.set_num_threads(4)
        torch.set_num_interop_threads(1)
        device = settings["device"]
        if device.startswith("cuda") and torch.cuda.mem_get_info()[0] < 5500 * 1024 ** 2:
            raise RuntimeError("gpu_space")
        start = time.monotonic()
        self.pronunciations = settings.get("pronunciations") or {}
        self.prosody = OfflineProsody(settings["accentModel"]) if "accentModel" in settings else None
        self.model = Qwen3TTSModel.from_pretrained(
            settings["model"], device_map=device,
            dtype=torch.bfloat16 if device.startswith("cuda") else torch.float32,
            attn_implementation="sdpa", local_files_only=True)
        with torch.inference_mode():
            self.prompt = self.model.create_voice_clone_prompt(
                ref_audio=settings["reference"], ref_text=settings["transcript"],
                x_vector_only_mode=False)
            probe, rate = self.model.model.speech_tokenizer.decode([{"audio_codes": self.prompt[0].ref_code}])
            if rate != RATE or not np.isfinite(probe[0]).all() or np.max(np.abs(probe[0])) < .001:
                raise RuntimeError("decoder_invalid")
        LOG.info("ready model=%s ref=%s device=%s seconds=%.2f", MODEL, settings["sha256"][:12],
                 device, time.monotonic() - start)

    def phrases(self, text):
        """Split after game notation expands. Annotate the entire request before splitting."""
        if not isinstance(text, str) or not 0 < len(text.strip()) <= MAX_INPUT:
            raise ValueError("invalid_text")
        prepared = prepare_russian(text, self.pronunciations)
        if not prepared or not any(c.isalnum() for c in prepared):
            raise ValueError("empty_speech")
        if self.prosody:
            prepared = self.prosody.apply(prepared, self.pronunciations)
        prepared = qwen_spelling(prepared)
        return [prepared] if len(prepared) <= 135 else prepared_phrases(prepared, 135)

    def speak(self, text, attempt=0, *, check=None):
        """Stop discarded speech at a talker step. Never send a partial clip."""
        parts = self.phrases(text)
        if check is None:
            deadline = time.monotonic() + 39
            def check():
                if time.monotonic() >= deadline:
                    raise TimeoutError("narration_deadline")
        check()
        # The installed Qwen wrapper filters generate kwargs, including stopping_criteria.
        # A request-scoped PyTorch hook checks the actual autoregressive loop.
        def before_step(module, inputs):
            check()
        samples = []
        with self.model.model.talker.register_forward_pre_hook(before_step):
            for index, phrase in enumerate(parts):
                check()
                samples.append(self._synthesize(phrase, attempt + 2 * index))
        check()
        return bytes(4800).join(samples)

    def _synthesize(self, prepared, attempt):
        import torch
        with torch.inference_mode():
            torch.manual_seed(934612 + attempt)
            waves, rate = self.model.generate_voice_clone(
                text=prepared, language="Russian", voice_clone_prompt=self.prompt,
                max_new_tokens=300, do_sample=True, top_p=.95, top_k=50,
                temperature=.58, repetition_penalty=1.05,
            )
        if len(waves) != 1 or len(waves[0]) >= rate * 23.8:
            raise ValueError("generation_incomplete")
        return mastered_pcm(waves[0], rate)
