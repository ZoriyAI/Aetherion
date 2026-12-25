// Local operator verification. Use an isolated preview home and the sample table.json only.
const assert = require('node:assert/strict');
const {readFileSync,writeFileSync} = require('node:fs');
const engines = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const [url,stage,stateFile,engine='chromium'] = process.argv.slice(2);
const notes = ['Под аркой виден синий герб.', 'У ворот горит фонарь.'];
const phase = (p,name) => p.locator('#turn[data-phase="'+name+'"]').waitFor({timeout:18000});

async function checkView(p,allowed) {
  const {body,stored,overflow,tooSmall} = await p.evaluate(()=>({
    body:document.documentElement.outerHTML,stored:JSON.stringify([localStorage,sessionStorage,history.state,location.href]),
    overflow:document.documentElement.scrollWidth > innerWidth,
    tooSmall:Array.from(document.querySelectorAll('button')).filter(b=>b.offsetWidth<48 || b.offsetHeight<48).map(b=>b.id)
  }));
  assert(!overflow);
  assert.deepEqual(tooSmall,[]);
  const tree=await p.locator('body').ariaSnapshot();
  for (const note of notes) {
    assert(!stored.includes(note));
    assert.equal(body.includes(note),note===allowed,'wrong private content in DOM');
    assert.equal(tree.includes(note),note===allowed,'wrong private content in accessibility tree');
  }
}

async function shot(p,name) {
  if(!process.env.PILOT_SHOTS) return;
  await p.evaluate(()=>document.fonts.ready);
  await p.screenshot({path:process.env.PILOT_SHOTS+'/'+name+'.png'});
}

async function neutral(p,seat) {
  await phase(p,'HANDOFF');
  assert((await p.locator('#detail').textContent()).endsWith(' '+seat));
  await checkView(p,null);
}

async function reveal(p,seat) {
  const response=p.waitForResponse(r=>r.url().endsWith('/api/table/reveal'));
  await p.locator('#compass').click();
  const answer=await response;
  assert.equal(answer.status(),200);
  assert.equal(answer.headers()['cache-control'],'no-store');
  const data=await answer.json();
  assert.equal(data.seat,seat);
  assert.equal(data.message,notes[seat-2]);
  assert(!JSON.stringify(data).includes(notes[3-seat]));
  assert.deepEqual(Object.keys(data).sort(),['key','message','phase','revision','seat','targetSeat']);
  await phase(p,'OPPORTUNITY');
  await checkView(p,notes[seat-2]);
}

async function answer(p,id,seat) {
  const pending=p.waitForResponse(r=>r.url().endsWith('/api/table/answer'));
  await p.locator(id).click();
  const res=await pending;
  const next=await res.json();
  assert.deepEqual(Object.keys(next).sort(),['key','revision','seat']);
  assert.equal(next.seat,seat);
  await neutral(p,seat);
}

async function first(p,browser) {
  await neutral(p,2);
  await shot(p,'handoff');
  const guest=await browser.newPage();
  await guest.goto(url);
  await phase(guest,'BLOCKED');
  await checkView(guest,null);
  await guest.close();
  await p.bringToFront();
  await p.reload();
  await neutral(p,2);
  await reveal(p,2);
  await shot(p,'first');
  await p.locator('#locale').click();
  await checkView(p,notes[0]);
  await shot(p,'first-en');
  await p.evaluate(()=>window.dispatchEvent(new Event('blur')));
  await phase(p,'HIDDEN');
  await checkView(p,null);
  await p.reload();
  await neutral(p,2);
  await reveal(p,2);
  await answer(p,'#decline',3);
}

async function delayReveal(p) {
  let arrived, release;
  const waiting=new Promise(r=>arrived=r);
  const blocked=new Promise(r=>release=r);
  await p.route('**/api/table/reveal',async route=>{
    const response=await route.fetch();
    arrived();
    await blocked;
    await route.fulfill({response}).catch(()=>{});
  },{times:1});
  await p.locator('#compass').click();
  await waiting;
  await p.evaluate(()=>window.dispatchEvent(new Event('pagehide')));
  release();
  await phase(p,'HIDDEN');
  await checkView(p,null);
  await p.reload();
}

async function last(p) {
  await neutral(p,3);
  await delayReveal(p);
  await neutral(p,3);
  await reveal(p,3);
  await p.evaluate(note=>{
    const marker=document.createElement('span');
    marker.id='test-foreign';marker.hidden=true;marker.textContent=note;
    document.body.append(marker);
  },notes[0]);
  await assert.rejects(()=>checkView(p,notes[1]),/wrong private content in DOM/);
  await p.evaluate(()=>{document.getElementById('test-foreign').textContent='';});
  for(const width of [320,390,412]) {
    await p.setViewportSize({width,height:width===320?568:width===390?844:915});
    await checkView(p,notes[1]);
    await shot(p,'decision-'+width);
  }
  // Drop the HTTP response only after the real Kotlin process has committed the choice.
  await p.route('**/api/table/answer',async route=>{
    const committed=await route.fetch();
    assert.equal(committed.status(),200);
    assert.equal((await committed.json()).revision,2);
    await route.abort();
  },{times:1});
  await p.locator('#accept').click();
  await phase(p,'RETRY');
  await checkView(p,null);
  await p.locator('#compass').click();
  await neutral(p,1);
  await p.locator('#compass').click();
  await phase(p,'MOVED');
  await checkView(p,null);
  const result=await p.locator('#detail').textContent();
  assert.match(result,/25/);
  await shot(p,'return');
  await p.reload();
  await neutral(p,1);
  await p.locator('#compass').click();
  await phase(p,'MOVED');
  assert.equal(await p.locator('#detail').textContent(), result);
}

(async()=>{
  assert(/^http:\/\/[\d.]+:\d+\/$/.test(url) && ['start','resume'].includes(stage));
  const browser=await engines[engine].launch({
    executablePath:process.env[engine.toUpperCase()+'_PATH'] || undefined,
    args:engine==='chromium'?['--no-proxy-server']:[]
  });
  try {
    const c=await browser.newContext({locale:'ru-RU',viewport:{width:390,height:844},
      ...(stage==='resume'?{storageState:JSON.parse(readFileSync(stateFile))}:{})});
    const p=await c.newPage();
    const errors=[];
    p.on('pageerror',e=>errors.push(String(e)));
    await p.goto(url);
    if(stage==='start') {
      await first(p,browser);
      writeFileSync(stateFile,JSON.stringify(await c.storageState()),{mode:0o600,flag:'wx'});
    } else await last(p);
    assert.deepEqual(errors,[]);
    console.log(engine,stage,'PASS');
  } finally {await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
