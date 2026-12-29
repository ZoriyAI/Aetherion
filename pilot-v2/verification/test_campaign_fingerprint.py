"""Physical evidence for packaged campaign reads, including uncheckpointed writes."""
import runpy
import unittest
from pathlib import Path
from unittest.mock import Mock

fingerprint = runpy.run_path(str(Path(__file__).with_name("campaign-service-history.py")))["fingerprint"]


def observed(**files):
    folder = Mock()
    entries = []
    for suffix, data in files.items():
        file = Mock()
        file.name = "campaign.sqlite" + suffix
        file.is_file.return_value = True
        file.read_bytes.return_value = data
        entries.append(file)
    folder.glob.return_value = entries
    return fingerprint(folder)


class ReadEvidence(unittest.TestCase):
    def test_only_an_empty_wal_can_appear_or_disappear(self):
        base = observed(**{"": b"saved"})
        self.assertEqual(base, observed(**{"": b"saved", "-wal": b""}))
        self.assertEqual(base, observed(**{"": b"saved", "-shm": b"index"}))
        self.assertNotEqual(base, observed(**{"": b"saved", "-journal": b""}))
        self.assertNotEqual(base, observed(**{"": b""}))
        self.assertNotEqual(base, observed())

    def test_one_byte_of_uncheckpointed_history_cannot_change_or_disappear(self):
        first = observed(**{"": b"same", "-wal": b"a"})
        self.assertNotEqual(first, observed(**{"": b"same", "-wal": b"b"}))
        self.assertNotEqual(first, observed(**{"": b"same", "-wal": b""}))
        self.assertNotEqual(first, observed(**{"": b"same"}))


if __name__ == "__main__":
    unittest.main()
