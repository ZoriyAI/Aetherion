import test from 'node:test';
import assert from 'node:assert/strict';
import {tableHero,tableOrder} from '../web/tabletop.js';
import {tableText} from '../web/shared-locale.js';

const esc=(value:unknown)=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]!));
const ui=(key:string,args?:Record<string,string|number>)=>tableText('ru-RU',key,args);
const control=(label:string,cmd:string)=>`<button data-cmd="${cmd}">${label}</button>`;
function hero({spent=false,reaction=false,solo=false}={}){
 const actor={id:'hero-1',hp:27,maxHp:27,ac:12,actionAvailable:!spent,bonusActionAvailable:!spent,reactionUsed:spent,initiative:15,movementLeft:30};
 const window=reaction?{options:[{id:'counterspell',label:'Контрзаклинание · реакция, ячейка ≥ 3'},{id:'shield',label:'Щит'},{id:'decline',label:'Пропустить'}]}:undefined;
 return tableHero({ui,item:{player_id:'hero-1',hp:27,max_hp:27,ac:12,class_id:'wizard',secret_count:0},number:1,chosen:true,current:true,status:ui('YourTurn'),reaction:window,spotlight:false,room:{player_count:solo?1:4,combat:{participants:[actor]}},heroName:'Лира <Звёздная>',path:'Хранитель формул · Ночной',color:'emerald',ptt:()=>'<button data-cmd="ptt">Говорить</button>',control,esc,busy:false});
}

test('resource indicators name the action, bonus action and reaction independently',()=>{
 for(const spent of [false,true]){
  const html=hero({spent});
  const expected=spent?['ActionUnavailable','BonusActionUnavailable','ReactionUsed']:['ActionUnused','BonusActionUnused','ReactionUnused'];
  const actual=[...html.matchAll(/<i role="img" title="([^"]+)" aria-label="([^"]+)"/g)];
  assert.deepEqual(actual.map(match=>match[1]),expected.map(key=>ui(key)));
  assert.deepEqual(actual.map(match=>match[2]),expected.map(key=>ui(key)));
 }
});

test('reaction card navigates to the complete chooser without spending the first option',()=>{
 const html=hero({reaction:true});
 assert.match(html,/<a class="shared-button sector-reaction" href="#encounter-overlay" aria-controls="encounter-overlay"/);
 assert.ok(html.includes(ui('ReactionWindow')));
 assert.doesNotMatch(html,/data-cmd="react"|counterspell|Контрзаклинание/);
 assert.doesNotMatch(hero(),/sector-reaction/);
});

test('complete authored identities survive in hero and initiative without shortening',()=>{
 const html=hero();
 assert.match(html,/Лира &lt;Звёздная&gt;/);
 assert.match(html,/Хранитель формул · Ночной/);
 const order=tableOrder({initiative:[{actorId:'hero-1',name:'Server name',total:15,active:true},{actorId:'enemy',name:'Старший охранник затопленного шлюза',total:12}],round:2},[{player_id:'hero-1',seat_index:1,hero_name:'Лира <Звёздная>'}],['emerald'],esc,ui);
 assert.match(order,/Лира &lt;Звёздная&gt;/);
 assert.match(order,/Старший охранник затопленного шлюза/);
 assert.ok(order.includes(ui('RoundNumber',{Round:2})));
 assert.match(order,/aria-current="step"/);
});

test('solo ledger describes an unspent reaction without promising an available trigger',()=>{
 assert.ok(hero({solo:true}).includes(ui('ReactionUnused')));
 assert.ok(hero({solo:true,spent:true}).includes(ui('ReactionUsed')));
});
