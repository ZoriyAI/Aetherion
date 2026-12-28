#!/usr/bin/env python3
"""Render four fictional utterances using the operator's local speech service."""
import argparse
import http.client
import io
import json
from pathlib import Path
import subprocess
import wave

LINES = {
    "walk": "Я поднимаю фонарь и иду по берегу.",
    "wave": "Я смотрю на море и машу рукой.",
    "ending": "До встречи на рассвете.",
    "thanks": "Спасибо за игру.",
}


def render(port, text):
    connection = http.client.HTTPConnection("127.0.0.1", port, timeout=60)
    try:
        payload = json.dumps(dict(text=text, speaker="gm", locale="ru-RU")).encode()
        connection.request("POST", "/tts", payload, {"Content-Type": "application/json", "X-Speech-Locale": "ru-RU"})
        result = connection.getresponse()
        if result.status != 200 or result.getheader("Content-Type") != "audio/wav":
            raise RuntimeError("Voice service did not return a WAV")
        clip = result.read(8 * 1024 * 1024)
    finally:
        connection.close()
    raw = subprocess.run(
        ["ffmpeg", "-v", "error", "-i", "pipe:0", "-af", "adelay=600,apad=pad_dur=1.3",
         "-ac", "1", "-ar", "48000", "-f", "wav", "-acodec", "pcm_s16le", "pipe:1"],
        input=clip, stdout=subprocess.PIPE, check=True, timeout=30,
    ).stdout
    with wave.open(io.BytesIO(raw), "rb") as src:
        return src.readframes(48000 * 28)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("directory", type=Path)
    parser.add_argument("--port", type=int, default=18388)
    args = parser.parse_args()
    if not 1024 <= args.port <= 65535:
        parser.error("Invalid speech port")
    args.directory.mkdir(mode=0o700, exist_ok=False)
    for key, line in LINES.items():
        frames = render(args.port, line)
        with wave.open(str(args.directory / (key + ".wav")), "wb") as dest:
            dest.setparams((1, 2, 48000, 0, "NONE", "NONE"))
            dest.writeframes(frames)
        print(key, round(len(frames) / 96000, 2))
