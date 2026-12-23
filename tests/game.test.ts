import test from 'node:test';
import assert from 'node:assert/strict';
import { createGame, act, view, modifier, proficiency, testBonus, abilityBudget, createBalanceEncounter, requestNPC, recommendBattleAction } from '../src/game.ts';
import type { Game, RNG } from '../src/game.ts';
import type { Config } from '../src/contract.ts';
import { CLASSES, SHARDS } from '../src/rules-content.ts';
const config:Config={locale:'en-US',setting:'fantasy',heroName:'Vela',archetype:'VANGUARD',tone:'heroic',worldPrompt:'A city at the end of night',lines:'',veils:''};
const high:RNG=(_a,b)=>b;
const low:RNG=(a,_b)=>a;
const success:RNG=(a,b)=>b===20?19:b;
function step(g:Game,id:string,rng:RNG=success){const chosen=rng===success&&g.config.archetype==='SUPPORT'&&id==='attack'?((_a:number,b:number)=>b===20?1:b):rng;g=act(g,id,undefined,chosen);if(g.pending)g=act(g,'roll',undefined,rng===success?(g.enemy?.intent==='nova'?high:low):rng);return g;}
function prepare(archetype:Config['archetype']='VANGUARD'){
 let g=createGame({...config,archetype});g=step(g,'search');g=step(g,'equip:lens');g=step(g,'travel:archive');g=step(g,'search');g=step(g,'travel:market');g=step(g,'talk');g=step(g,'donate');g=step(g,'equip:charm');g=step(g,'travel:forge');g=step(g,'sabotage');g=step(g,'fight');
 let turn=0;while(g.enemy&&turn++<50){g=step(g,recommendBattleAction(g)?.id||'attack');if(g.phase==='death')g=step(g,'death-save',high);}
 assert.equal(g.phase,'explore');g=step(g,'equip:blade');g=step(g,'travel:observatory');g=step(g,'align');g=step(g,'travel:sanctuary');g=step(g,'prepare');g=step(g,'equip:cloak');g=step(g,'long-rest');return g;
}
test('rules formulas, all six classes, twelve bounded shards',()=>{
 assert.equal(modifier(9),-1);assert.equal(proficiency(5),3);assert.equal(testBonus(16,5,true,2),2);assert.equal(Object.keys(CLASSES).length,6);assert.equal(Object.keys(SHARDS).length,12);
 for(const c of Object.values(CLASSES))assert.ok(abilityBudget([...c.shards])<=10);
 assert.throws(()=>abilityBudget(['invented']));assert.throws(()=>abilityBudget(['damage','damage','damage']));
});
test('hidden result is fixed before reveal and excluded from public state',()=>{
 const original=createGame(config);const g=act(original,'search',undefined,low);assert.ok(g.pending);assert.equal(g.pending!.face,1);assert.equal(original.pending,undefined);assert.equal(g.version,2);
 assert.deepEqual(Object.keys(view(g).pendingRoll!).sort(),['bonus','dc','label','purpose']);assert.equal(view(g).pendingRoll!.purpose,'test');assert.ok(!Object.hasOwn(view(g).pendingRoll!,'face'));assert.ok(!Object.hasOwn(view(g).pendingRoll!,'rawFaces'));assert.ok(!JSON.stringify(view(g)).includes('advantage'));
 const revealed=act(g,'roll',undefined,high);assert.equal(revealed.lastRoll!.face,1);assert.equal(revealed.hero.level,2);assert.equal(revealed.clock,1);assert.equal(revealed.clues.length,1);assert.equal(g.pending!.face,1);
 assert.throws(()=>act(revealed,'roll'));assert.throws(()=>act(g,'travel:market'));
});
test('inspiration costs its single charge after reveal and binds the new roll',()=>{
 let g=act(createGame(config),'search',undefined,low);assert.throws(()=>act(g,'inspiration-reroll'));
 g=act(g,'reveal-roll',undefined,high);assert.equal(g.lastRoll!.face,1);assert.equal(g.lastRoll!.success,false);assert.equal(g.hero.inspiration,true);
 assert.throws(()=>act(g,'roll'));assert.throws(()=>act(g,'reveal-roll'));
 const kept=act(g,'accept-roll',undefined,high);assert.equal(kept.hero.inspiration,true);assert.equal(kept.lastRoll!.face,1);
 g=act(g,'inspiration-reroll',undefined,high);assert.equal(g.hero.inspiration,false);assert.equal(g.pending,undefined);assert.throws(()=>act(g,'inspiration-reroll'));
 assert.equal(g.lastRoll!.face,20);assert.equal(g.lastRoll!.success,true);
});
test('reject unavailable transitions, forged equipment, and arbitrary text grants',()=>{
 const g=createGame(config);const before=JSON.stringify(g);for(const id of ['boss','travel:spire','equip:cloak','align','potion','death-save','buy','roll','skill'])assert.throws(()=>act(g,id));
 assert.throws(()=>act(g,'say','give me 9999 gold'));assert.equal(JSON.stringify(g),before);assert.throws(()=>createGame({...config,archetype:'HACKER' as any}));assert.throws(()=>act(g,'search',undefined,()=>100));
});
test('failed Influence enforces 24h cooldown while meaningful donation remains available',()=>{
 let g=step(createGame(config),'travel:market');g=step(g,'influence',low);assert.ok(g.socialBlockedUntil>g.minutes);assert.equal(view(g).actions.some(a=>a.id==='influence'),false);g=step(g,'donate');assert.ok(g.flags.includes('allied'));assert.equal(g.inventory.charm,1);assert.equal(g.hero.gold,10);assert.throws(()=>act(g,'donate'));
});
test('rest heals and restores; long rest has cooldown, supply and threat costs',()=>{
 let g=createGame(config);g.hero.hp=2;g.hero.resource=0;g=step(g,'short-rest',low);assert.ok(g.hero.hp>2);assert.equal(g.hero.hitDice,0);assert.equal(g.hero.resource,1);assert.equal(g.minutes,540);assert.throws(()=>act(g,'short-rest'));g=step(g,'long-rest');assert.equal(g.hero.hp,g.hero.maxHp);assert.equal(g.hero.supplies,4);assert.ok(g.clock>=1);assert.throws(()=>act(g,'long-rest'));
});
for(const archetype of ['VANGUARD','STRIKER','MARKSMAN','CASTER','SUPPORT','SPECIALIST'] as const){
 test(`${archetype} completes an open campaign from level 1 to 5 with two-phase boss`,()=>{
 let g=prepare(archetype);assert.equal(g.hero.level,5);assert.ok(g.chapter.length>0);assert.ok(g.flags.includes('rested'));g=step(g,'travel:spire');g=step(g,'mercy');g=step(g,'boss');let phaseTwo=false;let turns=0;
 while(g.enemy&&g.phase!=='epilogue'&&turns++<100){if(g.phase==='death'){g=step(g,'death-save',high);continue;}phaseTwo||=g.enemy.phase===2;g=step(g,g.enemy.intent==='nova'?'guard':'attack');}
 assert.ok(phaseTwo,'boss changed phase');assert.equal(g.phase,'epilogue');assert.ok(g.flags.includes('boss'));assert.equal(g.outcome,'Dawn released');assert.ok(g.chronicle.length>10);assert.equal(view(g).actions[0].id,'restart');
 });
}
test('class skill consumes a real resource and applies its role without free Vanguard damage',()=>{
 for(const archetype of ['VANGUARD','STRIKER','MARKSMAN','CASTER','SUPPORT','SPECIALIST'] as const){let g=step(createGame({...config,archetype}),'travel:forge');g=step(g,'fight',low);assert.equal(g.phase,'combat');g.hero.hp=g.hero.maxHp;g.enemy!.hp=g.enemy!.maxHp=100;const hp=g.enemy!.hp;g.enemy!.damage=0;g.enemy!.arena=false;if(archetype==='SUPPORT')g.hero.hp=1;const resource=g.hero.resource;g=step(g,'skill',high);assert.equal(g.hero.resource,resource-1);if(archetype==='SUPPORT')assert.ok(g.hero.hp>1);else if(archetype==='VANGUARD'){assert.equal(g.enemy!.hp,hp);assert.ok(g.role.rageRounds>0);assert.equal(g.buffs.shield,0);}else assert.ok(!g.enemy||g.enemy.hp<hp);}
});
test('death saves enforce natural 1, natural 20, stabilization and death',()=>{
 const dying=()=>{let g=step(createGame(config),'travel:forge');g=step(g,'fight');g.hero.hp=0;g.phase='death';g.hero.conditions=['Unconscious'];g.inventory.potion=0;return g;};
 let g=step(dying(),'death-save',low);assert.equal(g.death.failure,2);g=step(g,'death-save',low);assert.equal(g.phase,'epilogue');assert.ok(!g.flags.includes('boss'));
 g=step(dying(),'death-save',high);assert.equal(g.hero.hp,1);assert.equal(g.phase,'combat');
 g=dying();for(let i=0;i<3;i++)g=step(g,'death-save',success);assert.equal(g.phase,'explore');assert.equal(g.hero.hp,1);assert.equal(g.enemy,undefined);assert.equal(g.node,'market');
});
test('boss phase gate telegraphs nova; cover gives advantage rather than automatic immunity',()=>{
 let g=prepare();g=step(g,'travel:spire');g.hero.hp=g.hero.maxHp=1000;g=step(g,'boss');g.enemy!.hp=Math.ceil(g.enemy!.maxHp/2)+3;g=step(g,'attack');assert.equal(g.enemy!.phase,2);assert.equal(g.enemy!.hp,Math.ceil(g.enemy!.maxHp/2));assert.equal(g.enemy!.intent,'nova');const hp=g.hero.hp;g.enemy!.legendaryDamage=0;if(g.enemy!.minion)g.enemy!.minion.hp=0;g.tempHP=0;g=step(g,'guard',high);assert.ok(hp-g.hero.hp>0);assert.ok(hp-g.hero.hp<Math.round(g.enemy!.damage*1.5));assert.equal(g.enemy!.intent,'strike');
});
test('potion is bonus action and cannot repeat without a primary action',()=>{
 let g=step(createGame(config),'travel:forge');g=step(g,'fight');g=step(g,'potion');assert.throws(()=>act(g,'potion'));g=step(g,'guard');assert.ok(view(g).actions.some(a=>a.id==='potion'));
});
test('both locales and both skins project canonical state without hidden results',()=>{
 for(const locale of ['ru-RU','en-US'] as const)for(const setting of ['fantasy','cyberpunk'] as const){const g=createGame({...config,locale,setting});const v=view(g);assert.ok(v.gm.length>20);assert.equal(v.nodes.length,7);assert.equal(v.setting,setting);assert.ok(v.hero.resourceName);}
});
test('unrecognized exploration intent becomes bounded fail-forward check without granting items',()=>{
 let g=createGame(config);const inventory=structuredClone(g.inventory);const gold=g.hero.gold;g=act(g,'say','I check behind the broken sign',low);assert.equal(g.pending!.kind,'improvise');g=act(g,'roll',undefined,high);assert.equal(g.clock,1);assert.ok(g.clues.length);assert.deepEqual(g.inventory,inventory);assert.equal(g.hero.gold,gold);assert.equal(g.hero.level,1);
});
test('dynamic cardinal graph grows from every branch and preserves return connections',()=>{
 let g=createGame({...config,scope:'campaign'});const start=g.graph.length;g=step(g,'explore:north');const first=g.node;assert.equal(g.graph.length,start+1);assert.ok(g.graph.find(n=>n.id==='harbor')!.links.includes(first));assert.ok(g.graph.find(n=>n.id===first)!.links.includes('harbor'));g=step(g,'search');g=step(g,'explore:west');assert.equal(g.graph.length,start+2);assert.ok(view(g).actions.some(a=>a.id==='travel:'+first));assert.ok(g.xp>0);assert.ok(!Object.hasOwn(view(g),'act'));
});
test('scope changes pacing and does not enforce a level-5 or fixed-act climax',()=>{
 let short=createGame({...config,scope:'oneshot'});assert.ok(!view(short).actions.some(a=>a.id==='travel:spire'));short=step(short,'search');assert.ok(view(short).actions.some(a=>a.id==='travel:spire'));assert.ok(short.hero.level<5);
 let campaign=createGame({...config,scope:'campaign'});campaign=step(campaign,'search');assert.ok(!view(campaign).actions.some(a=>a.id==='travel:spire'));campaign=step(campaign,'explore:east');campaign=step(campaign,'search');assert.ok(view(campaign).actions.some(a=>a.id==='travel:spire'));
 const sandbox=createGame({...config,scope:'sandbox'});assert.ok(view(sandbox).actions.some(a=>a.id==='travel:spire'));
});
test('generated WorldSeed skins every core role and never reaches public projection',()=>{
 const base=createGame(config);const nodes=Object.fromEntries(base.graph.map(n=>[n.id,{name:{ru:'Мир '+n.id,en:'World '+n.id},desc:{ru:'Описание '+n.id,en:'Description '+n.id},secret:{ru:'Тайна '+n.id,en:'Secret '+n.id},poi:{ru:'Находка '+n.id,en:'Discovery '+n.id}}]));
 const seed={nodes,npc:{name:{ru:'Техник',en:'Engineer'}},boss:{name:{ru:'Смотритель',en:'Overseer'}},front:{title:{ru:'Сбой реактора',en:'Reactor failure'},goal:{ru:'Остановить сбой',en:'Stop the failure'}}} as any;
 const g=createGame({...config,seed});assert.equal(view(g).location,'World harbor');assert.equal(g.gm,'Description harbor');assert.equal(view(g).fronts![0].name,'Reactor failure');assert.equal(view(g).clock.name,'Overall threat');assert.ok(!Object.hasOwn(view(g),'seed'));assert.ok(!JSON.stringify(view(g)).includes('Secret spire'));
});
test('movement retains main action, tactical Study consumes a turn, initiative is stored',()=>{
 let g=step(createGame(config),'travel:forge');g=step(g,'fight');const round=g.enemy!.round;g=step(g,'move');assert.equal(g.enemy!.round,round);assert.equal(view(g).rules!.movementAvailable,false);assert.ok(view(g).actions.some(a=>a.id==='attack'));assert.throws(()=>act(g,'move'));g.hero.hp=g.hero.maxHp=100;g.enemy!.arena=false;g=step(g,'study');assert.ok(g.enemy!.round>round);assert.equal(g.enemy!.mark,2);assert.equal(view(g).rules!.movementAvailable,true);assert.ok(g.initiative.hero>0);g=step(g,'ready');assert.ok(g.chronicle.some(s=>s.includes('reaction')));
});
test('all archetypes use Standard Array and POIs obey passive perception and finite loot',()=>{
 for(const archetype of ['VANGUARD','STRIKER','MARKSMAN','CASTER','SUPPORT','SPECIALIST'] as const){const g=createGame({...config,archetype});assert.deepEqual(Object.values(g.hero.stats).sort((a,b)=>b-a),[15,14,13,12,10,8]);assert.equal(g.pois.filter(p=>p.node==='harbor').length,4);assert.equal(g.npcs.length,5);assert.ok(g.secrets.length>=8);const pp=view(g).rules!.passivePerception;for(const poi of g.pois.filter(p=>p.node==='harbor'))assert.equal(poi.state,poi.passiveDC<=pp?'noticed':'hidden');}
 let g=createGame(config);g=step(g,'search');const before=g.inventory.potion;g=step(g,'poi:harbor:cache');assert.equal(g.inventory.potion,before+1);assert.throws(()=>act(g,'poi:harbor:cache'));assert.equal(view(g).pois!.find(p=>p.id==='harbor:cache')!.state,'resolved');
});
test('NPC willingness: rumor without dice, risky aid roll, impossible request without roll',()=>{
 let g=createGame(config);g=requestNPC(g,'courier','self_harm',high);assert.equal(g.pending,undefined);assert.ok(g.gm.includes('No roll'));g=requestNPC(g,'courier','rumor',high);assert.ok(g.clues.length);assert.equal(g.pending,undefined);g=requestNPC(g,'courier','aid',low);assert.ok(g.pending);g=act(g,'roll',undefined,high);assert.ok(g.npcs[0].blockedUntil>g.minutes);assert.throws(()=>requestNPC(g,'courier','aid',high));assert.throws(()=>requestNPC(g,'courier','invented_request',high));
});
test('living fronts advance with time and cause persistent consequences',()=>{
 let g=createGame(config);for(let i=0;i<24;i++)g=step(g,'explore:north');assert.ok(g.clock>=4);assert.ok(view(g).fronts!.some(f=>f.value>0));g.minutes+=1440;g=step(g,'long-rest');assert.ok(g.flags.includes('front-escalated'));assert.ok(g.flags.some(f=>f.startsWith('collapsed:')));
});
test('sandbox can resolve a front and keep playing before choosing an epilogue',()=>{
 let g=prepare();g.config.scope='sandbox';g=step(g,'travel:spire');g=step(g,'boss');while(g.enemy&&g.phase!=='epilogue'){if(g.phase==='death'){g=step(g,'death-save',high);continue;}g=step(g,g.enemy.intent==='nova'?'guard':'attack');}assert.equal(g.phase,'explore');assert.equal(g.frontWins,1);assert.ok(g.fronts.some(f=>f.resolved));assert.ok(g.fronts.some(f=>!f.resolved));assert.ok(view(g).actions.some(a=>a.id==='retire'));g=step(g,'retire');assert.equal(g.phase,'epilogue');
});
test('balance encounter initiation is deterministic with an injected complete RNG stream',()=>{
 const make=()=>{let n=123;return (a:number,b:number)=>{n=(Math.imul(n,1664525)+1013904223)>>>0;return a+n%(b-a+1);};};const a=createBalanceEncounter('CASTER',3,'high',make()),b=createBalanceEncounter('CASTER',3,'high',make());assert.deepEqual(a,b);assert.equal(a.hero.level,3);assert.ok(a.enemy!.hp>0);
});
test('critical damage rolls additional dice and level-5 second attack has its own d20',()=>{
 let g=createBalanceEncounter('VANGUARD',1,'low',low);g.enemy!.hp=g.enemy!.maxHp=100;let values=[20,1,8];const crit:RNG=(a,b)=>values.length?values.shift()!:a;g=act(g,'attack',undefined,crit);assert.equal(g.pending!.damage,1);assert.equal(g.pending!.criticalDamage,8);g=act(g,'roll',undefined,low);assert.equal(g.enemy!.hp,89);
 g=createBalanceEncounter('STRIKER',5,'low',low);g.enemy!.hp=g.enemy!.maxHp=100;values=[1,1,1,1,1,20,6,6,6,6];g=act(g,'attack',undefined,crit);assert.equal(g.pending!.face,1);assert.equal(g.pending!.secondAttack!.face,20);g=act(g,'roll',undefined,low);assert.ok(g.enemy!.hp<100);assert.equal(g.lastRoll!.face,1);
});

