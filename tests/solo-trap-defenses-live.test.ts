import test from 'node:test';
import assert from 'node:assert/strict';
import {createGame,act,view} from '../src/game.ts';
import {startSession} from '../src/session.ts';
import {buildCharacter} from '../src/classes.ts';
import {bladeTrap,setSoloTrapPolicy,type SoloTrapPolicy} from '../src/solo-traps.ts';
const low=(lo:number)=>lo,high=(_lo:number,hi:number)=>hi,noRoll=()=>{throw Error('Unexpected defense/damage roll');};
function fixture(){const g=startSession(createGame({heroName:'Trap QA',archetype:'SPECIALIST',classId:'rogue',speciesId:'human',backgroundId:'criminal',setting:'fantasy',tone:'heroic',worldPrompt:'City',lines:'',veils:'',locale:'en-US',strictDnd2024:true},low));g.pilot!.sheet=buildCharacter({classId:'rogue',level:7});g.hero.level=7;g.hero.hp=g.hero.maxHp=100;g.tempHP=0;const poi=g.pois.find(p=>p.id==='harbor:cache')!;poi.state='noticed';poi.bladeTrap={...bladeTrap(poi,7)!,detected:true};g.inventory['thieves-tools']=1;return g;}
const policy=(defense:SoloTrapPolicy['defense'],triggerOnDisarmFailure=false):SoloTrapPolicy=>({source:'explicit retained adventure trap defense',triggerOnDisarmFailure,defense});
test('only explicitly authored failed-disarm trigger queues separate defense; no immediate loot/damage or reused tool check',()=>{
 let g=fixture();g.hero.stats.dex=1;setSoloTrapPolicy(g,'harbor:cache',policy({kind:'save',ability:'dex',dc:15,successDamage:'none'},true));const potions=g.inventory.potion;g=act(act(g,'trap-disarm:harbor:cache',undefined,low),'roll',undefined,high);assert.equal(g.pending!.kind,'trap-save:harbor:cache');assert.equal(g.pending!.face,20);assert.equal(g.hero.hp,100);assert.equal(g.inventory.potion,potions);assert.equal(g.pois.find(p=>p.id==='harbor:cache')!.bladeTrap!.armed,false);
 g=act(JSON.parse(JSON.stringify(g)),'roll',undefined,noRoll);assert.equal(g.hero.hp,100);assert.equal(g.pending,undefined);
});
for(const [ability,successDamage,face,conditions,expected] of [['dex','half',1,[],5],['dex','half',20,[],0],['dex','none',1,[],10],['con','half',1,[],10],['dex','half',1,['Incapacitated'],10]] as const)test(`live trap save ${ability}/${successDamage},d20=${face},${conditions}: Evasion only where eligible`,()=>{
 let g=fixture();g.hero.stats.dex=1;g.hero.stats.con=1;g.hero.conditions=[...conditions];setSoloTrapPolicy(g,'harbor:cache',policy({kind:'save',ability,dc:15,successDamage}));g=act(g,'poi:harbor:cache',undefined,()=>face);const before=g.hero.hp;g=act(g,'roll',undefined,high);assert.equal(g.hero.hp,before-expected);assert.equal(g.lastRoll!.test,'save');
});
for(const [face,bonus,expected,count] of [[1,100,0,0],[20,-100,20,2],[10,100,10,1]] as const)test(`live trap attack native${face} retains d20 semantics and critical dice`,()=>{
 let g=fixture();g.inventory['thieves-tools']=0;setSoloTrapPolicy(g,'harbor:cache',policy({kind:'attack',bonus}));g=act(g,'poi:harbor:cache',undefined,()=>face);assert.equal(view(g).pendingRoll!.test,'attack');let draws=0;g=act(g,'roll',undefined,(_lo,hi)=>{assert.equal(hi,10);draws++;return hi;});assert.equal(draws,count);assert.equal(g.hero.hp,100-expected);assert.equal(g.lastRoll!.test,'attack');
});
