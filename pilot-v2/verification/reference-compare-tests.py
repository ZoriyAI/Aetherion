#!/usr/bin/env python3
"""Offline contract tests; no calls to external APIs."""
import importlib.util
import json
from pathlib import Path
import unittest
from unittest.mock import patch, mock_open

spec = importlib.util.spec_from_file_location('reference_compare', Path(__file__).with_name('reference-compare.py'))
c = importlib.util.module_from_spec(spec)
spec.loader.exec_module(c)


class ReferenceCompareTests(unittest.TestCase):
    def config(self, **changes):
        data = dict(schemaVersion=1, **dict.fromkeys(c.FIELDS, False))
        data.update(changes)
        return data

    def load(self, data):
        with patch.object(Path, 'open', mock_open(read_data=json.dumps(data).encode())), \
             patch.object(c.os, 'fstat') as info:
            info.return_value.st_mode = c.stat.S_IFREG
            info.return_value.st_size = 300
            return c.profile({'AETHERION_KNOWLEDGE_CONFIG': '/operator-profile.json'})

    def test_off_never_fetches(self):
        def forbidden(_):
            self.fail('network while disabled')
        self.assertEqual(c.run(True, {}, forbidden)['status'], 'DISABLED')
        self.assertFalse(any(c.profile({}).values()))

    def test_strict_profile(self):
        self.assertTrue(self.load(self.config(open5e=True))['open5e'])
        for bad in [self.config(open5e='true'), self.config(gm=1), self.config(schemaVersion=True),
                    self.config(endpoint='https://example.org'), {'schemaVersion': 1}]:
            with self.subTest(bad=bad), self.assertRaises(c.probe.Reject):
                self.load(bad)
        with self.assertRaises(c.probe.Reject):
            c.profile({'AETHERION_KNOWLEDGE_CONFIG': './profile.json'})
        with self.assertRaises(c.probe.Reject):
            c.strict_object([('open5e', True), ('open5e', False)])

    def test_v2_requires_explicit_role_switches(self):
        valid = self.config(schemaVersion=2, gm=True, gmTools=True, architectTools=False, rulesMcp=True,
                            catalogMcp=False, dnd5eApi=True)
        self.assertTrue(self.load(valid)['dnd5eApi'])
        self.assertTrue(self.load(dict(valid, architectIdeas=True))['dnd5eApi'])
        for bad in [dict(valid, architectIdeas='true'), dict(valid, rulesMcp=1), dict(valid, schemaVersion=1), self.config(schemaVersion=2)]:
            with self.assertRaises(c.probe.Reject):
                self.load(bad)

    def test_flag_and_profile_both_required(self):
        with patch.object(c, 'profile', return_value=self.config(dnd5eApi=True)), \
             patch.object(c, 'catalog', side_effect=AssertionError('must not read')):
            self.assertEqual(c.run(False)['status'], 'DISABLED')

    def test_catalog_readonly_pin(self):
        rows, evidence = c.catalog()
        self.assertEqual(evidence['sha256'], evidence['pinned_sha256'])
        self.assertTrue(evidence['unchanged'])
        self.assertEqual(rows['weapon:dagger']['damage_dice'], '1d4')

    def test_dnd_identity_and_normalization(self):
        sample = dict(index='wolf', name='Wolf', url='/api/2024/monsters/wolf',
                      armor_class=[{'value': 12}], hit_points=11, speed={'walk': '40 ft.'}, size='Medium')
        self.assertEqual(c.facts('dnd-wolf', sample)['facts']['walk_ft'], 40)
        self.assertIsNone(c.scalar(True))
        self.assertIsNone(c.scalar(float('nan')))
        sample['url'] = '/api/2014/monsters/wolf'
        with self.assertRaises(c.probe.Reject):
            c.facts('dnd-wolf', sample)

    def test_open5e_checks_actual_document(self):
        sample = {'count': 1, 'results': [dict(name='Wolf', document=dict(key='srd-2024',
            name='System Reference Document 5.2', gamesystem={'key': '5e-2024'},
            permalink='https://www.dndbeyond.com/srd'), armor_class=12)]}
        result = c.facts('open-wolf', sample)
        self.assertEqual(result['source']['declared_srd'], '5.2')
        self.assertIsNone(result['facts']['hp'])
        sample['results'][0]['document']['key'] = 'wotc-srd'
        with self.assertRaises(c.probe.Reject):
            c.facts('open-wolf', sample)

    def test_unavailable_and_mismatch_are_holds(self):
        with patch.object(c, 'profile', return_value=self.config(dnd5eApi=True)):
            report = c.run(True, fetcher=lambda k: dict(request=k, status='INACCESSIBLE', http_status=403))
            self.assertEqual(report['status'], 'HOLD_INCOMPLETE_EVIDENCE')
            def mismatch(k):
                return dict(request=k, status='OBSERVED', entity_id='monster:wolf', facts={'hp': 999})
            report = c.run(True, fetcher=mismatch)
            self.assertEqual(report['status'], 'HOLD_INCOMPLETE_EVIDENCE')
            self.assertTrue(all(x['status'] == 'MISMATCH' for x in report['comparisons']))

    def test_fixed_requests_only(self):
        with self.assertRaises(c.probe.Reject):
            c.fetch('https://example.org')
        self.assertTrue(all('document__key__in=srd-2024' in u for k,u in c.URLS.items()
                            if k.startswith('open-') and k != 'open-document'))


if __name__ == '__main__':
    unittest.main()
