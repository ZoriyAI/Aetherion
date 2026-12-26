// Dedicated campaign, scripted model. Exercise the same view validation that runs on the phone.
import assert from 'node:assert/strict';
import {fighterSheet} from './campaign-fixtures.mjs';

export async function purchaseProbe({cookie, send, command, line, restart}) {
  let view = await send(cookie, command(0, 'p1', 'CREATE', {
    starter:'p1', premise:'Лавка у маяка, смотритель торгует кинжалами',
    heroes:[{seat:'p1',character:'Соня',basis:'FIGHTER',skin:null}],
  }));
  async function step(verb, input = {}) {
    const request = command(view.revision, 'p1', verb, input);
    view = await send(cookie, request);
    return request;
  }
  await step('ACCEPT');
  assert.deepEqual(view.startingGold,{classCp:15500,backgroundCp:5000});
  await step('SHEET', {...fighterSheet(),backgroundGold:true});
  await step('SPEAK',line('p1','Сколько стоит кинжал?', 'QUESTION'));
  assert.match(view.answer.reply,/Кинжал.*200 медных/);
  assert.equal(view.activity,null);
  await step('SPEAK',line('p1','Смотритель, я покупаю кинжал.'));
  const quote = {weapon:'weapon:dagger',seller:'resident:opening',priceCp:200};
  assert.deepEqual(view.activity,{kind:'BUY',person:'Смотритель',...quote});
  assert.equal(view.purseCp,5000);
  await restart();
  assert.deepEqual(await send(cookie,{}),view);
  await send(cookie,command(view.revision,'p1','CONFIRM',{...quote,priceCp:1}),400);
  assert.deepEqual(await send(cookie,{}),view);
  const accept = await step('CONFIRM',quote);
  assert.equal(view.purseCp,4800);
  assert.equal(view.pack.items.length,1);
  assert.equal(view.pack.items[0].instanceId,'item:' + accept.operation);
  await restart();
  assert.deepEqual(await send(cookie,accept),view);
  await step('CONTINUE');
  await step('SPEAK',line('p1','Кто продал мне кинжал?', 'QUESTION'));
  assert.match(view.answer.reply,/Смотритель.*200 медных/);
  assert.equal(view.purseCp,4800);
  assert.equal(view.pack.items.length,1);
}
