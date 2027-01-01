#!/usr/bin/env python3
"""Loopback worker for the Russian GM, with a single preloaded local voice."""
import argparse
import io
import json
import logging
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import re
import http.client
import threading
import select
import socket
import time
import wave

from gm_timbre import Narrator, voice_settings

LOG = logging.getLogger("gm.voice")
SAMPLE = "Зажгите свет над столом. Впереди ваша история. Хорошо ли меня слышно?"


def wav(pcm):
    output = io.BytesIO()
    with wave.open(output, "wb") as track:
        track.setparams((1, 2, 48000, 0, "NONE", ""))
        track.writeframes(pcm)
    return output.getvalue()


def ensure_active(connection, deadline):
    """The LAN proxy closes its loopback socket on handoff or cancellation."""
    if time.monotonic() >= deadline:
        raise TimeoutError("narration_deadline")
    if select.select([connection], [], [], 0)[0]:
        try:
            if not connection.recv(1, socket.MSG_PEEK | socket.MSG_DONTWAIT):
                raise ConnectionAbortedError("voice_cancelled")
        except BlockingIOError:
            pass


class VoiceServer(ThreadingHTTPServer):
    """One inference at a time. No retention of narration or previous campaign audio."""
    def __init__(self, port, voice, demo):
        self.voice, self.demo = voice, demo
        self.lock = threading.Lock()
        super().__init__(("127.0.0.1", port), VoiceRequest)

    def handle_error(self, request, client_address):
        LOG.error("connection aborted, no request retained")


class VoiceRequest(BaseHTTPRequestHandler):
    timeout = 8

    def log_message(self, fmt, *args):
        pass  # Never log paths, speech or headers.

    def send_body(self, status, data):
        binary = isinstance(data, bytes)
        content = data if binary else json.dumps(data).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "audio/wav" if binary else "application/json")
        self.send_header("Content-Length", str(len(content)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(content)

    def allowed(self):
        return (self.headers.get("Host") == f"127.0.0.1:{self.server.server_port}" and
                "Origin" not in self.headers and "Transfer-Encoding" not in self.headers)

    def do_GET(self):
        if self.path != "/health" or not self.allowed():
            return self.send_body(404, {"error": "unavailable"})
        self.send_body(200, {"local": True, "tts": True, "speaker": "gm", "locale": "ru-RU",
                             "busy": self.server.lock.locked()})

    def do_POST(self):
        if self.path != "/tts" or not self.allowed() or self.headers.get_content_type() != "application/json":
            return self.send_body(403, {"error": "invalid_route"})
        try:
            n = int(self.headers["Content-Length"])
            if len(self.headers.get_all("Content-Length")) != 1 or not 0 < n <= 8192:
                raise ValueError()
            body = self.rfile.read(n)
            req = json.loads(body.decode("utf-8"))
            if (len(body) != n or not isinstance(req, dict) or set(req) != {"text", "locale", "speaker"}
                    or req["locale"] != "ru-RU" or req["speaker"] != "gm"
                    or not isinstance(req["text"], str) or not req["text"].strip()):
                raise ValueError()
        except (ValueError, TypeError, OSError, RecursionError):
            return self.send_body(400, {"error": "invalid_request"})
        if not self.server.lock.acquire(blocking=False):
            return self.send_body(429, {"error": "busy"})
        start = time.monotonic()
        try:
            # Only the public, fixed sound check may be cached.
            demo = req["text"] == SAMPLE
            def check():
                ensure_active(self.connection, start + 39)
            clip = self.server.demo if demo else wav(self.server.voice.speak(req["text"], check=check))
            LOG.info("clip ready demo=%s audio_ms=%d elapsed_ms=%d", demo,
                     (len(clip)-44)//96, (time.monotonic()-start)*1000)
        except (ConnectionAbortedError, ConnectionResetError, BrokenPipeError):
            LOG.info("narration cancelled by client")
            return
        except TimeoutError:
            LOG.warning("narration deadline exceeded")
            return self.send_body(503, {"error": "narration_timeout"})
        except Exception as error:
            LOG.error("synthesis failed type=%s action=retry", type(error).__name__)
            return self.send_body(503, {"error": "narration_unavailable"})
        finally:
            self.server.lock.release()
        self.send_body(200, clip)


def check_demo(port, clip):
    """Reject a broken decoder or a mismatched voice sample before serving the table."""
    target = http.client.HTTPConnection("127.0.0.1", port, timeout=18)
    try:
        target.request("POST", "/stt", clip, {"Content-Type": "application/octet-stream", "X-Speech-Locale": "ru-RU"})
        reply = target.getresponse()
        if reply.status != 200:
            raise RuntimeError("reference_recognition_failed")
        words = json.loads(reply.read(8192))["text"]
        def normalized(text):
            return re.findall(r"[а-я]+", text.casefold().replace("ё", "е"))
        if normalized(words) != normalized(SAMPLE):
            raise ValueError("reference_transcript_mismatch")
    finally:
        target.close()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("config")
    config = voice_settings(parser.parse_args().config)
    narrator = Narrator(config)
    for attempt in range(2):
        try:
            sample = wav(narrator.speak(SAMPLE, attempt))
            check_demo(config["checkSpeechPort"], sample)
            break
        except (ValueError, OSError, RuntimeError, KeyError, http.client.HTTPException) as error:
            if attempt:
                raise
            LOG.warning("failed sample check type=%s retry=1", type(error).__name__)
    with VoiceServer(config["port"], narrator, sample) as service:
        LOG.info("warmup complete. Russian GM ready on loopback")
        service.serve_forever()


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s %(message)s")
    try:
        main()
    except Exception as error:
        LOG.error("startup failed type=%s action=check-model-reference-and-recognizer", type(error).__name__)
        raise SystemExit(1)
