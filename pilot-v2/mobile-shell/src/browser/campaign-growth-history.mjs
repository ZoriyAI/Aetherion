// Combat keeps earned receipts available without presenting an old award as a new decision.
import {growthRecord} from './campaign-growth.mjs';
import {checkDevelopment} from './campaign-check-display.mjs';
export function battleGrowthRecord(parent,env) {
  const {client,add,t}=env,view=client.view,g=view.growth;
  if(view.phase!=='PLAY'||!view.sheet||!g)return;
  if(g.mode!=='EARNED')return growthRecord(parent,env);
  const history=add(parent,'details');history.id='growth-history';history.open=false;
  add(history,'summary',t('growthHistory')+' · '+t('growthLevel')+': '+g.level);
  for(const [level,award] of [[2,g],[3,g.third],[4,g.fourth],[5,g.fifth]]) {
    if(award?.mode==='EARNED')earnedReceipt(history,env,level,award);
  }
  const locked=[[g.third,'growthThird'],[g.fourth,'growthFourth'],[g.fifth,'growthFifth']].find(([award])=>award?.mode==='LOCKED');
  if(locked)add(parent,'p',t(locked[1]+'LOCKED')).setAttribute('role','status');
}
function earnedReceipt(parent,{add,t},level,award) {
  const receipt=add(parent,'section');receipt.setAttribute('data-earned-level',String(level));
  add(receipt,'h4',t('growthLevel')+': '+level);
  add(receipt,'p',t(award.face===null?'growthFixedResult':'growthRollResult'));
  if(award.face!==null)add(receipt,'p',t('growthFace')+': '+award.face);
  add(receipt,'p',t('growthGain')+': +'+award.gain);
  if(award.evidence!==null)add(receipt,'blockquote',checkDevelopment(award.evidence,t));
  if(award.subclass)add(receipt,'p',t('growthSubclass'+award.subclass));
  for(const option of award.options??[]) {
    for(const [index,ability] of option.abilities.entries()) {
      if(index===1&&ability===option.abilities[0])continue;
      add(receipt,'p',t(ability)+': '+option.scoresBefore[index]+' → '+option.scoresAfter[index]);
    }
  }
}
