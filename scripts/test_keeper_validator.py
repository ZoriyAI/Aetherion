#!/usr/bin/env python3
"""Offline retained-fixture regression tests; not an art acceptance gate."""
import copy
import importlib.util
import json
import struct
import subprocess
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SPEC = importlib.util.spec_from_file_location('keeper_validator', ROOT / 'scripts/validate_keeper_glb.py')
VALIDATOR = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(VALIDATOR)
FIXTURES = ROOT / '.local/alpha4/keeper-validator-fixtures'
FIXTURES.mkdir(parents=True, exist_ok=True)


def fixture(name, document=None, binary=None):
    if binary is None:
        binary = struct.pack('<9f', 0, 0, 0, 1, 1, 1, 0, 1, 1)
    if document is None:
        document = {
            'asset': {'version': '2.0'}, 'buffers': [{'byteLength': len(binary)}],
            'bufferViews': [{'buffer': 0, 'byteLength': len(binary)}],
            'accessors': [{'bufferView': 0, 'componentType': 5126, 'count': 3, 'type': 'VEC3',
                           'min': [0, 0, 0], 'max': [1, 1, 999]}],
            'meshes': [{'name': 'Head', 'primitives': [{'attributes': {'POSITION': 0}}]}],
            'nodes': [{'name': 'Head', 'mesh': 0}],
        }
    encoded = json.dumps(document).encode(); encoded += b' ' * (-len(encoded) % 4)
    padded = binary + b'\0' * (-len(binary) % 4)
    body = struct.pack('<I4s', len(encoded), b'JSON') + encoded
    body += struct.pack('<I4s', len(padded), b'BIN\0') + padded
    path = FIXTURES / name
    path.write_bytes(struct.pack('<4sII', b'glTF', 2, 12 + len(body)) + body)
    return path


class KeeperValidatorTests(unittest.TestCase):
    def setUp(self):
        self.path = fixture('base.glb')
        _, _, self.doc, self.binary = VALIDATOR.parse_glb(self.path)

    def test_real_positions_override_forged_bbox(self):
        result = VALIDATOR.audit_glb(self.path)
        self.assertEqual(result['face_depth_to_width_ratio_z_over_x'], 1.0)
        self.assertEqual(len(result['gates']), 10)
        self.assertEqual(result['audit_level'], 'static_metrics_only')

    def test_names_without_morph_buffers_rejected(self):
        self.doc['meshes'][0]['extras'] = {'targetNames': VALIDATOR.FULL_52_ARKIT_MORPHS}
        with self.assertRaisesRegex(ValueError, 'targetNames'):
            VALIDATOR.audit_glb(fixture('forged-morphs.glb', self.doc))

    def test_zero_deltas_do_not_satisfy_morph_coverage(self):
        self.doc['bufferViews'].append({'buffer': 0, 'byteOffset': 36, 'byteLength': 36})
        self.doc['buffers'][0]['byteLength'] = 72
        self.doc['accessors'].append({'bufferView': 1, 'componentType': 5126, 'count': 3, 'type': 'VEC3'})
        mesh = self.doc['meshes'][0]
        mesh['extras'] = {'targetNames': ['jawOpen']}
        mesh['primitives'][0]['targets'] = [{'POSITION': 1}]
        result = VALIDATOR.audit_glb(fixture('zero-morph.glb', self.doc, self.binary + bytes(36)))
        self.assertEqual(result['totals']['unique_morph_targets'], 0)
        self.assertIn('jawOpen', result['missing_33_keeper_morphs'])

    def test_empty_named_eye_node_not_anatomy(self):
        self.doc['nodes'].append({'name': 'Eyeball_Left'})
        result = VALIDATOR.audit_glb(fixture('empty-eyes.glb', self.doc))
        self.assertFalse(result['gates']['separate_3d_eyeballs'])

    def test_truncated_and_wrong_declared_length_rejected(self):
        raw = self.path.read_bytes()
        for name, broken in [('truncated.glb', raw[:-1]), ('length.glb', raw[:8] + struct.pack('<I', 1) + raw[12:])]:
            path = FIXTURES / name; path.write_bytes(broken)
            with self.subTest(name=name), self.assertRaises(ValueError):
                VALIDATOR.parse_glb(path)

    def test_out_of_bounds_accessor_rejected(self):
        self.doc['accessors'][0]['count'] = 4
        with self.assertRaisesRegex(ValueError, 'exceeds'):
            VALIDATOR.audit_glb(fixture('bad-accessor.glb', self.doc))

    def test_nonfinite_positions_rejected(self):
        with self.assertRaisesRegex(ValueError, 'Nonfinite'):
            VALIDATOR.audit_glb(fixture('nan.glb', binary=struct.pack('<9f', float('nan'), *range(8))))

    def test_sparse_accessor_decodes_and_rejects_out_of_range(self):
        doc = {'accessors': [{'componentType': 5126, 'type': 'VEC3', 'count': 3,
                            'sparse': {'count': 1, 'indices': {'bufferView': 0, 'componentType': 5121}, 'values': {'bufferView': 1}}}],
               'bufferViews': [{'byteLength': 1}, {'byteOffset': 4, 'byteLength': 12}]}
        binary = b'\1\0\0\0' + struct.pack('<3f', 1, 2, 3)
        self.assertEqual(VALIDATOR.accessor_values(doc, binary, 0), [(0, 0, 0), (1, 2, 3), (0, 0, 0)])
        with self.assertRaisesRegex(ValueError, 'Sparse indices'):
            VALIDATOR.accessor_values(doc, b'\3' + binary[1:], 0)

    def test_invalid_cli_reports_nonzero_json_without_traceback(self):
        path = FIXTURES / 'invalid.glb'; path.write_bytes(b'bad')
        output = FIXTURES / 'invalid.json'
        run = subprocess.run([sys.executable, '-B', str(ROOT / 'scripts/validate_keeper_glb.py'), str(path), '--json', str(output)], capture_output=True, text=True)
        self.assertEqual(run.returncode, 2)
        self.assertNotIn('Traceback', run.stderr)
        self.assertFalse(json.loads(output.read_text())['passed'])

    def test_full_arkit_catalog_has_52_distinct_channels(self):
        self.assertEqual(len(set(VALIDATOR.FULL_52_ARKIT_MORPHS)), 52)


if __name__ == '__main__':
    unittest.main()
