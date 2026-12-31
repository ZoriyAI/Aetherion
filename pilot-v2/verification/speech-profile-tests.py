"""Use the speech service Python environment. No checkpoint, CUDA or LAN needed."""
import sys
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

import torch

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / 'scripts'))
from speech_profile import StreamedBlock, decode_options_for, load_voices, require_streaming_profile, stage_encoder


class SpeechProfileTests(unittest.TestCase):
    def test_voice_import_cannot_silently_limit_recognition_to_one_thread(self):
        original = torch.get_num_threads()
        self.addCleanup(torch.set_num_threads, original)
        voice = torch.nn.Identity()

        def load_pickle(package, name):
            self.assertEqual((package, name), ('tts_models', 'model'))
            torch.set_num_threads(1)
            return voice

        with patch('torch.package.PackageImporter') as importer:
            importer.return_value.load_pickle.side_effect = load_pickle
            for en, expected in [(None, None), ('en.pt', voice)]:
                self.assertEqual(load_voices('ru.pt', en, 2), (voice, expected))
                self.assertEqual(torch.get_num_threads(), 2)
            self.assertEqual(importer.call_count, 3)
            importer.return_value.load_pickle.side_effect = OSError('Unreadable voice')
            with self.assertRaises(OSError):
                load_voices('ru.pt', None, 2)
            self.assertEqual(torch.get_num_threads(), 2)

    def test_decoding_profiles_keep_device_boundaries_and_defaults(self):
        cpu, gpu = torch.device('cpu'), torch.device('cuda:0')
        for device in (cpu, gpu):
            self.assertEqual(decode_options_for('standard', device, 1400), {})
        self.assertEqual(decode_options_for('accurate-cpu', cpu, 0), {'beam_size': 3})
        self.assertEqual(decode_options_for('turbo-stream', gpu, 1400), {'beam_size': 3})
        for name, device in [('accurate-cpu', gpu), ('turbo-stream', cpu), ('unknown', cpu)]:
            with self.assertRaises(ValueError):
                decode_options_for(name, device, 1400)
        with self.assertRaises(ValueError):
            decode_options_for('turbo-stream', gpu, 1024)

    def test_profile_checks_precede_weight_placement(self):
        for device, limit in [('cpu', 1400), ('cuda', 1399), ('cuda', 1537)]:
            with self.assertRaises(ValueError):
                require_streaming_profile(torch.device(device), limit)
        for limit in (1400, 1536):
            require_streaming_profile(torch.device('cuda:0'), limit)

    def test_wrong_model_rejected_before_mutation(self):
        wrong = SimpleNamespace(dims=SimpleNamespace(n_audio_layer=12, n_audio_state=768,
                                                       n_text_layer=12, n_mels=80))
        with self.assertRaises(ValueError):
            stage_encoder(wrong, torch.device('cpu'))

    def test_all_blocks_execute_in_order_with_original_weights_across_requests(self):
        model = torch.nn.Module()
        model.dims = SimpleNamespace(n_audio_layer=32, n_audio_state=1280, n_text_layer=4, n_mels=128)
        model.encoder = torch.nn.Module()
        model.encoder.blocks = torch.nn.ModuleList(torch.nn.Linear(2, 2) for _ in range(32))
        before = list(model.encoder.blocks)
        for index, block in enumerate(before):
            with torch.no_grad():
                block.weight.copy_(torch.eye(2) * (1 + index / 100))
                block.bias.fill_(index / 10)
        def encode(blocks):
            result = torch.tensor([[2., -3.]])
            for block in blocks:
                result = block(result)
            return result
        with torch.inference_mode():
            expected = encode(before)
            stage_encoder(model, torch.device('cpu'))
            blocks = model.encoder.blocks
            self.assertEqual(len(blocks), 32)
            self.assertEqual(list(blocks[:18]), before[:18])
            for index, wrapper in enumerate(blocks[18:], start=18):
                self.assertIsInstance(wrapper, StreamedBlock)
                self.assertIs(wrapper.block, before[index])
            for _ in range(2):
                torch.testing.assert_close(encode(blocks), expected, rtol=0, atol=0)

    def test_unexpected_encoder_length_fails_without_moving_a_partial_stack(self):
        model = torch.nn.Module()
        model.dims = SimpleNamespace(n_audio_layer=32, n_audio_state=1280, n_text_layer=4, n_mels=128)
        model.encoder = torch.nn.Module()
        model.encoder.blocks = torch.nn.ModuleList(torch.nn.Identity() for _ in range(31))
        original = model.encoder.blocks
        with self.assertRaises(ValueError):
            stage_encoder(model, torch.device('cpu'))
        self.assertIs(model.encoder.blocks, original)


if __name__ == '__main__':
    unittest.main()
