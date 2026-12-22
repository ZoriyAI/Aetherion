import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createVoice} from '../web/voice.js'

test('local audio rejects foreign endpoint and never invokes vendor recognition',async()=>{
  class Button extends EventTarget {dataset:any={};style:any={};title='';setAttribute(_key:string,_value:string){}}
  const doc=new EventTarget() as any;doc.hidden=false
  let vendorCalls=0
  const win=new EventTarget() as any
  win.location={origin:'http://127.0.0.1:1234'};win.isSecureContext=true
  win.SpeechRecognition=class{constructor(){vendorCalls++}}
  win.speechSynthesis={speak(){vendorCalls++}}
  const oldWindow=globalThis.window,oldDoc=globalThis.document,oldFetch=globalThis.fetch
  Object.assign(globalThis,{window:win,document:doc,fetch:async()=>new Response(JSON.stringify({local:false,stt:false,tts:false}),{headers:{'Content-Type':'application/json'}})})
  try {
    const states:any[]=[],errors:string[]=[],texts:string[]=[]
    const voice=createVoice({onState:s=>{states.push(s)},onError:e=>{errors.push(e)},onText:t=>{texts.push(t)}})
    assert.equal(await voice.setLocal('/audio'),false)
    await assert.rejects(()=>voice.setLocal('https://example.com/audio'),/local audio proxy/)
    const button=new Button(),cleanup=voice.bind(button)
    button.dispatchEvent(new Event('pointerdown',{cancelable:true}))
    assert.equal(vendorCalls,0);assert.equal(button.dataset.voice,'unsupported');assert.equal(texts.length,0);assert.ok(errors.length)
    voice.setLocale('en-US');assert.equal(states.at(-1).locale,'en-US');assert.equal(states.at(-1).recognitionService,'local-only')
    cleanup();const count=states.length;button.dispatchEvent(new Event('pointerdown'));assert.equal(states.length,count)
  } finally {Object.assign(globalThis,{window:oldWindow,document:oldDoc,fetch:oldFetch})}
})
