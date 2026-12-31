"""Private loopback audio worker. CPU default, explicitly bounded optional Whisper CUDA."""
import argparse
import base64
import io
import json
import re
import subprocess
import threading
import time
import wave
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

import numpy as np
import torch
import whisper

from speech_profile import decode_options_for, stage_encoder

parser = argparse.ArgumentParser()
parser.add_argument('--tts-ru', required=True)
parser.add_argument('--tts-en')
parser.add_argument('--stt', required=True)
parser.add_argument('--port', type=int, default=18388)
parser.add_argument('--threads', type=int, default=4)
parser.add_argument('--stt-device', default='cpu', choices=['cpu', 'cuda', 'cuda:0', 'cuda:1'])
parser.add_argument('--cuda-memory-mib', type=int, default=1400)
parser.add_argument('--stt-profile', default='standard', choices=['standard', 'turbo-stream', 'accurate-cpu'])
parser.add_argument('--stt-warmup', action='store_true')
args = parser.parse_args()
streaming = args.stt_profile == 'turbo-stream'
decode_options = decode_options_for(args.stt_profile, torch.device(args.stt_device), args.cuda_memory_mib)
torch.set_num_threads(args.threads)
for file in [args.tts_ru, args.stt] + ([args.tts_en] if args.tts_en else []):
    if not Path(file).is_file():
        raise FileNotFoundError('Configured local speech model is missing')

tts_ru = torch.package.PackageImporter(args.tts_ru).load_pickle('tts_models', 'model')
tts_ru.to(torch.device('cpu'))
tts_en = torch.package.PackageImporter(args.tts_en).load_pickle('tts_models', 'model') if args.tts_en else None
if tts_en is not None:
    tts_en.to(torch.device('cpu'))
stt_device = torch.device(args.stt_device)
if stt_device.type == 'cuda':
    if not torch.cuda.is_available():
        raise RuntimeError('Requested Whisper CUDA is unavailable')
    torch.cuda.set_device(stt_device)
    if 'RTX 5090' not in torch.cuda.get_device_name(stt_device):
        raise RuntimeError('Whisper CUDA is restricted to the authorized RTX 5090')
    if not 512 <= args.cuda_memory_mib <= 1536:
        raise ValueError('CUDA allocator budget must be between512 and1536MiB')
    free, total = torch.cuda.mem_get_info(stt_device)
    if free < (args.cuda_memory_mib + 512) * 1024 * 1024:
        raise RuntimeError('Insufficient free CUDA memory for the bounded speech worker')
    torch.cuda.set_per_process_memory_fraction(args.cuda_memory_mib * 1024 * 1024 / total, stt_device)
    # Convert on CPU first, avoiding a transient full-precision GPU copy and allocator cache.
    stt = whisper.load_model(args.stt, device='cpu').half()
    # Whisper's LayerNorm explicitly normalizes x.float(), so its affine weights stay FP32.
    for module in stt.modules():
        if isinstance(module, torch.nn.LayerNorm):
            module.float()
    if streaming:
        stage_encoder(stt, stt_device)
    else:
        stt.to(stt_device)
else:
    stt = whisper.load_model(args.stt, device='cpu')
if args.stt_warmup or streaming:
    # Initialize kernels before publishing readiness, using generated silence only.
    with torch.inference_mode():
        stt.transcribe(np.zeros(16000, dtype=np.float32), language='ru',
                       fp16=stt_device.type == 'cuda', temperature=0,
                       condition_on_previous_text=False, verbose=None, **decode_options)
lock = threading.Lock()


def speech_names(headers):
    values = headers.get_all('X-Speech-Names')
    if values is None:
        return []
    if len(values) != 1 or not 1 <= len(values[0]) <= 1024:
        raise ValueError('invalid_names')
    names = json.loads(base64.b64decode(values[0], validate=True).decode('utf-8'))
    if not isinstance(names, list) or not 1 <= len(names) <= 8:
        raise ValueError('invalid_names')
    for name in names:
        if not isinstance(name, str) or not 1 <= len(name) <= 32 or not re.fullmatch(
                r"[a-zA-Zа-яА-ЯёЁ]+(?:[ ’'-][a-zA-Zа-яА-ЯёЁ]+)*", name):
            raise ValueError('invalid_names')
    if sum(map(len, names)) > 128 or len(set(map(str.casefold, names))) != len(names):
        raise ValueError('invalid_names')
    return names


