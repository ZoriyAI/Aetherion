import test from 'node:test';
import assert from 'node:assert/strict';
import {readPreview,creatingWorld} from '../src/browser/campaign-creation.mjs';

const encoder=new TextEncoder();
const result={roles:[{basis:'WIZARD',title:'Хранитель моря 🌊',path:'Лунный архив',hook:'Изучает море.'}],mode:'model'};
const progress=[{stage:'CONCEPT'},{stage:'LOOKUP'},
  {stage:'CONNECTIONS',count:2,titles:['Море 🌊','Époque ancienne']},
  {stage:'SOCIETY',count:2},{stage:'HEROES',count:2},{stage:'REPAIR'},{stage:'PROOFREAD'}];
const wire=frames=>frames.map(frame=>JSON.stringify(frame)+'\n').join('');
function streamed(bytes,{chunks=[bytes],ok=true,type='application/x-ndjson; charset=utf-8'}={}){
  const body=new ReadableStream({start(controller){for(const chunk of chunks)controller.enqueue(chunk);controller.close();}});
  let jsonCalls=0;
  return {ok,body,headers:{get:name=>name==='content-type'?type:null},
    json(){jsonCalls++;throw Error('NDJSON_MUST_NOT_USE_JSON');},get jsonCalls(){return jsonCalls;}};
}
const stream=text=>streamed(encoder.encode(text));
async function rejectStream(text,error){
  const response=stream(text),seen=[];
  await assert.rejects(readPreview(response,frame=>seen.push(frame)),error);
  assert.equal(response.body.locked,false,'stream reader lock released after rejection');
  assert.equal(response.jsonCalls,0);return seen;
}

test('NDJSON decodes all public progress stages and returns the single terminal result',async()=>{
  const response=stream(wire([...progress,{result}])),seen=[];
  assert.deepEqual(await readPreview(response,frame=>seen.push(frame)),result);
  assert.deepEqual(seen,progress);assert.equal(response.body.locked,false);assert.equal(response.jsonCalls,0);
});
test('every byte split preserves UTF-8 characters, JSON lines and progress order',async()=>{
  const bytes=encoder.encode(wire([progress[2],{result}]));
  for(let offset=0;offset<=bytes.length;offset++){
    const response=streamed(bytes,{chunks:[bytes.slice(0,offset),bytes.slice(offset)]}),seen=[];
    assert.deepEqual(await readPreview(response,frame=>seen.push(frame)),result,'split '+offset);
    assert.deepEqual(seen,[progress[2]],'progress split '+offset);assert.equal(response.body.locked,false);
  }
});
test('byte-by-byte stream handles fragmented multibyte codepoints and interspersed empty transport chunks',async()=>{
  const bytes=encoder.encode(wire([...progress,{result}]));
  const chunks=Array.from(bytes,byte=>Uint8Array.of(byte)).flatMap(chunk=>[new Uint8Array(),chunk]);
  const response=streamed(bytes,{chunks}),seen=[];
  assert.deepEqual(await readPreview(response,frame=>seen.push(frame)),result);assert.deepEqual(seen,progress);
  assert.equal(response.body.locked,false);
});
test('CRLF framing and terminal-only response remain supported',async()=>{
  const response=stream(wire([progress[0],{result}]).replaceAll('\n','\r\n')),seen=[];
  assert.deepEqual(await readPreview(response,frame=>seen.push(frame)),result);assert.deepEqual(seen,[progress[0]]);
  assert.deepEqual(await readPreview(stream(wire([{result}])),()=>assert.fail('no progress expected')),result);
});
for(const [name,text] of [
  ['empty response',''],['progress without terminal',wire(progress)],
  ['terminal without newline',JSON.stringify({result})],
  ['truncated terminal JSON',wire([progress[0]])+'{"result":'],
  ['trailing bytes',wire([{result}])+'unfinished'],
])test('NDJSON rejects '+name+' and releases its lock',async()=>{
  await rejectStream(text,/PREVIEW_TRUNCATED/);
});
for(const frame of [{error:'UNAVAILABLE'},{stage:'HEROES',error:'UNAVAILABLE'},
  {stage:'DRAFT'},{stage:'UNKNOWN'},{result,extra:true},{message:'not a progress frame'}]){
  test('NDJSON rejects error or foreign frame '+JSON.stringify(frame),async()=>{
    await rejectStream(wire([progress[0],frame,{result}]),/BAD_PREVIEW_STREAM/);
  });
}
for(const terminal of [result,null,false,0,''])test('a duplicate terminal never replaces an earlier result '+JSON.stringify(terminal),async()=>{
  await rejectStream(wire([{result:terminal},{result}]),/BAD_PREVIEW_STREAM/);
});
test('terminal result must be an object rather than a primitive or array',async()=>{
  for(const value of [null,false,0,'',true,1,'wrong',[]])await rejectStream(wire([{result:value}]),/BAD_PREVIEW_STREAM/);
});
for(const after of [{stage:'HEROES'},{error:'LATE_FAILURE'},{result}])test('no frames are accepted after a terminal '+JSON.stringify(after),async()=>{
  const seen=await rejectStream(wire([progress[0],{result},after]),/BAD_PREVIEW_STREAM/);
  assert.deepEqual(seen,[progress[0]],'post-terminal progress never reaches the UI');
});
test('blank NDJSON records and malformed JSON are rejected rather than skipped',async()=>{
  await rejectStream('\n'+wire([{result}]),/BAD_PREVIEW_STREAM/);
  await rejectStream(wire([progress[0]])+'\n'+wire([{result}]),/BAD_PREVIEW_STREAM/);
  for(const line of ['{"stage":','not JSON','null','[]','true'])await rejectStream(line+'\n'+wire([{result}]));
});
for(const bytes of [Uint8Array.of(0xff),Uint8Array.of(0xc3,0x28),Uint8Array.of(0xe2,0x82)]){
  test('invalid or incomplete UTF-8 is rejected '+Array.from(bytes).join(','),async()=>{
    const response=streamed(bytes);await assert.rejects(readPreview(response,()=>{}),TypeError);
    assert.equal(response.body.locked,false);
  });
}
test('a stream read failure propagates and releases the reader lock',async()=>{
  const failure=Error('CONNECTION_LOST');
  const body=new ReadableStream({start(controller){controller.error(failure);}});
  const response={ok:true,headers:{get:()=> 'application/x-ndjson'},body};
  await assert.rejects(readPreview(response,()=>{}),error=>error===failure);assert.equal(body.locked,false);
});
test('progress callback failure propagates without returning the queued result',async()=>{
  const failure=Error('UI_STOPPED'),response=stream(wire([progress[0],{result}]));
  await assert.rejects(readPreview(response,()=>{throw failure;}),error=>error===failure);
  assert.equal(response.body.locked,false);
});
test('stream byte limit accepts its exact boundary and rejects one additional byte',async()=>{
  const limit=196608,suffix=wire([{result}]);
  const exact=wire([{stage:'HEROES',padding:''}])+suffix;
  const text=wire([{stage:'HEROES',padding:'x'.repeat(limit-encoder.encode(exact).length)}])+suffix;
  assert.equal(encoder.encode(text).length,limit);
  assert.deepEqual(await readPreview(stream(text),()=>{}),result);
  await rejectStream(text+' ',/PREVIEW_TOO_LARGE/);
});
for(const headers of [undefined,{get:()=>null},{get:()=> 'application/json'},{get:()=> 'application/json; charset=utf-8'}]){
  test('legacy JSON response returns untouched data without progress '+String(headers?.get?.()),async()=>{
    let calls=0;const response={ok:true,headers,json:async()=>{calls++;return result;}};
    assert.equal(await readPreview(response,()=>assert.fail('legacy JSON has no progress events')),result);
    assert.equal(calls,1);
  });
}
test('failed HTTP responses reject before consuming either JSON or stream bodies',async()=>{
  let reads=0,jsons=0;
  const response={ok:false,headers:{get:()=> 'application/x-ndjson'},body:{getReader(){reads++;}},json(){jsons++;}};
  await assert.rejects(readPreview(response,()=>{}),/ROLE_PREVIEW_FAILED/);
  assert.equal(reads,0);assert.equal(jsons,0);
});
test('legacy JSON parse failures remain failures',async()=>{
  const failure=SyntaxError('INVALID_JSON');
  await assert.rejects(readPreview({ok:true,json:async()=>{throw failure;}},()=>{}),error=>error===failure);
});

