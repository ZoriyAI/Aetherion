"""Retained, bounded checks of the optimizer's hash-enforced installation contract."""
import contextlib
import hashlib
import io
import json
import os
from pathlib import Path
import re
import runpy
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch
from zipfile import ZipFile

RELEASE = Path(__file__).resolve().parents[1]
LOCK = RELEASE.parents[2] / 'pilot-v2/verification/planning/requirements-lock.txt'
SCRIPT = (RELEASE / 'prepare-optimizer.sh').read_text().split("<<'PY'\n", 1)[1].rsplit('\nPY', 1)[0]


def retained_directory():
    parent = Path(os.environ.get('AETHERION_LOCK_TEST_ROOT', str(RELEASE.parents[2] / '.local/optimizer-lock-tests')))
    parent.mkdir(parents=True, exist_ok=True)
    return Path(tempfile.mkdtemp(prefix='hash-case-', dir=parent))


class OptimizerHashContractTest(unittest.TestCase):
    def exercise(self, lock, arguments):
        home = retained_directory()
        bundle = home / 'bundle'
        (bundle / 'config').mkdir(parents=True)
        (bundle / 'config/optimizer-requirements-lock.txt').write_bytes(lock if isinstance(lock, bytes) else lock.encode())
        text = lock.decode(errors='replace') if isinstance(lock, bytes) else lock
        versions = dict(re.findall(r'^([A-Za-z0-9_-]+)==([A-Za-z0-9.]+)', text, re.M))
        proof = {'backend': 'cp-sat', 'status': 'OPTIMAL', 'objective': 16,
                 'infeasible': 'INFEASIBLE', 'versions': versions}
        output, errors = io.StringIO(), io.StringIO()
        def child(command, **kwargs):
            return subprocess.CompletedProcess(command, 0, json.dumps(proof).encode(), b'')
        with patch.dict(os.environ, {'HOME': str(home)}, clear=True), \
                patch.object(sys, 'argv', ['-', str(bundle), *arguments]), \
                patch('subprocess.run', side_effect=child) as run, \
                contextlib.redirect_stdout(output), contextlib.redirect_stderr(errors):
            try:
                exec(compile(SCRIPT, str(RELEASE / 'prepare-optimizer.sh'), 'exec'), {})
                status = 0
            except SystemExit as error:
                status = error.code
        return status, errors.getvalue(), output.getvalue(), run, home

    def test_online_and_offline_install_both_require_wheel_hashes(self):
        for source in [('--allow-network',), ('--wheel-dir', str(RELEASE))]:
            with self.subTest(source=source):
                status, error, output, run, _ = self.exercise(LOCK.read_text(), ['--install', *source])
                self.assertEqual(0, status, error)
                install = next(call.args[0] for call in run.call_args_list if 'install' in call.args[0])
                self.assertIn('--require-hashes', install)
                self.assertIn('--no-deps', install)
                self.assertIn('--only-binary=:all:', install)
                self.assertIn('--no-cache-dir', install)
                if source[0] == '--wheel-dir':
                    self.assertIn('--no-index', install)
                    self.assertNotIn('--index-url', install)
                else:
                    self.assertIn('https://pypi.org/simple', install)
                self.assertIn('outcome=READY', output)

    def test_missing_hash_invalid_digest_duplicate_name_and_injected_option_fail_before_subprocess(self):
        digest = 'a' * 64
        cases = [b'\xff', f'ortools==9.15.6755\n',
                 f'ortools==9.15.6755 --hash=sha256:xyz\n',
                 f'ortools==9.15.6755 --hash=sha256:{digest}\nORTOOLS==9.15.6755 --hash=sha256:{digest}\n',
                 f'ortools==9.15.6755 --hash=sha256:{digest} --extra-index-url=https://invalid.example\n']
        for lock in cases:
            with self.subTest(lock=lock):
                status, error, _, run, home = self.exercise(lock, ['--install', '--allow-network'])
                self.assertEqual(2, status)
                self.assertIn('stage=CONFIG reason=INVALID_LOCK outcome=REJECTED', error)
                run.assert_not_called()
                self.assertFalse((home / '.local').exists())

    def test_multiline_hashes_preserve_exact_probe_versions(self):
        status, error, output, run, _ = self.exercise(LOCK.read_text(), ['--check'])
        self.assertEqual(0, status, error)
        expected = dict(re.findall(r'^([A-Za-z0-9_-]+)==([A-Za-z0-9.]+)', LOCK.read_text(), re.M))
        self.assertEqual(expected, json.loads(output.splitlines()[0])['versions'])
        self.assertEqual(1, run.call_count)


