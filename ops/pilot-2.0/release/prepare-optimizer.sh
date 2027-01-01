#!/usr/bin/env bash
# Explicit operator action only; the gameplay launcher never invokes this installer.
set -euo pipefail
root=$(cd "$(dirname "$0")" && pwd)
exec python3 -I -B - "$root" "$@" <<'PY'
"""Install or check the optional local optimizer without changing global Python."""
import argparse
import json
import os
from pathlib import Path
import re
import shlex
import subprocess
import sys

root = Path(sys.argv[1])
parser = argparse.ArgumentParser(description='Локальный OR-Tools: отдельная установка или проверка без записи.')
action = parser.add_mutually_exclusive_group()
action.add_argument('--check', action='store_true', help='Проверить версии и CP-SAT; ничего не устанавливать (по умолчанию)')
action.add_argument('--install', action='store_true', help='Создать отдельный venv; нужен --wheel-dir или --allow-network')
source = parser.add_mutually_exclusive_group()
source.add_argument('--wheel-dir', type=Path, help='Офлайн-каталог всех закреплённых колёс; сеть запрещена')
source.add_argument('--allow-network', action='store_true', help='Явно разрешить pip скачать закреплённые колёса из публичного PyPI')
parser.add_argument('--venv', type=Path, help='Абсолютный путь нового venv вне Git')
parser.add_argument('--python', type=Path, help='Абсолютный Python уже установленного venv; только для --check')
args = parser.parse_args(sys.argv[2:])


def fail(reason, stage='CONFIG', status=2):
    print(f'OPTIMIZER level=ERROR stage={stage} reason={reason} outcome=REJECTED', file=sys.stderr)
    raise SystemExit(status)


def absolute(path):
    if not path.is_absolute() or any(c in str(path) for c in '\r\n'):
        fail('INVALID_PYTHON_PATH')
    return path


# The source checkout and both portable bundle shapes consume the same source lock.
lock = root / 'config/optimizer-requirements-lock.txt'
if not lock.is_file():
    lock = root.parents[2] / 'pilot-v2/verification/planning/requirements-lock.txt'
try:
    # Join pip continuation lines, then accept only exact pins and SHA-256 options.
    # No URLs, includes or pip settings can enter through the portable lock.
    lines = re.sub(r'\\\r?\n[ \t]*', ' ', lock.read_text(encoding='utf-8')).splitlines()
    entries = [re.fullmatch(r'([A-Za-z0-9_-]+)==([A-Za-z0-9.]+)'
                            r'(?:[ \t]+--hash=sha256:[a-f0-9]{64})+[ \t]*', line) for line in lines]
    if not entries or any(entry is None for entry in entries):
        fail('INVALID_LOCK')
    versions = {entry[1]: entry[2] for entry in entries}
    names = {re.sub(r'[-_]+', '-', name).lower() for name in versions}
    if len(names) != len(entries) or 'ortools' not in versions:
        fail('INVALID_LOCK')
except UnicodeError:
    fail('INVALID_LOCK')
except OSError:
    fail('LOCK_UNAVAILABLE')

home = Path(os.environ.get('AETHERION_PREVIEW_HOME', str(Path.home() / '.local/share/aetherion/pilot2-preview')))
venv = absolute(args.venv if args.venv is not None else home / 'optimizer/venv')
python = absolute(args.python if args.python is not None else Path(
    os.environ.get('AETHERION_ORTOOLS_PYTHON', str(venv / 'bin/python'))))
if args.install and args.python is not None:
    fail('INSTALL_WITH_CHECK_INTERPRETER')
if not args.install and (args.wheel_dir is not None or args.allow_network):
    fail('INSTALL_OPT_IN_REQUIRED')
if args.install and args.wheel_dir is None and not args.allow_network:
    fail('INSTALL_SOURCE_REQUIRED')
if args.install and 'AETHERION_ORTOOLS_PYTHON' in os.environ and python != venv / 'bin/python':
    fail('INSTALL_PATH_CONFLICT')

