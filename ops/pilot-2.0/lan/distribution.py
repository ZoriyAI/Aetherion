"""Reuse a verified extraction. Never remove an existing launch or touch saves."""
import hashlib
import os
from pathlib import Path
import stat
import sys
import tempfile
from zipfile import ZipFile


def digest(stream):
    h = hashlib.sha256()
    for block in iter(lambda: stream.read(128 * 1024), b''):
        h.update(block)
    return h.hexdigest()


def prepare(archive, root, expected):
    with archive.open('rb') as source:
        if digest(source) != expected:
            raise ValueError('distribution checksum mismatch')
        with ZipFile(source) as z:
            entries = {e.filename for e in z.infolist() if not e.is_dir()}
            if len(entries) != sum(not e.is_dir() for e in z.infolist()):
                raise ValueError('duplicate archive entry')
            for e in z.infolist():
                path = Path(e.filename)
                if not path.parts or path.parts[0] != 'server-app-2.0.0-dev' or '..' in path.parts or stat.S_ISLNK(e.external_attr >> 16):
                    raise ValueError('unexpected distribution path')
            dest = root / 'distribution'
            if not dest.exists():
                scratch = Path(tempfile.mkdtemp(prefix='prepare-', dir=root))
                z.extractall(scratch)
                os.rename(scratch, dest)
            if dest.is_symlink() or not dest.is_dir():
                raise ValueError('unexpected cache root')
            files = set()
            for item in dest.rglob('*'):
                if item.is_symlink() or not (item.is_dir() or item.is_file()):
                    raise ValueError('unexpected cache entry')
                if item.is_file():
                    files.add(item.relative_to(dest).as_posix())
            if files != entries:
                raise ValueError('distribution inventory mismatch')
            for name in files:
                with z.open(name) as original, (dest / name).open('rb') as copy:
                    if digest(copy) != digest(original):
                        raise ValueError('distribution content mismatch')


if __name__ == '__main__':
    prepare(Path(sys.argv[1]), Path(sys.argv[2]), sys.argv[3])