class OptimizerHashedBundleTest(unittest.TestCase):
    def test_both_real_bundle_shapes_copy_and_parse_the_canonical_hashed_lock(self):
        build = runpy.run_path(str(RELEASE / 'build-bundle.py'))['build']
        root = retained_directory()
        server = root / 'server.zip'
        with ZipFile(server, 'w') as archive:
            archive.writestr('fixture', 'Fixture JVM payload; not executed.')
        runtime = root / 'runtime'
        (runtime / 'Aetherion/Binaries/Linux').mkdir(parents=True)
        (runtime / 'Aetherion.sh').write_text('#!/bin/sh\n')
        (runtime / 'Aetherion/Binaries/Linux/Aetherion').write_text('fixture')
        class MemoryArchive(io.BytesIO):
            def read_bytes(self):
                return self.getvalue()
        for staged in [None, runtime]:
            with self.subTest(staged=staged), MemoryArchive() as output:
                # Actual production packager and ZIP CRC check, bounded disk evidence.
                build(server, output, 'ci', unreal_runtime=staged)
                with ZipFile(output) as archive:
                    prefix = 'Aetherion-Pilot2-ci/'
                    self.assertEqual(LOCK.read_bytes(), archive.read(prefix + 'config/optimizer-requirements-lock.txt'))
                    self.assertEqual((RELEASE / 'prepare-optimizer.sh').read_bytes(), archive.read(prefix + 'prepare-optimizer.sh'))
                    extracted = root / ('pc' if staged is None else 'unreal')
                    archive.extract(prefix + 'prepare-optimizer.sh', extracted)
                    archive.extract(prefix + 'config/optimizer-requirements-lock.txt', extracted)
                result = subprocess.run(['bash', str(extracted / prefix / 'prepare-optimizer.sh'),
                                         '--check', '--python', str(root / 'absent-python')],
                                        env={'PATH': os.defpath, 'HOME': str(root), 'LANG': 'C.UTF-8'},
                                        capture_output=True, text=True, timeout=15)
                self.assertEqual(1, result.returncode)
                self.assertIn('INTERPRETER_UNAVAILABLE', result.stderr)
                self.assertNotIn('INVALID_LOCK', result.stderr)


@unittest.skipUnless(os.environ.get('AETHERION_TEST_HASH_WHEEL'), 'explicit retained official wheel required')
class RealPipHashTest(unittest.TestCase):
    def test_offline_pip_accepts_official_hash_and_rejects_wrong_hash(self):
        wheel = Path(os.environ['AETHERION_TEST_HASH_WHEEL']).resolve()
        root = retained_directory()
        canonical = re.sub(r'\\\n[ \t]*', ' ', LOCK.read_text())
        requirement = next(line for line in canonical.splitlines() if line.startswith('immutabledict=='))
        actual_hash = hashlib.sha256(wheel.read_bytes()).hexdigest()
        self.assertIn('--hash=sha256:' + actual_hash, requirement)
        interpreter = os.environ.get('AETHERION_TEST_PIP_PYTHON', sys.executable)
        command = [interpreter, '-I', '-B', '-m', 'pip']
        if os.environ.get('AETHERION_TEST_PIP_WHEEL'):
            command = [interpreter, '-I', '-B', '-c',
                       "import runpy,sys;sys.path.insert(0,sys.argv.pop(1));runpy.run_module('pip',run_name='__main__')",
                       os.environ['AETHERION_TEST_PIP_WHEEL']]
        for valid in [True, False]:
            case = root / ('accepted' if valid else 'rejected')
            case.mkdir()
            lock = case / 'requirements.txt'
            lock.write_text(requirement if valid else requirement.replace(actual_hash, '0' * 64))
            result = subprocess.run([*command, '--isolated', '--disable-pip-version-check', '--no-input',
                                     '--no-cache-dir', 'download', '--no-clean', '--only-binary=:all:',
                                     '--require-hashes', '--no-deps', '--no-index', '--find-links', str(wheel.parent),
                                     '--dest', str(case / 'downloaded'), '-r', str(lock)],
                                    env={'PATH': os.defpath, 'HOME': str(root), 'TMPDIR': str(case), 'LANG': 'C.UTF-8'},
                                    text=True, capture_output=True, timeout=30)
            (case / 'stdout.log').write_text(result.stdout)
            (case / 'stderr.log').write_text(result.stderr)
            if valid:
                self.assertEqual(0, result.returncode, result.stderr)
                self.assertEqual(actual_hash, hashlib.sha256((case / 'downloaded' / wheel.name).read_bytes()).hexdigest())
            else:
                self.assertNotEqual(0, result.returncode)
                self.assertIn('DO NOT MATCH THE HASHES', result.stderr)
                self.assertFalse((case / 'downloaded' / wheel.name).exists())
