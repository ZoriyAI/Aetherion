// Companion for campaign-spoken-table.py. Synthetic voices and genuine local services only.
import { readFileSync, writeFileSync } from 'node:fs';
import { Readable } from 'node:stream';
import { randomBytes } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import assert from 'node:assert/strict';
import { CampaignVoice, sharedNarration } from '../../ops/pilot-2.0/lan/campaign-voice.mjs';
import { createArchitect } from '../../ops/pilot-2.0/lan/world-architect.mjs';
import { classes } from '../mobile-shell/src/browser/campaign-words.mjs';
import { classGuide } from '../mobile-shell/src/browser/campaign-class-guide.mjs';
import { vocabulary } from '../mobile-shell/src/browser/campaign-world-terms.mjs';
import { equipment } from '../mobile-shell/src/browser/campaign-equipment.mjs';

const { operation, response, words, premise, attempt = 1, slow = false } = JSON.parse(readFileSync(0, 'utf8'));
const token = randomBytes(32).toString('hex');
const save = (path, data) => writeFileSync(path, data, { flag:'wx', mode:0o600 });
const port = process.env.AETHERION_SPEECH_PORT;
const voice = new CampaignVoice(port);

async function request(kind, body, part = 0) {
  const v = response.view;
  const req = Readable.from([body]);
  req.url = '/api/voice/' + kind;
  req.headers = {
    'content-length': String(body.length), 'content-type': kind === 'tts' ? 'application/json' : 'audio/wav',
    'x-table-view': [response.gameId ?? '-', v.revision, v.seat].join('/'),
    'x-speech-locale': 'ru-RU', 'x-voice-part': String(part)
  };
  return voice.request(token, req, AbortSignal.timeout(52000));
}

async function player() {
  // Synthesize the bot's microphone input locally; only recognition goes through the player's route.
  const clip = await fetch('http://127.0.0.1:' + port + '/tts', {
    method:'POST', redirect:'error', signal:AbortSignal.timeout(45000),
    headers:{'Content-Type':'application/json','X-Speech-Locale':'ru-RU'},
    body:JSON.stringify({text:words, locale:'ru-RU', speaker:response.view.seat === 'p1' ? 'npc' : 'gm'})
  });
  assert.equal(clip.status, 200);
  const synthetic = Buffer.from(await clip.arrayBuffer());
  // Only the synthetic speaker varies its pace. Keep the real service and player audio unchanged.
  const wav = slow ? execFileSync('ffmpeg', ['-nostdin','-v','error','-i','pipe:0',
    '-af','atempo=0.86','-f','wav','pipe:1'], {input:synthetic,maxBuffer:8*1024*1024}) : synthetic;
  assert.equal(wav.toString('ascii',0,4),'RIFF');
  assert.ok(Number.isInteger(attempt) && attempt >= 1 && attempt <= 6);
  const suffix = attempt === 1 ? '' : '-try' + attempt;
  save('mic-' + response.view.revision + suffix + '.wav', wav);
  const [body] = await request('stt', wav);
  const text = JSON.parse(body).text;
  assert.equal(typeof text, 'string');
  return {text, bytes:wav.length};
}

async function narrator() {
  const expected = sharedNarration(response.view, 'RU');
  if (!expected) return {parts:0, bytes:0};
  let count = 1, bytes = 0;
  for (let index=0; index<count; index++) {
    const [wav,,parts] = await request('tts', Buffer.from('{}'), index);
    assert.equal(wav.toString('ascii',0,4), 'RIFF');
    save('gm-' + response.view.revision + '-' + index + '.wav', wav);
    if (index) assert.equal(parts, count);
    count = parts;
    bytes += wav.length;
  }
  return {parts:count, bytes};
}

async function design() {
  const architect = createArchitect({equipment, includeSpecies:true, includeAppearances:true,
    classes, vocabulary, classGuide, env:process.env});
  const body = Buffer.from(JSON.stringify({locale:'RU',sourceKind:'ORIGINAL',premise}));
  const result = await architect(token, body, AbortSignal.timeout(360000), stage => console.error(stage.stage));
  assert.equal(result.mode, 'model');
  assert.equal(result.roles.length, 12);
  assert.equal(Object.keys(result.worldTerms.species).length, 10);
  return {premise, worldTerms:result.worldTerms};
}

if (operation === 'design') {
  console.log(JSON.stringify(await design()));
} else {
  assert.ok(['narrator','player'].includes(operation));
  voice.observe(token, response);
  console.log(JSON.stringify(await (operation === 'player' ? player() : narrator())));
}
