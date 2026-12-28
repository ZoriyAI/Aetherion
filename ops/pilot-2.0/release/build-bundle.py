#!/usr/bin/env python3
"""Build the portable PC release from the packaged JVM and existing LAN client."""
import argparse
import hashlib
from pathlib import Path
import subprocess
from zipfile import ZIP_DEFLATED, ZipFile

ROOT = Path(__file__).resolve().parents[3]
HERE = Path(__file__).resolve().parent
LAN = ROOT / 'ops/pilot-2.0/lan'
CLIENT = ROOT / 'pilot-v2/mobile-shell/src/browser'
LAN_FILES = (
    'run.sh', 'preview.mjs', 'distribution.py', 'access.mjs', 'boundary.mjs',
    'campaign-access.mjs', 'campaign-stream.mjs', 'table-access.mjs',
    'index.html', 'app.js', 'view.js', 'launch.css', 'messages.json', 'art/NOTICE.md',
)


def build(server_zip, output, version):
    checksum = hashlib.sha256(server_zip.read_bytes()).hexdigest()
    prefix = f'Aetherion-Pilot2-{version}'
    with ZipFile(output, 'w', compression=ZIP_DEFLATED, compresslevel=3) as archive:
        def add(source, name):
            archive.write(source, f'{prefix}/{name}')
        for name in ('start.sh', 'start-unreal-stream.sh', 'build-unreal.sh', 'README-RU.md', 'CONFIGURATION-RU.md', 'configure-jev.py'):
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
        archive.write(HERE / 'server.env', f'{prefix}/config/server.env')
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
    args = parser.parse_args()
    if not args.version or any(c not in 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789.-' for c in args.version):
        parser.error('Invalid version')
    if args.version != 'ci':
        subprocess.run(
            ['python3', '-B', str(ROOT / 'scripts/project-memory.py'), '--release-check', args.version],
            cwd=ROOT, check=True,
        )
    build(args.server_zip, args.output, args.version)
