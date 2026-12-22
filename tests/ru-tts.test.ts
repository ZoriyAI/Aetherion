import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer,type Server} from 'node:http';
import {normalizeForRuTTS,prepareRuTTS,isRuTtsLexicon} from '../src/ru-tts.ts';
import {speech} from '../src/speech.ts';

test('RU v5 mechanical notation becomes spoken words with stress markers', () => {
 assert.equal(normalizeForRuTTS('КД 15; СЛ 12; 15/24 ХП; БМ +3; 2d6+3; d20; −2.'),
  'класс доспе+ха пятнадцать; сло+жность двенадцать; пятнадцать из двадцати четырёх хито+в; бо+нус мастерства+ плюс три; два ку+бика на шесть плюс три; двадцатигра+нник; ми+нус два.');
 assert.equal(normalizeForRuTTS('1d20, 1d8, 2d6, 4d4, 5d10, 11d6, 21d6, 22d6, 25d6.'),
  'двадцатигра+нник, один ку+бик на восемь, два ку+бика на шесть, четыре ку+бика на четыре, пять ку+биков на десять, одиннадцать ку+биков на шесть, двадцать один ку+бик на шесть, двадцать два ку+бика на шесть, двадцать пять ку+биков на шесть.');
 assert.equal(normalizeForRuTTS('D20+2, 2д6 − 1, меч +1, -3'), 'двадцатигра+нник плюс два, два ку+бика на шесть ми+нус один, меч плюс один, ми+нус три');
});
test('number agreement includes genitive denominator and safe large identifiers', () => {
 assert.equal(normalizeForRuTTS('1/101 ХП; 2/1000 ХП; 2000'), 'один из ста одного хито+в; два из одной тысячи хито+в; две тысячи');
 assert.equal(normalizeForRuTTS('0, 11, 42, 999, 1000000'), 'ноль, одиннадцать, сорок два, девятьсот девяносто девять, один миллион');
 assert.equal(normalizeForRuTTS('1000000000000000000').startsWith('один ноль ноль'), true);
 assert.equal(normalizeForRuTTS('ХП; КД; СЛ; БМ'), 'хи+ты; класс доспе+ха; сло+жность; бо+нус мастерства+');
});
test('world lexicon matches whole Unicode names, respects longest entry and existing stress', () => {
 const lexicon = { Этерион: 'Эте+рион', Малакор: 'Малако+р', 'Новый Малакор': 'Но+вый Малако+р' };
 assert.equal(normalizeForRuTTS('Этерион, Малакор! Новый Малакор. Малакорский Эте+рион.', lexicon), 'Эте+рион, Малако+р! Но+вый Малако+р. Малакорский Эте+рион.');
 assert.equal(normalizeForRuTTS('Этерион', { Этерион: 'Эте+рион' }), 'Эте+рион');
 assert.equal(normalizeForRuTTS('А.Б, АхБ.', { 'А.Б': 'А+ Б' }), 'А+ Б, АхБ.');
 assert.equal(isRuTtsLexicon({ Имя: '[voice: override]' }), false);
 assert.equal(isRuTtsLexicon(null), false); assert.equal(isRuTtsLexicon([]), false);
 assert.throws(() => normalizeForRuTTS('Имя', { Имя: '<speak/>' }));
});
test('Markdown is stripped and direction controls are separate from speech', () => {
 assert.deepEqual(prepareRuTTS('**Привет**, `искатель`! [emotion: calm] [voice: keeper] *Слушай.*'), { text: 'Привет, искатель! Слушай.', metadata: { emotions: ['calm'], voices: ['keeper'] } });
 assert.equal(normalizeForRuTTS('ты[emotion: calm]вошёл'), 'ты вошёл');
 assert.equal(normalizeForRuTTS('Ты вошёл. Она вошла.'), 'Ты вошёл. Она вошла.');
 const text = normalizeForRuTTS('КД 15, 2d6+3, Этерион.', { Этерион: 'Эте+рион' });
 assert.equal(normalizeForRuTTS(text, { Этерион: 'Эте+рион' }), text, 'stress insertion is idempotent');
});
async function listen(server: Server): Promise<string> {
 await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
 const address = server.address(); if (!address || typeof address === 'string') throw new Error('Missing fixture listener');
 return `http://127.0.0.1:${address.port}`;
}
async function close(server: Server): Promise<void> { await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve())); }

test('audio proxy normalizes RU before worker, preserves EN bytes and rejects malformed JSON with 400', async () => {
 const previous = process.env.AETHERION_SPEECH_URL;
 const forwarded: { path: string; body: string }[] = [];
 const worker = createServer(async (req, res) => {
  const chunks: Buffer[] = []; for await (const chunk of req) chunks.push(Buffer.from(chunk));
  forwarded.push({ path: req.url ?? '', body: Buffer.concat(chunks).toString('utf8') });
  res.writeHead(200, { 'Content-Type': 'audio/wav' }); res.end(Buffer.from('fixture audio'));
 });
 const proxy = createServer((req, res) => { void speech(req, res, { Этерион: 'Эте+рион' }); });
 try {
  process.env.AETHERION_SPEECH_URL = await listen(worker);
  const base = await listen(proxy);
  const post = (body: string) => fetch(base + '/audio/tts', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body });
  const result = await post(JSON.stringify({ text: '**Этерион**: КД 15 [emotion: calm]', locale: 'ru-RU', speaker: 'gm' }));
  assert.equal(result.status, 200); assert.equal(result.headers.get('content-type'), 'audio/wav'); assert.equal(await result.text(), 'fixture audio');
  const request = JSON.parse(forwarded[0].body);
  assert.equal(request.text, 'Эте+рион: класс доспе+ха пятнадцать');
  assert.deepEqual(request.ttsMetadata, { emotions: ['calm'], voices: [] });
  assert.equal(forwarded[0].path, '/tts');
  const custom = await post(JSON.stringify({ text: 'Малакор', locale: 'ru-RU', ttsLexicon: { Малакор: 'Малако+р' } }));
  assert.equal(custom.status, 200); await custom.arrayBuffer(); assert.equal(JSON.parse(forwarded[1].body).text, 'Малако+р');
  const english = '{ "text": "**HP 15/24** d20 [voice: keeper]", "locale": "en-US", "speaker": "npc" }';
  const en = await post(english); assert.equal(en.status, 200); await en.arrayBuffer(); assert.equal(forwarded[2].body, english);
  for (const body of ['{broken', 'null', '[]', '42', '{}', '{"text":"Hi","locale":["ru-RU"]}', '{"text":"[emotion: calm]","locale":"ru-RU"}', '{"text":"Имя","locale":"ru-RU","ttsLexicon":{"Имя":"<speak/>"}}']) {
   const bad = await post(body); assert.equal(bad.status, 400, body); await bad.arrayBuffer();
  }
  assert.equal(forwarded.length, 3, 'invalid requests never reach synthesizer');
  process.env.AETHERION_SPEECH_URL = '';
  const badOffline = await post('{bad'); assert.equal(badOffline.status, 400); await badOffline.arrayBuffer();
 } finally {
  if (previous === undefined) Reflect.deleteProperty(process.env, 'AETHERION_SPEECH_URL'); else process.env.AETHERION_SPEECH_URL = previous;
  await close(proxy); await close(worker);
 }
});
