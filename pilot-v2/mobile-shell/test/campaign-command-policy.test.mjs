import test from 'node:test';
import assert from 'node:assert/strict';
import {CampaignClient,commandFor} from '../src/browser/campaign-client.mjs';

const operation='a'.repeat(32),gameId='b'.repeat(32),key='p2campaignOperation';
const base=()=>({phase:'PLAY',revision:5,seat:'p1',company:{starter:'p1',premise:'World',heroes:[
  {seat:'p1',character:'One'},{seat:'p2',character:'Two'}]},
  world:{place:'Place',person:'Keeper',need:'Need',opening:'Opening',central:'Central',side:'Side'},recent:[],decisions:{}});
const resting=()=>({...base(),rest:{kind:'LONG',phase:'RESTING',rested:0,asleep:0,light:0,required:480,
  interruptions:0,canFinish:false,cause:null,canSpend:false,healed:0,face:null}});
const equipped=()=>({...base(),pack:{items:[{instanceId:'issued',id:'weapon:dagger',ability:'STR',finesse:true,held:true}],
  recipients:[{seat:'p2',name:'Two'}],offer:null}});
const grouped=()=>({...base(),activity:{kind:'DUEL',person:'Keeper',group:{primary:'resident:opening',
  options:[{id:'resident:second',name:'Scout'}],invitees:['p2']}},
  people:[{person:'Keeper',need:'Need',down:false,wounded:false},{person:'Scout',need:'Need',down:false,wounded:false}]});
const casting=()=>({...base(),spellOptions:['spell:fire-bolt'],selectedSpells:[]});
const rallying=()=>({...base(),rally:{starter:'p2',opponents:['Keeper']}});
const cases=[
  ['long-rest step',resting,'REST_STEP',{activity:'SLEEP'},v=>{v.rest.phase='INTERRUPTED';v.rest.cause='DAMAGE';}],
  ['long-rest finish',()=>({...resting(),rest:{...resting().rest,rested:480,asleep:480,canFinish:true}}),
    'REST_FINISH',{},v=>{v.rest.canFinish=false;v.rest.rested=0;v.rest.asleep=0;}],
  ['long-rest resume',()=>({...resting(),rest:{...resting().rest,phase:'INTERRUPTED',cause:'DAMAGE'}}),
    'REST_RESUME',{},v=>{v.rest.phase='RESTING';v.rest.cause=null;}],
  ['gear instance',equipped,'GEAR',{action:'STOW',instanceId:'issued'},v=>{v.pack.items[0].held=false;}],
  ['group choice',grouped,'CONFIRM',{speed:30,opponents:['resident:opening','resident:second']},v=>{v.activity.group.options=[];}],
  ['spell choice',casting,'SHEET',{spells:['spell:fire-bolt']},v=>{v.spellOptions=[];}],
  ['rally choice',rallying,'CONFIRM',{join:true,speed:30},v=>{delete v.rally;}],
];

for(const [name,make,verb,input,change] of cases.filter(row=>row[0]!=='rally choice')) {
  test(name+' has one rejection outcome at factory, active dispatch and recovery',async()=>{
    const view=make(),pending=commandFor(view,verb,input,null,operation,gameId);change(view);
    assert.throws(()=>commandFor(view,verb,input,null,operation,gameId),/INVALID_COMMAND/);
    let writes=0,sends=0;
    const client=new CampaignClient({storage:{getItem:()=>null,setItem:()=>{writes++;}},fetcher:async()=>{sends++;throw Error('must not send');}});
    client.loaded=true;client.view=view;client.gameId=gameId;
    assert.equal(await client.command(verb,input),false);
    assert.equal(client.pending,null);assert.equal(writes,0);assert.equal(sends,0);
    client.pending=pending;assert.equal(client.isPendingStale(view),true);
  });
}

test('rally blocks stale unrelated commands while factory remains usable by recovery fixtures',async()=>{
  const view=rallying(),pending=commandFor(view,'CANCEL',{},null,operation,gameId);
  const client=new CampaignClient();client.loaded=true;client.view=view;client.gameId=gameId;
  assert.equal(await client.command('CANCEL'),false);
  client.pending=pending;assert.equal(client.isPendingStale(view),true);
});

test('a rally choice becomes stale when its projected invitation disappears',async()=>{
  const view=rallying(),input={join:true,speed:30};
  const pending=commandFor(view,'CONFIRM',input,null,operation,gameId);delete view.rally;
  let sends=0,writes=0;
  const client=new CampaignClient({storage:{getItem:()=>null,setItem:()=>{writes++;}},fetcher:async()=>{sends++;throw Error('must not send');}});
  client.loaded=true;client.view=view;client.gameId=gameId;
  assert.equal(await client.command('CONFIRM',input),false);
  assert.equal(sends,0);assert.equal(writes,0);assert.equal(client.pending,null);
  client.pending=pending;assert.equal(client.isPendingStale(view),true);
});

for(const [name,make,verb,input,change] of cases) {
  test('resume discards changed '+name+' before explicit retry without replay',async()=>{
    const view=make(),pending=commandFor(view,verb,input,null,operation,gameId);change(view);
    const values=new Map([[key,JSON.stringify(pending)]]),sent=[];
    const client=new CampaignClient({storage:{getItem:k=>values.get(k),setItem:(k,v)=>values.set(k,v)},fetcher:async(_,request)=>{
      sent.push(JSON.parse(request.body));return {ok:true,status:200,json:async()=>({status:200,view,gameId})};
    }});
    assert.equal(await client.resume(),true);
    assert.equal(client.pending,null);assert.equal(values.get(key),'null');
    assert.equal(await client.retry(),true);assert.deepEqual(sent,[{},{}]);
  });
}

for(const [name,make,verb,input] of cases) {
  test(name+' remains eligible for dispatch and exact retry on the same projection',async()=>{
    const view=make(),pending=commandFor(view,verb,input,null,operation,gameId),sent=[];
    const values=new Map([[key,JSON.stringify(pending)]]);
    const client=new CampaignClient({storage:{getItem:k=>values.get(k),setItem:(k,v)=>values.set(k,v)},fetcher:async(_,request)=>{
      sent.push(JSON.parse(request.body));return {ok:true,status:200,json:async()=>({status:200,view,gameId})};
    }});
    assert.equal(await client.resume(),true);assert.deepEqual(client.pending,pending);
    assert.equal(client.isPendingStale(view),false);
    assert.equal(await client.retry(),true);assert.deepEqual(sent,[{},pending]);assert.equal(client.pending,null);
    assert.equal(await client.command(verb,input),true);assert.equal(client.pending,null);
    assert.equal(sent[2].verb,verb);assert.deepEqual(sent[2].input,input);
  });
}

test('HANDOFF factory and pending recovery preserve their distinct legacy boundary',async()=>{
  const view={phase:'HANDOFF',revision:5,seat:'p1'};
  const pending=commandFor(view,'REVEAL',{words:'private'},null,operation,gameId);
  const client=new CampaignClient();client.loaded=true;client.view=view;client.gameId=gameId;
  assert.equal(await client.command('REVEAL',pending.input),false);
  client.pending=pending;assert.equal(client.isPendingStale(view),true);
});
