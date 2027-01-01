"""Optional optimizer setup is explicit; checks preserve an existing installation."""
import json
import os
from pathlib import Path
import re
import runpy
import subprocess
import sys
import tempfile
import unittest
from zipfile import ZipFile

RELEASE = Path(__file__).resolve().parents[1]
BUNDLE = runpy.run_path(str(RELEASE / 'build-bundle.py'))


class OptimizerInstallerTest(unittest.TestCase):
    def setUp(self):
        # Retain evidence; no cleanup or modification of an existing installation.
        self.home = Path(tempfile.mkdtemp(prefix='aetherion-optimizer-test-'))
        self.env = {'PATH': os.defpath, 'HOME': str(self.home), 'LANG': 'C.UTF-8'}

    def run_installer(self, *args):
        return subprocess.run(['bash', str(RELEASE / 'prepare-optimizer.sh'), *map(str, args)],
                              env=self.env, capture_output=True, text=True, timeout=30)

    def test_help_requires_no_installation_and_creates_nothing(self):
        result = self.run_installer('--help')
        self.assertEqual(0, result.returncode, result.stderr)
        self.assertIn('--allow-network', result.stdout)
        self.assertEqual([], list(self.home.iterdir()))

    def test_default_is_read_only_check_with_coded_missing_interpreter(self):
        result = self.run_installer()
        self.assertEqual(1, result.returncode)
        self.assertIn('stage=CHECK reason=INTERPRETER_UNAVAILABLE', result.stderr)
        self.assertEqual([], list(self.home.iterdir()))

    def test_install_requires_explicit_source_before_creating_prefix(self):
        result = self.run_installer('--install')
        self.assertEqual(2, result.returncode)
        self.assertIn('INSTALL_SOURCE_REQUIRED', result.stderr)
        self.assertEqual([], list(self.home.iterdir()))
        for source in [('--allow-network',), ('--wheel-dir', self.home)]:
            result = self.run_installer(*source)
            self.assertEqual(2, result.returncode)
            self.assertIn('INSTALL_OPT_IN_REQUIRED', result.stderr)

    def test_relative_interpreter_and_global_python_fail_explicitly(self):
        result = self.run_installer('--check', '--python', 'python3')
        self.assertEqual(2, result.returncode)
        self.assertIn('INVALID_PYTHON_PATH', result.stderr)
        # A runner started in a valid solver venv must still exercise the base interpreter here.
        base_python = getattr(sys, '_base_executable', sys.executable)
        result = self.run_installer('--check', '--python', base_python)
        self.assertEqual(1, result.returncode)
        self.assertIn('VENV_REQUIRED', result.stderr)

    def test_install_refuses_existing_prefix_and_source_checkout(self):
        prefix = self.home / 'retained'
        prefix.mkdir()
        sentinel = prefix / 'sentinel'
        sentinel.write_text('preserve', encoding='utf-8')
        result = self.run_installer('--install', '--allow-network', '--venv', prefix)
        self.assertEqual(2, result.returncode)
        self.assertIn('VENV_EXISTS', result.stderr)
        self.assertEqual('preserve', sentinel.read_text(encoding='utf-8'))
        source = self.home / 'source'
        (source / '.git').mkdir(parents=True)
        result = self.run_installer('--install', '--allow-network', '--venv', source / 'new-venv')
        self.assertEqual(2, result.returncode)
        self.assertIn('VENV_INSIDE_GIT', result.stderr)
        self.assertFalse((source / 'new-venv').exists())

    def test_failed_offline_install_is_explicit_and_partial_prefix_is_retained(self):
        wheels = self.home / 'empty-wheels'
        wheels.mkdir()
        prefix = self.home / 'partial-venv'
        result = self.run_installer('--install', '--wheel-dir', wheels, '--venv', prefix)
        self.assertEqual(1, result.returncode)
        self.assertIn('stage=INSTALL reason=INSTALL_FAILED', result.stderr)
        self.assertTrue(prefix.is_dir())
        self.assertEqual(0o700, prefix.stat().st_mode & 0o777)
        result = self.run_installer('--install', '--wheel-dir', wheels, '--venv', prefix)
        self.assertEqual(2, result.returncode)
        self.assertIn('VENV_EXISTS', result.stderr)

    @unittest.skipUnless(os.environ.get('AETHERION_TEST_ORTOOLS_PYTHON'), 'explicit preinstalled test venv required')
    def test_exact_pins_real_cp_sat_and_existing_prefix_are_read_only(self):
        python = Path(os.environ['AETHERION_TEST_ORTOOLS_PYTHON'])
        prefix = python.parent.parent
        def snapshot():
            return {str(p.relative_to(prefix)): (p.lstat().st_mode, p.lstat().st_size, p.lstat().st_mtime_ns)
                    for p in (prefix, *prefix.rglob('*'))}
        before = snapshot()
        result = self.run_installer('--check', '--python', python)
        self.assertEqual(0, result.returncode, result.stderr)
        self.assertEqual(before, snapshot())
        value = json.loads(result.stdout.splitlines()[0])
        self.assertEqual(('OPTIMAL', 16, 'INFEASIBLE'), (value['status'], value['objective'], value['infeasible']))
        expected = dict(re.findall(r'^([A-Za-z0-9_-]+)==([A-Za-z0-9.]+)',
                                   (BUNDLE['ROOT'] / 'pilot-v2/verification/planning/requirements-lock.txt').read_text(), re.M))
        self.assertEqual(expected, value['versions'])


