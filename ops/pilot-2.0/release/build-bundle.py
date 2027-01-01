#!/usr/bin/env python3
"""Build the portable PC release from the packaged JVM and existing LAN client."""
import argparse
import hashlib
import shlex
from pathlib import Path
import subprocess
from zipfile import ZIP_DEFLATED, ZipFile

ROOT = Path(__file__).resolve().parents[3]
HERE = Path(__file__).resolve().parent
LAN = ROOT / 'ops/pilot-2.0/lan'
CLIENT = ROOT / 'pilot-v2/mobile-shell/src/browser'
LAN_FILES = (
    'run.sh', 'preview.mjs', 'distribution.py', 'access.mjs', 'boundary.mjs',
    'operator-log.mjs', 'campaign-access.mjs', 'campaign-stream.mjs', 'campaign-voice.mjs', 'campaign-voice-parts.mjs', 'public-art.mjs', 'table-access.mjs',
    'world-architect.mjs', 'local-model-recovery.mjs', 'world-variety.mjs', 'world-object-options.mjs', 'world-choice-port.mjs', 'world-research.mjs', 'world-setting.mjs', 'world-species.mjs', 'world-quality.mjs',
    'world-appearances.mjs', 'world-names.mjs', 'world-idea.mjs', 'campaign.webmanifest',
    'index.html', 'app.js', 'view.js', 'launch.css', 'messages.json', 'art/NOTICE.md',
)


def public_artwork(data):
    """Omit Blender's File text chunk without decoding or re-encoding the texture."""
    signature = b"\x89PNG\r\n\x1a\n"
    if not data.startswith(signature):
        raise ValueError("Invalid PNG signature")
    offset = len(signature)
    result = bytearray(signature)
    while offset + 12 <= len(data):
        size = int.from_bytes(data[offset:offset+4], "big")
        end = offset + 12 + size
        if end > len(data):
            break
        kind = data[offset+4:offset+8]
        if not (kind in (b"tEXt", b"zTXt", b"iTXt") and data[offset+8:end-4].startswith(b"File\0")):
            result.extend(data[offset:end])
        if kind == b"IEND" and end == len(data) and not size:
            return bytes(result)
        offset = end
    raise ValueError("Truncated or invalid PNG")