# Isolated mode plus a minimal environment excludes inherited credentials/proxies/PYTHONPATH.
child_env = {'PATH': os.defpath, 'LANG': 'C.UTF-8'}
probe = '''
import importlib.metadata
import json
import sys
expected = json.loads(sys.argv[1])
if sys.prefix == sys.base_prefix:
    raise SystemExit(4)
if any(importlib.metadata.version(name) != version for name, version in expected.items()):
    raise SystemExit(5)
from ortools.sat.python import cp_model
model = cp_model.CpModel()
x = model.new_int_var(0, 3, 'x')
y = model.new_int_var(0, 7, 'y')
model.add(2 * x + y <= 7)
model.maximize(5 * x + y)
solver = cp_model.CpSolver()
solver.parameters.max_time_in_seconds = 1.0
solver.parameters.num_search_workers = 1
solver.parameters.random_seed = 0
if solver.solve(model) != cp_model.OPTIMAL or (solver.value(x), solver.value(y)) != (3, 1):
    raise SystemExit(6)
model = cp_model.CpModel()
z = model.new_int_var(0, 0, 'z')
model.add(z == 1)
if solver.solve(model) != cp_model.INFEASIBLE:
    raise SystemExit(7)
print(json.dumps({'backend':'cp-sat','status':'OPTIMAL','objective':16,'infeasible':'INFEASIBLE','versions':expected}, sort_keys=True))
'''


def check():
    try:
        result = subprocess.run([str(python), '-I', '-B', '-c', probe, json.dumps(versions)],
                                env=child_env, capture_output=True, timeout=15, check=False)
    except subprocess.TimeoutExpired:
        fail('CHECK_TIMEOUT', 'CHECK', 1)
    except OSError:
        fail('INTERPRETER_UNAVAILABLE', 'CHECK', 1)
    if result.returncode:
        reason = {4:'VENV_REQUIRED', 5:'VERSION_MISMATCH', 6:'SOLUTION_MISMATCH', 7:'INFEASIBLE_MISMATCH'}.get(
            result.returncode, 'BACKEND_UNAVAILABLE')
        fail(reason, 'CHECK', 1)
    try:
        value = json.loads(result.stdout)
        if value != {'backend':'cp-sat','status':'OPTIMAL','objective':16,
                     'infeasible':'INFEASIBLE','versions':versions}:
            fail('INVALID_CHECK_RESPONSE', 'CHECK', 1)
    except (ValueError, UnicodeError):
        fail('INVALID_CHECK_RESPONSE', 'CHECK', 1)
    print(json.dumps(value, sort_keys=True))
    print('OPTIMIZER level=INFO stage=CHECK reason=VERIFIED outcome=READY')


if args.install:
    # Never overwrite an existing prefix or install under a source checkout.
    # A home-level dotfile repository does not make the user data directory source code.
    for parent in (venv.resolve(), *venv.resolve().parents):
        if parent == Path.home().resolve():
            break
        if (parent / '.git').exists():
            fail('VENV_INSIDE_GIT')
    if venv.exists() or venv.is_symlink():
        fail('VENV_EXISTS')
    if args.wheel_dir is not None and not args.wheel_dir.is_dir():
        fail('WHEEL_DIRECTORY_UNAVAILABLE')
    try:
        venv.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
        venv.mkdir(mode=0o700)
        subprocess.run([sys.executable, '-I', '-B', '-m', 'venv', str(venv)],
                       env=child_env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
                       timeout=120, check=True)
        install = [str(python), '-I', '-B', '-m', 'pip', '--isolated', '--disable-pip-version-check',
                   '--no-input', '--no-cache-dir', 'install', '--only-binary=:all:', '--no-compile',
                   '--no-deps', '--require-hashes', '-r', str(lock)]
        if args.wheel_dir is not None:
            install += ['--no-index', '--find-links', str(args.wheel_dir.resolve())]
        else:
            install += ['--index-url', 'https://pypi.org/simple']
        subprocess.run(install, env=child_env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
                       timeout=300, check=True)
    except subprocess.TimeoutExpired:
        fail('INSTALL_TIMEOUT', 'INSTALL', 1)
    except (OSError, subprocess.CalledProcessError):
        fail('INSTALL_FAILED', 'INSTALL', 1)
    print('OPTIMIZER level=INFO stage=INSTALL reason=COMPLETE outcome=CHECKING')
check()
print('AETHERION_ORTOOLS_PYTHON=' + shlex.quote(str(python)))
PY