def reviewed_text(text, names):
    # Noise can make a decoder echo the entire vocabulary instead of the recording.
    def words(value):
        return re.findall(r"\w+", value.casefold())
    if len(names) > 1 and words(text) == words(' '.join(names)):
        return ''
    return text.strip()


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *_args):
        pass  # Never log private speech, request bodies, query strings, or local paths.

    def send(self, status, value, mime='application/json'):
        payload = json.dumps(value, ensure_ascii=False).encode() if mime == 'application/json' else value
        self.send_response(status)
        self.send_header('Content-Type', mime)
        self.send_header('Content-Length', str(len(payload)))
        self.send_header('Cache-Control', 'no-store')
        self.end_headers()
        try:
            self.wfile.write(payload)
        except (BrokenPipeError, ConnectionResetError):
            pass

    def do_GET(self):
        if self.path != '/health':
            return self.send(404, {'error': 'not_found'})
        return self.send(200, {'local': True, 'stt': True, 'tts': True,
                               'ttsLocales': ['ru-RU'] + (['en-US'] if tts_en else []),
                               'engine': ('Whisper Turbo CUDA + Silero CPU' if streaming else
                                          f'Whisper {stt_device.type.upper()} + Silero CPU'),
                               'sttDevice': str(stt_device),
                               'sttProfile': args.stt_profile,
                               'cudaAllocatorLimitMiB': args.cuda_memory_mib if stt_device.type == 'cuda' else None,
                               'audioLeavesMachine': False,
                               'interim': False, 'sampleRate': 48000})

    def do_POST(self):
        started = time.monotonic()
        try:
            size = int(self.headers.get('Content-Length', '0'))
            if size <= 0 or size > 8 * 1024 * 1024:
                return self.send(413, {'error': 'audio_or_text_size_limit'})
            body = self.rfile.read(size)
            if len(body) != size:
                return self.send(400, {'error': 'incomplete_body'})
            if not lock.acquire(timeout=2):
                return self.send(429, {'error': 'speech_busy_retry'})
            try:
                if self.path == '/tts':
                    data = json.loads(body)
                    text = str(data.get('text', '')).strip()
                    locale = data.get('locale', 'ru-RU')
                    if not text or len(text) > 1800 or locale not in ['ru-RU', 'en-US']:
                        return self.send(400, {'error': 'invalid_speech_text_or_locale'})
                    model = tts_ru if locale == 'ru-RU' else tts_en
                    if model is None:
                        return self.send(503, {'error': 'local_voice_locale_unavailable'})
                    is_npc = data.get('speaker') == 'npc'
                    speaker = ('xenia' if is_npc else 'eugene') if locale == 'ru-RU' else ('en_1' if is_npc else 'en_0')
                    # Chunk complete sentences; the browser gets one gapless local WAV buffer.
                    chunks = []
                    for sentence in re.split(r'(?<=[.!?])\s+', text):
                        while len(sentence) > 450:
                            cut = sentence.rfind(' ', 0, 450)
                            if cut < 20:
                                cut = 450
                            chunks.append(sentence[:cut])
                            sentence = sentence[cut:].strip()
                        if sentence:
                            chunks.append(sentence)
                    with torch.inference_mode():
                        clips = [model.apply_tts(text=chunk, speaker=speaker, sample_rate=48000).detach().cpu().numpy() for chunk in chunks]
                    samples = np.concatenate(clips)
                    if not np.isfinite(samples).all():
                        raise ValueError('nonfinite_audio')
                    pcm = (np.clip(samples, -1, 1) * 32767).astype('<i2').tobytes()
                    output = io.BytesIO()
                    with wave.open(output, 'wb') as stream:
                        stream.setnchannels(1)
                        stream.setsampwidth(2)
                        stream.setframerate(48000)
                        stream.writeframes(pcm)
                    return self.send(200, output.getvalue(), 'audio/wav')
                if self.path == '/stt':
                    try:
                        names = speech_names(self.headers)
                    except (ValueError, RecursionError):
                        return self.send(400, {'error': 'invalid_names'})
                    locale = self.headers.get('X-Speech-Locale', 'ru-RU')
                    if locale not in ['ru-RU', 'en-US']:
                        return self.send(400, {'error': 'invalid_locale'})
                    decoded = subprocess.run(['ffmpeg', '-hide_banner', '-loglevel', 'error', '-i', 'pipe:0', '-t', '31', '-ar', '16000', '-ac', '1', '-f', 'f32le', 'pipe:1'], input=body, stdout=subprocess.PIPE, stderr=subprocess.PIPE, timeout=15, check=True)
                    samples = np.frombuffer(decoded.stdout, dtype='<f4').copy()
                    if len(samples) > 30 * 16000:
                        return self.send(413, {'error': 'speech_limit_30_seconds'})
                    if len(samples) < 1600 or np.sqrt(np.mean(samples ** 2)) < .001:
                        return self.send(200, {'text': '', 'local': True, 'duration': len(samples) / 16000})
                    with torch.inference_mode():
                        result = stt.transcribe(samples, language=locale[:2], fp16=stt_device.type == 'cuda',
                                                temperature=0, condition_on_previous_text=False, verbose=None,
                                                initial_prompt=', '.join(names) + '.' if names else None,
                                                **decode_options)
                    return self.send(200, {'text': reviewed_text(result['text'], names), 'locale': locale,
                                           'local': True, 'duration': len(samples) / 16000})
                return self.send(404, {'error': 'not_found'})
            finally:
                lock.release()
        except Exception as error:
            print(json.dumps({'component': 'speech-worker', 'outcome': 'error', 'error': type(error).__name__, 'elapsedMs': round((time.monotonic()-started)*1000)}), flush=True)
            return self.send(500, {'error': 'local_audio_processing_failed'})


print(json.dumps({'component': 'speech-worker', 'outcome': 'ready', 'port': args.port, 'device': str(stt_device)}), flush=True)
ThreadingHTTPServer(('127.0.0.1', args.port), Handler).serve_forever()