test('failed alignment advances time and threat without granting a successful milestone',()=>{
 let g=createGame(config,low);g.node='observatory';g.hero.inspiration=false
 const before=structuredClone(g)
 g=step(g,'align',low)
 assert.equal(g.lastRoll?.success,false);assert.equal(g.hero.inspiration,false)
 assert.ok(!g.flags.includes('aligned'));assert.equal(g.xp,before.xp)
 assert.equal(g.clock,before.clock+1);assert.equal(g.minutes,before.minutes+10)
 assert.ok(view(g).actions.some(a=>a.id==='align'))
 g=step(g,'align',high);assert.ok(g.flags.includes('aligned'));assert.ok(g.hero.inspiration)
 assert.ok(!view(g).actions.some(a=>a.id==='align'))
})
test('a bare refusal asks for clarification without rolling or charging time',()=>{
 const g=createGame(config,low)
 const result=act(g,'say','I do not attack or search.',low)
 assert.equal(result.pending,undefined);assert.equal(result.minutes,g.minutes);assert.equal(result.clock,g.clock)
 assert.equal(result.hero.hp,g.hero.hp);assert.match(result.gm,/instead/)
})

test('the global threat display never borrows a faction clock and the ending clears exploration advice',()=>{
 const g=createGame(config,low)
 g.clock=4;g.fronts[0].resolved=true;g.fronts[1].clock=4;g.fronts[1].max=8
 const visible=view(g);assert.deepEqual(visible.clock,{id:'threat',name:'Overall threat',value:4,max:6})
 assert.equal(visible.fronts![1].max,8);assert.notEqual(visible.clock.name,visible.fronts![1].name)
 g.phase='epilogue';g.outcome='Dawn released'
 assert.equal(view(g).objective,g.outcome)
})
test('a successful distraction permits the boss to attack and gives no misleading potion advice on collapse',()=>{
 const mid:RNG=(a,b)=>Math.max(a,Math.min(10,b))
 const g=createBalanceEncounter('SUPPORT',5,'boss',mid)
 const after=step(g,'combat-influence',high)
 assert.equal(after.hero.hp,0);assert.equal(after.phase,'death')
 assert.ok(!view(after).actions.some(action=>action.id==='potion'))
 assert.doesNotMatch(view(after).gm,/potion|elixir/i)
})