class Element {
  constructor(tag){this.tagName=tag;this.children=[];this.attributes={};}
  append(node){this.children.push(node);}
  set textContent(value){this.text=String(value);this.children=[];}
  get textContent(){return (this.text??'')+this.children.map(node=>node.textContent).join(' ');}
  setAttribute(key,value){this.attributes[key]=value;}
  focus(options){this.focusOptions=options;}
}
const walk=node=>[node,...node.children.flatMap(walk)];
const add=(parent,tag,text='',className='')=>{const node=new Element(tag);node.className=className;node.textContent=text;parent.append(node);return node;};
for(const locale of ['RU','EN'])test(locale+' research loading makes old controls inert and updates accessible public progress',()=>{
  const sheet=new Element('section'),old=add(sheet,'button','Old control');let backs=0,cancels=0;
  const update=creatingWorld(sheet,add,locale,{back:()=>backs++,cancel:()=>cancels++});
  const panel=sheet.children[1];assert.equal(old.inert,true);assert.notEqual(panel.inert,true);
  assert.equal(panel.attributes['data-mode'],'research');assert.equal(panel.attributes.tabindex,'-1');
  assert.deepEqual(panel.focusOptions,{preventScroll:true});assert.equal(sheet.scrollTop,0);
  const status=walk(panel).find(node=>node.className==='world-stage');
  assert.equal(status.attributes.role,'status');assert.equal(status.attributes['aria-live'],'polite');
  assert.match(panel.attributes['aria-label'],locale==='RU'?/Создаётся мир/:/Creating your world/);
  update({stage:'HEROES',count:3,titles:['First article','Second article','Third article']});
  const rows=walk(panel).filter(node=>node.tagName==='li');
  assert.deepEqual(rows.map(row=>row.attributes['data-state']),['done','done','now','later']);
  const count=walk(panel).find(node=>node.className==='world-count');
  assert.match(count.textContent,/3/);assert.match(count.textContent,/First article, Second article/);assert.doesNotMatch(count.textContent,/Third article/);
  const actions=walk(panel).filter(node=>node.tagName==='button');assert.equal(actions.length,2);
  actions[0].onclick();actions[1].onclick();assert.equal(backs,1);assert.equal(cancels,1);
});
for(const locale of ['RU','EN'])test(locale+' draft loading exposes draft status without research steps or cancellation actions',()=>{
  const sheet=new Element('section');creatingWorld(sheet,add,locale);
  const panel=sheet.children[0];assert.equal(panel.attributes['data-mode'],'draft');
  assert.match(panel.textContent,locale==='RU'?/Первое решение останется за вами/:/The first choice is yours/);
  assert.equal(walk(panel).some(node=>node.tagName==='ol'||node.tagName==='button'),false);
});
