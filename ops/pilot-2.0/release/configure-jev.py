#!/usr/bin/env python3
"""Configure the optional game Jev provider using an operator-supplied key."""
import argparse
import getpass
import json
import os
from pathlib import Path
import re
import uuid

root = Path(__file__).resolve().parent
config = root / 'config'
parser = argparse.ArgumentParser()
parser.add_argument('--mode', choices=('advise', 'observe', 'off'), default='advise')
args = parser.parse_args()
target = config / 'jev.json'
if target.exists():
    raise SystemExit('config/jev.json already exists. Edit its parleyMode or move it to retain a backup before reconfiguration.')
key = getpass.getpass('OpenRouter game key (hidden): ').strip()
if not re.fullmatch(r'sk-or-v1-[A-Za-z0-9_-]{45,}', key):
    raise SystemExit('Unexpected OpenRouter key format')
key_path = config / ('jev-key-' + uuid.uuid4().hex)
def private_write(path, text):
    fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
    with os.fdopen(fd, 'w', encoding='utf-8') as stream:
        stream.write(text)
private_write(key_path, key + '\n')
private_write(target, json.dumps({'enabled': True, 'model': 'typesafe/jev-1.16',
    'keyFile': str(key_path), 'parleyMode': args.mode}, indent=2) + '\n')
print('Jev configured:', target)
print('If you move the bundle, update keyFile to the new absolute path in config/jev.json.')
