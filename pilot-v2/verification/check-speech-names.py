#!/usr/bin/env python3
"""ADR 0121. Check an isolated local speech-worker with synthetic audio, no game access."""
import argparse
import base64
import http.client
import io
import json
import re
import wave


def post(port, method, body, headers=(), status=200, locale='ru-RU'):
    conn = http.client.HTTPConnection('127.0.0.1', port, timeout=45)
    try:
        conn.putrequest('POST', '/' + method)
        conn.putheader('Content-Length', str(len(body)))
        conn.putheader('Content-Type', 'application/json' if method == 'tts' else 'application/octet-stream')
        conn.putheader('X-Speech-Locale', locale)
        for header in headers:
            conn.putheader('X-Speech-Names', header)
        conn.endheaders(body)
        result = conn.getresponse()
        value = result.read()
        assert result.status == status, (method, result.status)
        assert result.getheader('Cache-Control') == 'no-store'
        return value if method == 'tts' else json.loads(value)
    finally:
        conn.close()


def encoded(value):
    return base64.b64encode(json.dumps(value, ensure_ascii=False).encode()).decode()


def silent_clip():
    buffer = io.BytesIO()
    with wave.open(buffer, 'wb') as wav:
        wav.setnchannels(1)
        wav.setsampwidth(2)
        wav.setframerate(16000)
        wav.writeframes(bytes(32000))
    return buffer.getvalue()


def exercise(port):
    # Invalid hints must fail independently of the content, before invoking ffmpeg.
    invalid = [[''], ['%'], ['A' * 1025], ['W10=', 'W10='], [base64.b64encode(b'\xff').decode()]]
    invalid += [[encoded(value)] for value in [
        None, {}, [], [''], ['name\nmore'], ['Player 2'], ['Лада', 'лада'],
        ['А' * 33], [3], [False], [['А']], list('abcdefghk'), [x * 32 for x in 'abcde']
    ]]
    for headers in invalid:
        assert post(port, 'stt', b'bad', headers, 400) == {'error': 'invalid_names'}
    for headers in [[], [encoded(['Ольха', 'Ерофей', 'Злата'])], [encoded(["De-La O'Neil", 'Ёлка'])]]:
        response = post(port, 'stt', silent_clip(), headers)
        assert response['text'] == '' and response['local'] is True
    results = []
    for locale, names, phrase in [
        ('ru-RU', ['Ольха', 'Ерофей', 'Злата'], 'Ольха, подожди у ворот.'),
        ('ru-RU', ['Ольха', 'Ерофей', 'Злата'], 'Я проверяю, кто оставил письмо.'),
        ('en-US', ['Iris', 'Morgan', 'Duncan'], 'Iris, wait by the gate.'),
    ]:
        payload = json.dumps(dict(locale=locale, text=phrase, speaker='gm'), ensure_ascii=False).encode()
        wav = post(port, 'tts', payload, locale=locale)
        assert wav[:4] == b'RIFF' and len(wav) > 44
        actual = {}
        for label, headers in [('plain', []), ('hinted', [encoded(names)])]:
            result = post(port, 'stt', wav, headers, locale=locale)
            assert result['local'] is True and result['text'].strip() and result['locale'] == locale
            actual[label] = result['text']
        expected = set(re.findall(r'\w+', phrase.casefold()))
        heard = set(re.findall(r'\w+', actual['hinted'].casefold()))
        unexpected = set(map(str.casefold, names)).difference(expected).intersection(heard)
        assert not unexpected, 'Injected names'
        assert set(map(str.casefold, names)).intersection(expected) <= heard, 'Missing name'
        results.append(dict(source=phrase, **actual))
    print(json.dumps(dict(rejected=len(invalid), silence=3, pairs=results, synthetic=True), ensure_ascii=False))


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('loopback_port', type=int)
    args = parser.parse_args()
    if not __debug__ or not 1024 <= args.loopback_port <= 65535:
        parser.error('assertions and an unprivileged local test port required')
    exercise(args.loopback_port)
