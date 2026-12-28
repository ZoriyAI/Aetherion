#!/usr/bin/env python3
"""Package the built upstream signalling JS and npm production dependencies.

Prepare a runtime directory with runtime-package.json and runtime-package-lock.json
copied to package.json and package-lock.json, then run npm ci --omit=dev there.
Copy the upstream built SignallingWebServer/dist directory into that directory.
"""
import argparse
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo

parser = argparse.ArgumentParser()
parser.add_argument('runtime', type=Path)
parser.add_argument('output', type=Path)
args = parser.parse_args()
root = args.runtime.resolve()
for required in ('dist/index.js', 'node_modules/@epicgames-ps/lib-pixelstreamingsignalling-ue5.8/package.json', 'package.json', 'package-lock.json'):
    if not (root / required).is_file():
        parser.error('Missing runtime file: ' + required)
with ZipFile(args.output, 'w', compression=ZIP_DEFLATED, compresslevel=6) as archive:
    for path in sorted(root.rglob('*')):
        rel = path.relative_to(root)
        if not path.is_file() or path.is_symlink() or '.bin' in rel.parts:
            continue
        info = ZipInfo(rel.as_posix(), (2026, 12, 28, 0, 0, 0))
        info.compress_type = ZIP_DEFLATED
        info.external_attr = 0o644 << 16
        archive.writestr(info, path.read_bytes())
with ZipFile(args.output) as archive:
    if archive.testzip():
        raise ValueError('Runtime ZIP failed CRC check')
