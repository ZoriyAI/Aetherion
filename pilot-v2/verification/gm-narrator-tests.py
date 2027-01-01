#!/usr/bin/env python3
"""Exercise narration refusal, audio boundaries and handoff without model weights."""
import importlib.util
import json
import socket
import sys
import threading
import unittest
from pathlib import Path

SRC = Path(__file__).resolve().parents[2] / "scripts"
sys.path.insert(0, str(SRC))
import gm_timbre as gt
from gm_russian import prepare_russian
spec = importlib.util.spec_from_file_location("gm_narrator", SRC / "gm-narrator.py")
worker = importlib.util.module_from_spec(spec)
spec.loader.exec_module(worker)


class NarratorContract(unittest.TestCase):
    def make_voice(self, annotator=None):
        voice = object.__new__(gt.Narrator)
        voice.pronunciations = {"Лина": "Ли́на"}
        voice.prosody = annotator
        return voice

    def test_split_after_expansion(self):
        text = "Броски: " + ", ".join(["2d6+3"] * 10) + "."
        self.assertGreater(len(prepare_russian(text)), 240)
        parts = self.make_voice().phrases(text)
        self.assertGreater(len(parts), 1)
        self.assertTrue(all(len(p) <= 135 for p in parts))
        self.assertEqual(prepare_russian(text), " ".join(parts))

    def test_visible_text_kept_and_dictionary_protected(self):
        seen = []
        class Adapter:
            def apply(self, text, protected):
                seen.append((text, tuple(protected)))
                return text.replace("замок", "за́мок")
        source = "Лина, впереди замок."
        self.assertEqual(["Лина, впереди замок."], self.make_voice(Adapter()).phrases(source))
        self.assertEqual([("Ли́на, впереди замок.", ("Лина",))], seen)
        self.assertEqual("Лина, впереди замок.", source)

    def test_long_finale_no_lost_sentence(self):
        text = "Сцена завершена. " * 23
        self.assertEqual(text.strip(), " ".join(self.make_voice().phrases(text)))

    def test_bad_phrases_never_accepted(self):
        for text in ("", "   ", "?!…", "а" * 1801):
            with self.subTest(length=len(text)), self.assertRaises(ValueError):
                self.make_voice().phrases(text)

    def test_qwen_never_receives_acutes_or_artificial_capitals(self):
        self.assertEqual("Ключ у ворот. Всё идёт.", gt.qwen_spelling("Ключ у воро́т. Всё идёт."))
        self.assertEqual(["Лина, вот замок."], self.make_voice().phrases("Лина, вот замо́к."))

    def test_disconnected_peer_and_deadline(self):
        a,b = socket.socketpair()
        with a,b:
            with self.assertRaises(TimeoutError):
                worker.ensure_active(a, 0)
            worker.ensure_active(a, float("inf"))
            b.shutdown(socket.SHUT_RDWR)
            with self.assertRaises(ConnectionAbortedError):
                worker.ensure_active(a, float("inf"))

    def test_real_http_cancel_during_inference_releases_single_slot(self):
        entered, released = threading.Event(), threading.Event()
        class Synthetic:
            def speak(self, text, *, check):
                entered.set()
                try:
                    for _ in range(600):
                        check()
                        released.wait(.005)
                except ConnectionAbortedError:
                    released.set()
                    raise
                raise AssertionError("did not observe disconnect")
        with worker.VoiceServer(0, Synthetic(), b"sample") as server:
            runner = threading.Thread(target=server.serve_forever, args=(.03,), daemon=True)
            runner.start()
            try:
                payload=json.dumps(dict(text="Привет",locale="ru-RU",speaker="gm")).encode()
                port=server.server_port
                with socket.create_connection(("127.0.0.1",port),timeout=2) as client:
                    header=f"POST /tts HTTP/1.1\r\nHost: 127.0.0.1:{port}\r\nContent-Type: application/json\r\nContent-Length: {len(payload)}\r\n\r\n"
                    client.sendall(header.encode()+payload)
                    self.assertTrue(entered.wait(1))
                self.assertTrue(released.wait(1))
                self.assertTrue(server.lock.acquire(timeout=1))
                server.lock.release()
            finally:
                server.shutdown()
                runner.join(2)


if __name__ == "__main__":
    unittest.main()
