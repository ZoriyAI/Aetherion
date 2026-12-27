// Two isolated copies of one unpublished roll. Real Chrome, LAN, JVM and SQLite.
// The only accepted input is the synthetic fixture produced here, never a player's campaign.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {once} from 'node:events';
import {copyFile,mkdir,readFile,readdir,writeFile} from 'node:fs/promises';
import {createServer} from 'node:http';
import {createRequire} from 'node:module';
import {networkInterfaces} from 'node:os';
import {join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {startPreview,stopPreview,unusedPort} from './campaign-probe.mjs';
import {words} from '../../../pilot-v2/mobile-shell/src/browser/campaign-words.mjs';

const [dist,output,nic,hash] = process.argv.slice(2);
assert.ok(dist && output && nic && /^[0-9a-f]{64}$/.test(hash ?? '') && process.env.PLAYWRIGHT_MODULE,
  'Set PLAYWRIGHT_MODULE and pass DIST NEW_DIRECTORY PRIVATE_NIC SERVER_JAR_SHA256');
const home = resolve(dist), root = resolve(output);
const ips = networkInterfaces()[nic]?.filter(row => row.family === 'IPv4' && !row.internal);
assert.equal(ips?.length,1);
const ip = ips[0].address;
assert.match(ip,/^(10\.|192\.168\.|172\.(1[6-9]|2[0-9]|3[01])\.)/);
const sha = data => createHash('sha256').update(data).digest('hex');
const jars = (await readdir(join(home,'lib'))).filter(name => /^server-app-.+\.jar$/.test(name));
assert.equal(jars.length,1);
assert.equal(sha(await readFile(join(home,'lib',jars[0]))),hash);
const {chromium} = createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE);
const launcher = fileURLToPath(new URL('./preview.mjs',import.meta.url));
const gear = fileURLToPath(new URL('../../../pilot-v2/verification/campaign-gear.py',import.meta.url));
const fixture = join(root,'fixture'), seed = join(fixture,'before-grip.sqlite');
await mkdir(root,{mode:0o700});
const runtime = {PATH:process.env.PATH,HOME:process.env.HOME,...(process.env.JAVA_HOME ? {JAVA_HOME:process.env.JAVA_HOME} : {})};
execFileSync('python3',['-B',gear,home,fixture,'--two-hands'],{env:{...runtime,JAVA_OPTS:'-XX:TieredStopAtLevel=1'}});
const baselineHash = sha(await readFile(seed));
const port = await unusedPort(ip), origin = 'http://' + ip + ':' + port;
let calls = 0, server, browser;
const model = createServer((req,res) => { calls++; res.writeHead(503); res.end(); });
model.listen(0,'127.0.0.1');
await once(model,'listening');
const env = {...runtime,AETHERION_CAMPAIGN:'1',AETHERION_PREVIEW_PORT:String(port),
  AETHERION_AI_PORT:String(model.address().port),AETHERION_AI_MODEL:'no-calls',AETHERION_RECALL:'0'};
const start = () => startPreview(process.execPath,[launcher,home,join(root,'samples'),nic,hash],env,origin,join(root,'server.log'));

function readSave(file) {
  const inspect = `import json,sqlite3,sys,pathlib
with sqlite3.connect(pathlib.Path(sys.argv[1]).as_uri()+'?mode=ro',uri=True) as db:
 assert db.execute('PRAGMA integrity_check').fetchone()==('ok',)
 assert not db.execute('PRAGMA foreign_key_check').fetchall()
 state=json.loads(db.execute('SELECT payload FROM campaign_saves').fetchone()[0])
 n=db.execute('SELECT count(*) FROM campaign_event_trail').fetchone()[0]
 print(json.dumps(dict(events=n,decisions=state['party']['decisions'])))`;
  return JSON.parse(execFileSync('python3',['-B','-c',inspect,file],{encoding:'utf8'}));
}

async function branch(locale,two,width,height) {
  const ctx = await browser.newContext({viewport:{width,height},isMobile:true,hasTouch:true});
  assert.ok((await ctx.request.get(origin+'/')).ok());
  const cookie = (await ctx.cookies()).find(c => c.name === 'aetherionEntry');
  const folder = join(root,'samples','campaigns',sha(cookie.value));
  await mkdir(folder,{recursive:true,mode:0o700});
  const file = join(folder,'campaign.sqlite');
  await copyFile(seed,file);
  const before = readSave(file), page = await ctx.newPage(), errors = [], writes = [];
  page.on('pageerror',err => errors.push(err.message));
  const campaign = origin + '/api/campaign';
  page.on('request',req => {
    if (req.url() === campaign && req.method() === 'POST') {
      const verb = req.postDataJSON().verb;
      if (verb) writes.push(verb);
    }
  });
  async function request(act) {
    const pending = page.waitForResponse(r => r.url() === campaign && r.request().method() === 'POST',{timeout:65000});
    await act();
    const response = await pending;
    assert.equal(response.status(),200);
    return (await response.json()).view;
  }
  const view = await request(() => page.goto(origin+'/'));
  assert.equal(view.revision,before.events);
  if (locale === 'EN') await page.locator('#lang').click();
  const reaction = view.battle.reaction, t = words[locale];
  const action = (reaction ? 'ACCEPT_SAP' : 'SAP') + (two ? '_2H' : '');
  const key = action + (reaction ? '' : ':resident:opening');
  assert.ok(view.battle.legal.includes(key));
  const enemy = view.battle.members.find(m => m.id === 'resident:opening');
  const name = t[action] + (reaction ? '' : ' · ' + t.target + ': ' + enemy.name);
  const button = page.getByRole('button',{name,exact:true});
  await button.scrollIntoViewIfNeeded();
  assert.ok((await button.boundingBox()).height >= 48);
  await page.screenshot({path:join(root,locale+'.png')});
  const after = await request(() => button.tap());
  assert.equal(after.revision,view.revision+1);
  const stored = readSave(file), decision = stored.decisions.at(-1);
  assert.equal(decision.key,key);
  assert.equal(stored.events,before.events+1);
  assert.deepEqual(stored.decisions.slice(0,-1),before.decisions);
  const dice = decision.rolls.map(r => r.sides);
  assert.equal(dice[0],20);
  assert.ok(dice.every(sides => sides === 20 || sides === (two ? 10 : 8)));
  await stopPreview(server);
  server = await start();
  assert.deepEqual(await request(() => page.reload()),after);
  assert.deepEqual(readSave(file),stored);
  assert.deepEqual(writes,[reaction ? 'REACT' : 'BATTLE']);
  assert.deepEqual(errors,[]);
  assert.equal(calls,0);
  await ctx.close();
  return {locale,width,height,key,revision:after.revision,dice,writes,calls,resume:true};
}

try {
  server = await start();
  browser = await chromium.launch({headless:true,executablePath:process.env.PLAYWRIGHT_EXECUTABLE_PATH || '/usr/bin/google-chrome',
    args:['--no-sandbox','--no-proxy-server']});
  const samples = [await branch('RU',true,390,844),await branch('EN',false,412,915)];
  assert.equal(sha(await readFile(seed)),baselineHash);
  const proof = {status:'PASS',provider:'SCRIPTED',serverJarSha256:hash,baselineHash,samples};
  await writeFile(join(root,'proof.json'),JSON.stringify(proof,null,2)+'\n',{mode:0o600,flag:'wx'});
  console.log(JSON.stringify(proof));
} finally {
  await browser?.close();
  await stopPreview(server);
  model.close();
}