def build(server_zip, output, version, unreal_runtime=None, local_model_key_file=None, local_data_home=None):
    checksum = hashlib.sha256(server_zip.read_bytes()).hexdigest()
    prefix = f'Aetherion-Pilot2-{version}'
    with ZipFile(output, 'w', compression=ZIP_DEFLATED, compresslevel=3) as archive:
        def add(source, name):
            if (name.startswith("unreal/Content/TableArt/") or name == "lan/art/TurnSeal.png") and source.suffix.lower() == ".png":
                archive.writestr(f"{prefix}/{name}", public_artwork(source.read_bytes()))
            else:
                archive.write(source, f'{prefix}/{name}')
        add(HERE / 'prepare-voice-tls.py', 'prepare-voice-tls.py')
        for name in ('speech-start.mjs', 'speech-worker.py', 'speech_profile.py', 'gm_russian.py', 'gm_prosody.py', 'gm_timbre.py', 'gm-narrator.py'):
            add(ROOT / 'scripts' / name, 'scripts/' + name)
        add(HERE / 'narrator.example.json', 'config/narrator.example.json')
        add(ROOT / 'unreal/Content/TableArt/TurnSeal.png', 'lan/art/TurnSeal.png')
        add(HERE / 'voice.example.json', 'config/voice.example.json')
        # One source lock shared by every bundle shape; do not maintain a second copy.
        add(ROOT / 'pilot-v2/verification/planning/requirements-lock.txt', 'config/optimizer-requirements-lock.txt')
        for name in ('start.sh', 'start-unreal-stream.sh', 'build-unreal.sh', 'README-RU.md', 'CONFIGURATION-RU.md', 'configure-jev.py', 'prepare-jev.py', 'prepare-optimizer.sh'):
            add(HERE / name, name)
        for source in sorted((HERE / 'unreal-stream').rglob('*')):
            if source.is_file() and '__pycache__' not in source.parts:
                add(source, 'unreal-stream/' + source.relative_to(HERE / 'unreal-stream').as_posix())
        # Already compressed; avoid recompressing the JVM distribution.
        from zipfile import ZIP_STORED
        archive.write(server_zip, f'{prefix}/server-app-2.0.0-dev.zip', compress_type=ZIP_STORED)
        archive.writestr(f'{prefix}/release-version.txt', version + '\n')
        archive.writestr(f'{prefix}/server-app.sha256', checksum + '  server-app-2.0.0-dev.zip\n')
        archive.write(ROOT / 'pilot-v2/scripts/install-recall.py', f'{prefix}/install-recall.py')
        environment = (HERE / 'server.env').read_text(encoding='utf-8')
        if local_model_key_file:
            environment += "\n# Existing local model key path, without key contents.\n"
            environment += "AETHERION_AI_KEY_FILE=" + shlex.quote(str(local_model_key_file.resolve())) + "\n"
        if local_data_home:
            environment += '\nAETHERION_PREVIEW_HOME="${AETHERION_PREVIEW_HOME:-' + str(local_data_home.resolve()) + '}"\n'
        archive.writestr(f'{prefix}/config/server.env', environment)
        archive.write(HERE / 'jev-template.json', f'{prefix}/config/jev.json')
        for name in ('reference-local.json', 'knowledge-tools-public.json'):
            archive.write(ROOT / 'pilot-v2/examples' / name, f'{prefix}/config/{name}')
        for name in LAN_FILES:
            add(LAN / name, 'lan/' + name)
        for source in sorted((LAN / 'art').iterdir()):
            if source.is_file() and source.name != 'NOTICE.md':
                add(source, 'lan/art/' + source.name)
        for source in sorted(CLIENT.iterdir()):
            if source.is_file():
                add(source, 'lan/browser/' + source.name)
        # Ship the editable Unreal project and Blender source, without engine
        # build products or editor-generated caches.
        archive.write(ROOT / 'locales/canonical/ui.json', f'{prefix}/locales/canonical/ui.json')
        if unreal_runtime is not None:
            if not (unreal_runtime / 'Aetherion.sh').is_file() or not (
                unreal_runtime / 'Aetherion/Binaries/Linux/Aetherion'
            ).is_file():
                raise ValueError('Expected a staged Linux Aetherion runtime')
            for source in sorted(unreal_runtime.rglob('*')):
                if source.is_file():
                    archive.write(source, f'{prefix}/unreal-runtime/{source.relative_to(unreal_runtime).as_posix()}')
        unreal = ROOT / 'unreal'
        for name in ('Aetherion.uproject', 'README-RU.md', 'README-TABLE-RU.md', 'architecture.cue'):
            add(unreal / name, 'unreal/' + name)
        for directory in ('Config', 'Source', 'Content', 'ArtSource', 'art-pipeline', 'Scripts'):
            for source in sorted((unreal / directory).rglob('*')):
                if source.is_file() and '__pycache__' not in source.parts and not source.name.endswith(('.pyc', '.blend1')):
                    add(source, 'unreal/' + source.relative_to(unreal).as_posix())
    with ZipFile(output) as archive:
        if archive.testzip() is not None:
            raise ValueError('Invalid release archive')
    print(f'{output} sha256={hashlib.sha256(output.read_bytes()).hexdigest()}')


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--server-zip', required=True, type=Path)
    parser.add_argument('--output', required=True, type=Path)
    parser.add_argument('--version', required=True)
    parser.add_argument('--local-model-key-file', type=Path, help='Existing local gateway key path, never its contents')
    parser.add_argument('--local-data-home', type=Path, help='Existing game data directory for this machine')
    parser.add_argument('--unreal-runtime', type=Path, help='Optional staged Linux Unreal runtime directory')
    args = parser.parse_args()
    if not args.version or any(c not in 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789.-' for c in args.version):
        parser.error('Invalid version')
    if args.version != 'ci':
        subprocess.run(
            ['python3', '-B', str(ROOT / 'scripts/project-memory.py'), '--release-check', args.version],
            cwd=ROOT, check=True,
        )
    build(args.server_zip, args.output, args.version, args.unreal_runtime, args.local_model_key_file, args.local_data_home)
