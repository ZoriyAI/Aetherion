import test from 'node:test';
import assert from 'node:assert/strict';
import {tableVoice} from '../src/browser/campaign-voice.mjs';
import {voiceWords} from '../src/browser/campaign-voice-words.mjs';
const spell='spell:hellish-rebuke';
const walk=node=>[node,...node.children.filter(x=>typeof x==='object').flatMap(walk)];
class Element {
  constructor(tag,document) {this.tagName=tag;this.ownerDocument=document;this.children=[];this.dataset={};}
  append(child) {this.children.push(child);if(typeof child==='object')child.parentElement=this;}
  prepend(child) {this.children.unshift(child);child.parentElement=this;}
  after(child) {const p=this.parentElement;p.children=p.children.filter(x=>x!==child);p.children.splice(p.children.indexOf(this)+1,0,child);child.parentElement=p;}
  set textContent(value) {this.text=String(value);this.children=[];}
  get textContent() {return (this.text??'')+this.children.map(x=>typeof x==='object'?x.textContent:x).join('');}
  setAttribute(key,value) {this[key]=value;}
  querySelector(selector) {return walk(this).find(x=>selector.startsWith('#')?x.id===selector.slice(1):x.tagName===selector)??null;}
  querySelectorAll() {return [];}
}
function fixture(locale,view) {
  const requests=[],sources=[],document={body:{dataset:{voice:'local'}},addEventListener(){}};
  document.createElement=tag=>new Element(tag,document);
  const sheet=document.createElement('section');document.getElementById=()=>sheet;
  const reset=()=>{
    sheet.children=[];sheet.append(document.createElement('h2'));
    const focus=document.createElement('section');focus.id=view.battle?.rebuke?'rebuke-offer':'rebuke-result';sheet.append(focus);
  };reset();
  class AudioContext {
    state='running';
    decodeAudioData=async()=>({numberOfChannels:1,sampleRate:48000,getChannelData:()=>new Float32Array(16)});
    createBufferSource() {const s={start(){},connect(){},disconnect(){},stop(){this.stopped=true;}};sources.push(s);return s;}
  }
  const host={AudioContext,addEventListener(){},setTimeout,clearTimeout,
    fetch:async(url,request)=>{requests.push({url,...request});return new Response('wave',{headers:{'X-Voice-Parts':'1'}});}};
  const client={view,loaded:true,gameId:'test-game'},state={locale},voice=tableVoice(document,host,client,state);
  const button=()=>walk(sheet).find(n=>n.dataset.voiceAction==='play');
  return {voice,sheet,client,requests,sources,button,reset};
}
function resultView(locale) {
  return {phase:'PLAY',seat:'p1',revision:8,actionTerm:spell,company:{worldTerms:{locale,names:{[spell]:locale==='RU'?'Гнев искры':'Ember wrath'},
    appearances:{[spell]:locale==='RU'?'Горячая искра летит обратно к обидчику.':'A hot ember flies back toward the attacker.'}}},
    battle:{rebukeResult:{target:'npc',dc:13,success:true,automaticFailure:false,damage:5}}};
}
for(const locale of ['RU','EN']) {
  test(locale+' a first-hit result without world wording can be read, then stops on handoff',async()=>{
    const f=fixture(locale,{phase:'PLAY',seat:'p2',revision:23,world:{opening:'OLD_OPENING'},
      battle:{hit:true,damage:12,frenzyDice:2}});
    f.voice.mount();assert.ok(f.button());
    f.voice.announce('BATTLE');assert.equal(f.requests.length,0);
    await f.button().onclick();assert.equal(f.requests[0].headers['X-Table-View'],'test-game/23/p2');
    f.voice.cancel();
    const check=walk(f.sheet).find(n=>n.tagName==='input');check.checked=true;check.onchange();
    await new Promise(resolve=>setImmediate(resolve));f.voice.cancel();
    f.voice.announce('RESUME');assert.equal(f.requests.length,2);
    f.voice.announce('BATTLE');await new Promise(resolve=>setImmediate(resolve));
    assert.equal(f.requests.length,3);const source=f.sources.at(-1);assert.ok(source && !source.stopped);
    f.client.view={phase:'HANDOFF',seat:'p1',revision:24};f.reset();f.voice.mount();
    assert.equal(source.stopped,true);assert.equal(f.button(),undefined);
    f.voice.announce('BATTLE');assert.equal(f.requests.length,3);
  });
  test(locale+' a malformed first-hit result never reads a stale answer',()=>{
    const answer={kind:'SCENE',reply:'OLD_REPLY',development:''};
    const f=fixture(locale,{phase:'PLAY',seat:'p1',revision:8,answer,recent:[{gm:answer}],
      battle:{hit:true,damage:12,frenzyDice:0}});
    f.voice.mount();assert.equal(f.button(),undefined);
  });
  test(locale+' urgent reaction suppresses stale opening and cannot auto-play',()=>{
    const view=resultView(locale);delete view.battle.rebukeResult;
    view.battle.rebuke={attacker:'npc',damage:4,dc:13};
    view.world={opening:'OLD_OPENING'};view.answer={kind:'SCENE',reply:'OLD_REPLY',development:''};
    view.recent=[{gm:view.answer}];
    const f=fixture(locale,view);f.voice.mount();
    assert.equal(f.button(),undefined);assert.equal(f.sheet.textContent.includes(voiceWords[locale].voicePublic),false);
    f.voice.announce('REACT');assert.deepEqual(f.requests,[]);
  });
  test(locale+' declining a reaction cannot offer the opening while waiting for an NPC',()=>{
    const view={phase:'PLAY',seat:'p1',revision:10,battle:{reaction:false,ended:false,next:'npc'},answer:null,world:{opening:'OLD_OPENING'}};
    const f=fixture(locale,view);f.voice.mount();
    assert.equal(f.button(),undefined);f.voice.announce('REACT');assert.deepEqual(f.requests,[]);
  });
  test(locale+' result voice follows the visible result and needs an opt-in',async()=>{
    const f=fixture(locale,resultView(locale));f.voice.mount();
    assert.ok(f.button());assert.equal(f.sheet.children[1].id,'rebuke-result');
    assert.equal(f.sheet.children[2].className,'voice-controls');
    f.voice.announce('REACT');assert.deepEqual(f.requests,[]);
    await f.button().onclick();assert.equal(f.requests[0].url,'/api/voice/tts');
    assert.equal(f.requests[0].headers['X-Table-View'],'test-game/8/p1');f.voice.cancel();
  });
  test(locale+' result auto voice only follows explicit REACT, never RESUME or ordinary commands',async()=>{
    const f=fixture(locale,resultView(locale));f.voice.mount();
    const check=walk(f.sheet).find(n=>n.tagName==='input');check.checked=true;check.onchange();
    await new Promise(resolve=>setImmediate(resolve));assert.equal(f.requests.length,1);f.voice.cancel();
    for(const verb of ['RESUME','SPEAK','ROLL','BATTLE','NPC_STEP']) f.voice.announce(verb);
    assert.equal(f.requests.length,1);
    f.voice.announce('REACT');await new Promise(resolve=>setImmediate(resolve));assert.equal(f.requests.length,2);f.voice.cancel();
  });
  test(locale+' unsupported old result never offers the previous scene as speech',()=>{
    const view=resultView(locale);delete view.actionTerm;
    view.world={opening:'OLD_OPENING'};view.answer={kind:'SCENE',reply:'OLD_REPLY',development:''};view.recent=[{gm:view.answer}];
    const f=fixture(locale,view);f.voice.mount();
    assert.equal(f.button(),undefined);assert.equal(f.sheet.textContent.includes(voiceWords[locale].voicePublic),false);
    f.voice.announce('REACT');assert.deepEqual(f.requests,[]);
  });
}
