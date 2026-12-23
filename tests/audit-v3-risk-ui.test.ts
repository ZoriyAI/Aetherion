import test from 'node:test';
import assert from 'node:assert/strict';
import {fireballRisk} from '../web/play.js';
import {tableText} from '../web/shared-locale.js';

const aim=(targets:string[],fires=0)=>({targets,casterHit:targets.includes('self'),fires});

test('each exposure receives its exact warning and affirmative consent button',()=>{
 for(const [targets,name] of [[['self'],'Self'],[['ally'],'Ally'],[['self','ally'],'Both']] as const){
  const risk=fireballRisk(aim([...targets]));
  assert.deepEqual(risk,{danger:true,warningKey:`SoloPlayAim${name}Warning`,confirmKey:`SoloPlayAimConfirm${name}`});
  for(const locale of ['ru-RU','en-US']){
   const warning=tableText(locale,risk.warningKey),button=tableText(locale,risk.confirmKey);
   for(const term of locale==='ru-RU'?['возможен','Ловкости','сопротивление','иммунитет','Увёртливость','нулю']:['possible','Dexterity','resistance','immunity','Evasion','prevent'])assert.ok(warning.includes(term),`${locale}: ${term}`);
   assert.match(button,locale==='ru-RU'?/Применить с риском/:/Cast, accepting risk/);
   assert.doesNotMatch(warning+' '+button,/получите урон|получить урон|will also take damage|Cast and take damage/);
  }
 }
});

test('unattended objects have distinct ignition consent, no creature is invented',()=>{
 assert.deepEqual(fireballRisk(aim([],2)),{danger:false,warningKey:'SoloPlayAimObjectsWarning',confirmKey:'SoloPlayAimConfirmObjects'});
 for(const locale of ['ru-RU','en-US']){
  assert.equal(tableText(locale,'SoloPlayAimNoTargets'),locale==='ru-RU'?'нет целей':'no targets');
  assert.match(tableText(locale,'SoloPlayAimObjectsWarning'),locale==='ru-RU'?/только горючие предметы/:/Only flammable objects/);
  assert.equal(tableText(locale,'SoloPlayAimConfirmObjects'),locale==='ru-RU'?'Поджечь предметы':'Ignite objects');
 }
});

test('safe and unavailable previews never claim a friendly risk, while self evidence remains conservative',()=>{
 assert.deepEqual(fireballRisk(aim(['main'])),{danger:false,warningKey:'SoloPlayAimSafe',confirmKey:'SoloPlayAimConfirm'});
 assert.deepEqual(fireballRisk(undefined),{danger:false,warningKey:'SoloPlayAimPointUnavailable',confirmKey:'SoloPlayAimConfirm'});
 assert.equal(fireballRisk({...aim(['main']),casterHit:true}).warningKey,'SoloPlayAimSelfWarning');
 assert.equal(fireballRisk({...aim(['self']),casterHit:false}).warningKey,'SoloPlayAimSelfWarning');
});
