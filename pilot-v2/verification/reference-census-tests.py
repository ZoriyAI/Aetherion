#!/usr/bin/env python3
"""Offline negative contracts for operator-only census; zero public requests."""
import importlib.util
from pathlib import Path
import unittest
from unittest.mock import patch

spec = importlib.util.spec_from_file_location('census', Path(__file__).with_name('reference-census.py'))
c = importlib.util.module_from_spec(spec)
spec.loader.exec_module(c)

class CensusTests(unittest.TestCase):
    def test_disabled_no_requests_or_catalog(self):
        with patch.object(c, 'catalog', side_effect=AssertionError('catalog')):
            self.assertEqual(c.run(True, {}, lambda _: self.fail('network'))['status'], 'DISABLED')
            with patch.object(c.compare, 'profile', return_value=dict(dnd5eApi=True, open5e=True)):
                self.assertEqual(c.run(False, {}, lambda _: self.fail('network'))['status'], 'DISABLED')

    def test_bad_profile_fail_closed(self):
        self.assertEqual(c.run(True, {'AETHERION_KNOWLEDGE_CONFIG':'relative.json'},
            lambda _: self.fail('network'))['status'], 'REJECTED')

    def test_fixed_requests_only(self):
        with self.assertRaises(c.probe.Reject):
            c.fetch('https://evil.example/')
        with self.assertRaises(c.probe.Reject):
            c.bounded_fetch('next')

    def test_bad_counts_and_keys(self):
        for data in [dict(count=True, results=[]), dict(count=2, results=[]),
                     dict(count=0,results=[{}]), dict(count=1,results=[dict(index='../x')])]:
            with self.subTest(data=data), self.assertRaises(c.probe.Reject):
                c.select('dnd-spells',data)

    def test_dnd_wrong_edition_and_duplicate(self):
        row = dict(index='light', url='/api/2014/spells/light')
        with self.assertRaises(c.probe.Reject):
            c.select('dnd-spells',dict(count=1,results=[row]))
        row['url']='/api/2024/spells/light'
        with self.assertRaises(c.probe.Reject):
            c.select('dnd-spells',dict(count=2,results=[row,row]))

    def test_open_wrong_document_and_bounded_next(self):
        row = dict(key='light',document=dict(key='srd-2024',name='System Reference Document 5.2',
            gamesystem=dict(key='5e-2024'),permalink='https://www.dndbeyond.com/srd'))
        result = c.select('open-spells',dict(count=339,results=[row],next='https://evil.example/'))
        self.assertEqual(result['declared_srd'], ['5.2'])
        self.assertEqual(result['coverage'],'BOUNDED_FIRST_PAGE')
        self.assertFalse(result['next_link_followed'])
        row['document']['key']='wotc-srd'
        with self.assertRaises(c.probe.Reject):
            c.select('open-spells',dict(count=1,results=[row]))

    def test_local_pin_and_counts(self):
        local, evidence = c.catalog()
        self.assertTrue(evidence['read_only'])
        self.assertEqual(evidence['sha256'], evidence['pinned_sha256'])
        self.assertGreater(local['spells']['total_count'], 0)
        self.assertIsNone(local['conditions']['total_count'])

    def test_unavailable_is_hold(self):
        with patch.object(c.compare, 'profile',return_value=dict(dnd5eApi=True,open5e=False)):
            result=c.run(True,fetcher=lambda k:dict(request=k,status='INACCESSIBLE',http_status=404))
        self.assertEqual(len(result['observations']),5)
        self.assertEqual(result['status'],'HOLD_INCOMPLETE_EVIDENCE')
        self.assertFalse(result['catalog_imported'])

if __name__ == '__main__':
    unittest.main()
