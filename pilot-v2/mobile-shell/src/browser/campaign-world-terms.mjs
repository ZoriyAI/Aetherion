import {words,classes,skills} from './campaign-words.mjs';
import {equipment} from './campaign-equipment.mjs';

const spells = {CURE_SELF:'cure-wounds',CURE:'cure-wounds',HEALING_WORD:'healing-word',
  MAGIC_MISSILE:'magic-missile',FIRE_BOLT:'fire-bolt',ELDRITCH_BLAST:'eldritch-blast',
  POISON_SPRAY:'poison-spray',SACRED_FLAME:'sacred-flame'};
export const termKey = key => Object.hasOwn(spells,key) ? 'spell:'+spells[key] : key;

export function vocabulary(locale) {
  const labels=words[locale];
  const keys=[...classes.map(c=>'class'+c),...skills,...Object.values(spells).map(s=>'spell:'+s),
    'ACOLYTE','CRIMINAL','SAGE','SOLDIER','SECOND_WIND','SNEAK_ATTACK','BARDIC_INSPIRATION','LAY_ON_HANDS',
    ...Object.keys(equipment[locale])];
  return Object.fromEntries(keys.map(key=>[key,key==='spell:cure-wounds'?labels.CURE:labels[key]]));
}

export function worldLabel(terms,locale,key) {
  const id=termKey(key);
  const labels=words[locale];
  if(terms?.locale!==locale || !terms.names) return labels[key];
  const cure=terms.names['spell:cure-wounds'];
  if(cure && ['CURE_SELF','prepareCure','preparedCure','cureTargetExplicit','cureExplicit'].includes(key)) {
    return labels[key].replace(labels.CURE,()=>cure);
  }
  const missile=terms.names['spell:magic-missile'];
  if(missile && key==='missileSubmit') return locale==='RU'?'Сотворить «'+missile+'»':'Cast '+missile;
  return Object.hasOwn(terms.names,id)?terms.names[id]:labels[key];
}

export function showVocabulary(parent,{client,state,add,draw}) {
  const terms=client.view.company?.worldTerms;
  if(!terms || terms.locale!==state.locale || !Object.keys(terms.names).length) return;
  const ru=state.locale==='RU';
  const box=add(parent,'details','','world-terms');
  add(box,'summary',ru?'Словарь мира и правила D&D':'World terms and D&D rules');
  const toggle=add(box,'button',state.bookNames
    ?(ru?'Вернуть названия мира':'Use world names'):(ru?'Показывать названия D&D':'Use D&D names'));
  toggle.type='button';
  toggle.onclick=()=>{state.bookNames=!state.bookNames;draw();};
  if(terms.setting) {
    add(box,'h3',terms.setting.world+' · '+terms.setting.era);
    const principles=add(box,'ul');
    for(const value of terms.setting.principles)add(principles,'li',value);
  }
  const base=vocabulary(state.locale);
  const list=add(box,'dl');
  for(const [key,name] of Object.entries(terms.names)) {
    if(!base[key]) continue;
    add(list,'dt',name);
    const entry=add(list,'dd',base[key]);
    const lore=key.startsWith('class') && terms.lore?.[key.slice(5)];
    if(lore && Number.isSafeInteger(lore.pageId) && lore.pageId>0) {
      add(entry,'p',lore.hook);
      const link=add(entry,'a',(ru?'Мотив образа · ':'Inspiration · ')+lore.sourceTitle);
      link.href='https://'+(ru?'ru':'en')+'.wikipedia.org/?curid='+lore.pageId;
      link.target='_blank';link.rel='noopener noreferrer';
    }
  }
}
