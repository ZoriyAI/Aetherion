// Dedicated test LAN instance only. Creates a new two-seat campaign and loses one accepted response.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {isIPv4}=require('node:net');
const {resolve,join}=require('node:path');
const {PLAYWRIGHT_MODULE,PLAYWRIGHT_EXECUTABLE_PATH}=process.env;
const [origin,fixturePath,resultPath]=process.argv.slice(2);
assert.ok(origin && fixturePath && resultPath && PLAYWRIGHT_MODULE && PLAYWRIGHT_EXECUTABLE_PATH,
  'Provide PLAYWRIGHT_MODULE, PLAYWRIGHT_EXECUTABLE_PATH and arguments https://host:port inputDir newOutputDir');
const url=new URL(origin);
const base=url.origin, dir=resolve(resultPath);
assert.ok(url.protocol==='https:' && !url.username && !url.password && isIPv4(url.hostname)
  && /^(10\.|192\.168\.|172\.(1[6-9]|2[0-9]|3[01])\.)/.test(url.hostname),'Expected a private HTTPS table');
const {chromium}=require(PLAYWRIGHT_MODULE);
fs.mkdirSync(dir,{mode:0o700});
const audio=join(dir,'microphone.wav');
const write=x=>fs.writeFileSync(audio,fs.readFileSync(join(fixturePath,x+'.wav')),{mode:0o600});
write('walk');
(async()=>{
 const {words}=await import('../../../pilot-v2/mobile-shell/src/browser/campaign-words.mjs'),t=words.RU;
 const browser=await chromium.launch({executablePath:PLAYWRIGHT_EXECUTABLE_PATH,headless:true,
 args:['--no-proxy-server','--use-fake-device-for-media-stream','--use-file-for-fake-audio-capture='+audio,'--use-fake-ui-for-media-stream']});
 const ctx=await browser.newContext({viewport:{width:390,height:844},hasTouch:true,isMobile:true,locale:'ru-RU'});
 const p=await ctx.newPage();p.setDefaultTimeout(16000);
 const errors=[],events=[],audios=[];
 p.on('pageerror',e=>{errors.push(e.name);console.log('Client error',e.name)});
 p.on('response',async r=>{if(r.url().includes('/api/voice/')){audios.push([r.url().split('/').pop(),r.status()]);console.log('voice',audios.at(-1))}});
 let lost=0;
 await p.route('**/api/campaign',async route=>{
   const body=route.request().postDataJSON();
   if(!lost && body.verb==='SPEAK'){
     const res=await route.fetch({timeout:495000,maxRedirects:0}).catch(()=>null);
     if (!res || res.status()!==200) {
       console.log('Test proxy did not receive an accepted turn. Check the test CA and model.');
       return route.abort('failed');
     }
     lost=(await res.json()).view.revision;
     console.log('lost acknowledged rev',lost);
     return route.abort('failed');
   }
   await route.continue();
 });
 const btn=k=>p.getByRole('button',{name:t[k],exact:true});
 let v;
 async function action(fn){
   const should=p.waitForResponse(r=>r.url()===base+'/api/campaign',{timeout:510000});
   await fn();
   const r=await should,b=await r.json(),cmd=r.request().postDataJSON();
   assert.equal(r.status(),200,cmd.verb+' '+r.status());
   await p.locator('#stage[aria-busy=false]').waitFor();
   v=b.view;
   console.log(cmd.verb??'RESUME',v?.revision,v?.seat,v?.phase,v?.answer?.kind,v?.finale?.stage);
   events.push([cmd.verb??'RESUME',v?.revision,v?.seat,v?.phase,v?.answer?.kind,v?.finale?.stage]);
   fs.writeFileSync(dir+'/events.json',JSON.stringify({events,audios,errors}));
 }
 const click=k=>action(()=>btn(k).click());
 const shot=async k=>{
  await p.screenshot({path:dir+'/'+k+'.png'});
  const size=await p.locator('#campaign-sheet').evaluate(n=>[n.clientWidth,n.scrollWidth,document.documentElement.scrollWidth]);
  assert.ok(size[2]<=391&&size[1]<=size[0]+1,JSON.stringify(size));
 };
 const speak=async (clip,secs,field,desired)=>{
  write(clip);
  const mic=p.locator('[data-voice-action=record]').first();
  const previous=events.length;
  await mic.click();await p.getByText('Закончить запись',{exact:true}).waitFor();
  await p.waitForTimeout(Math.max(secs*1000,fs.statSync(audio).size/96-320));await mic.click();
  await p.getByText('Проверьте текст перед отправкой.',{exact:true}).waitFor({timeout:55000});
  const val=await p.locator(field).inputValue();
  console.log('heard',clip,val.slice(0,115));assert.ok(val.length>8);assert.equal(events.length,previous);
  if(desired) assert.match(val,desired);
 };
 const sound=async (auto=false)=>{
  if(!auto)await p.locator('[data-voice-action=play]').click();
  await p.getByText('Говорит ведущий',{exact:true}).waitFor({timeout:50000});
  await p.getByText('Говорит ведущий',{exact:true}).waitFor({state:'hidden',timeout:120000});
 };
 const sheet=async()=>{
  await shot('ready-'+v.seat);
  assert.equal(await p.locator('input[type=number][name=strength]').count(),0);
  await action(()=>p.getByRole('button',{name:'Принять готовый лист',exact:true}).click());
  assert.ok(v.sheet);
  assert.equal(v.seat==='p1'?v.sheet.charisma:v.sheet.strength,17);
 };
 const reveal=async()=>{
  assert.equal(v.phase,'HANDOFF');assert.equal(await p.locator('.voice-controls,textarea,[name=words]').count(),0);
  assert.deepEqual(Object.keys(v).sort(),['phase','revision','seat']);await shot('handoff-'+v.revision);
  await action(()=>p.reload());assert.equal(v.phase,'HANDOFF');await click('reveal');
 };
 const speech=async (clip,line)=>{
  await speak(clip,3.5,'textarea[name=words]',line);await shot('review-'+v.seat);
  if (clip==='wave') {
    await p.locator('textarea[name=words]').fill('Я смотрю на море и машу рукой.');
    assert.equal(await p.locator('textarea[name=words]').inputValue(),'Я смотрю на море и машу рукой.');
  }
  await btn('review').click();
  if(!lost){
   await btn('confirm').click();
   await btn('retry').waitFor({timeout:500000});
   assert.ok(lost,'No committed operation to recover');
   await shot('offline');
   await action(()=>p.reload());
   assert.equal(v.revision,lost);
   assert.equal(await btn('retry').count(),0);
  }else await click('confirm');
  if(v.pending && v.plan && !v.activity){
   assert.ok(v.plan.onSuccess && v.plan.onFailure);
   await action(()=>p.reload());assert.ok(v.plan);await click('roll');
  }
  assert.ok(v.canFinish && v.recent.length && !v.pending && !v.activity, 'Expected a settled turn');
  if(await p.locator('[data-voice-action=play]').count())await sound(false);
 };
 try {
  await action(()=>p.goto(base+'/'));assert.ok(await p.evaluate(()=>window.isSecureContext));
  await p.locator('[name=count]').selectOption('2');
  await p.locator('[name=premise]').fill('На берегу тихого моря в селении Лунный Мост вечером зажигают фонари. Двое друзей пришли к морю на праздник. Смотритель встречает гостей песнями.');
  const {manualRoster}=await import('./verify-character-controls.mjs');
  await manualRoster(p,'RU',[{seat:'p1',character:'Рада',basis:'SORCERER'},{seat:'p2',character:'Марк',basis:'FIGHTER'}]);
  await shot('create');await click('create');await shot('draft');await sound();await click('accept');await sheet();
  await speech('walk',/фонарь/i);
  await p.locator('[name=next]').selectOption('p2');await click('pass');await reveal();await sheet();
  await action(()=>p.reload());await click('CONTINUE');
  await speech('wave',/море/i);
  const finish=p.locator('[data-action=finish]');await finish.locator('xpath=ancestor::details').locator('summary').click();
  await action(()=>finish.click());
  for(let i=0;i<2;i++){
   assert.equal(v.finale.stage,'CLOSE');
   await speak(i?'thanks':'ending',i?2.7:3.1,'#finale-sign-form [name=words]',i?/спасибо/i:/рассвете/i);
   await action(()=>p.locator('[data-action=finale-sign]').click());
   if(!i)await reveal();
  }
  assert.equal(v.finale.stage,'CLOSED');await sound();await shot('finale');const saved=JSON.stringify(v);
  await action(()=>p.reload());assert.equal(JSON.stringify(v),saved);assert.equal(errors.length,0);
  assert.equal(lost,4);assert.ok(audios.filter(a=>a[0]==='tts').length>=2);assert.equal(audios.filter(a=>a[0]==='stt').length,4);assert.ok(audios.every(a=>a[1]===200));console.log('PASS',events.length,audios.length);
 } catch(e){await p.screenshot({path:dir+'/error.png'}).catch(()=>{});console.error('Verification failed at',events.at(-1)?.slice(0,3),e.name,e.message.slice(0,220));throw e;}
 finally{await browser.close()}
})().catch(()=>process.exitCode=1);