class OptimizerBundleTest(unittest.TestCase):
    def test_both_bundle_shapes_share_the_canonical_lock_and_installer(self):
        root = Path(tempfile.mkdtemp(prefix='aetherion-optimizer-bundle-'))
        server = root / 'server.zip'
        with ZipFile(server, 'w') as archive:
            archive.writestr('fixture', 'fixture JVM distribution; no server is executed')
        runtime = root / 'unreal-runtime'
        (runtime / 'Aetherion/Binaries/Linux').mkdir(parents=True)
        (runtime / 'Aetherion.sh').write_text('#!/bin/sh\n', encoding='utf-8')
        (runtime / 'Aetherion/Binaries/Linux/Aetherion').write_text('fixture', encoding='utf-8')
        for shape in [None, runtime]:
            output = root / ('pc.zip' if shape is None else 'unreal.zip')
            BUNDLE['build'](server, output, 'ci', unreal_runtime=shape)
            with ZipFile(output) as archive:
                prefix = 'Aetherion-Pilot2-ci/'
                self.assertEqual((BUNDLE['ROOT'] / 'pilot-v2/verification/planning/requirements-lock.txt').read_bytes(),
                                 archive.read(prefix + 'config/optimizer-requirements-lock.txt'))
                self.assertEqual((RELEASE / 'prepare-optimizer.sh').read_bytes(),
                                 archive.read(prefix + 'prepare-optimizer.sh'))
                self.assertIn(b'AETHERION_OPTIMIZER=${AETHERION_OPTIMIZER-1}', archive.read(prefix + 'config/server.env'))
                self.assertNotIn(b'/home/', archive.read(prefix + 'config/server.env'))
                # Run help from the extracted portable layout; does not need source checkout or network.
                extracted = root / ('pc' if shape is None else 'unreal')
                archive.extract(prefix + 'prepare-optimizer.sh', extracted)
                archive.extract(prefix + 'config/optimizer-requirements-lock.txt', extracted)
                result = subprocess.run(['bash', str(extracted / prefix / 'prepare-optimizer.sh'), '--help'],
                                        capture_output=True, text=True, timeout=10)
                self.assertEqual(0, result.returncode, result.stderr)
                if os.environ.get('AETHERION_TEST_ORTOOLS_PYTHON'):
                    result = subprocess.run(['bash', str(extracted / prefix / 'prepare-optimizer.sh'),
                                             '--check', '--python', os.environ['AETHERION_TEST_ORTOOLS_PYTHON']],
                                            capture_output=True, text=True, timeout=20)
                    self.assertEqual(0, result.returncode, result.stderr)
                    self.assertEqual('cp-sat', json.loads(result.stdout.splitlines()[0])['backend'])
