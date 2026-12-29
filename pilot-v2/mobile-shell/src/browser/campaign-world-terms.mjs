import {buildWorldBookEntries,renderWorldBook} from './campaign-world-book.mjs';
import {words,classes,skills} from './campaign-words.mjs';
import {equipment} from './campaign-equipment.mjs';

const spells = {CURE_SELF:'cure-wounds',CURE:'cure-wounds',HEALING_WORD:'healing-word',
  MAGIC_MISSILE:'magic-missile',FIRE_BOLT:'fire-bolt',ELDRITCH_BLAST:'eldritch-blast',
  POISON_SPRAY:'poison-spray',SACRED_FLAME:'sacred-flame',HELLISH_REBUKE:'hellish-rebuke'};
export const termKey = key => Object.hasOwn(spells,key) ? 'spell:'+spells[key] : key;

export function vocabulary(locale) {
  const labels=words[locale];
  const keys=[...classes.map(c=>'class'+c),...skills,...Object.values(spells).map(s=>'spell:'+s),
    'ACOLYTE','CRIMINAL','SAGE','SOLDIER','RAGE','RECKLESS_ATTACK','MARTIAL_ARTS','FLURRY_OF_BLOWS','SECOND_WIND','SNEAK_ATTACK','BARDIC_INSPIRATION','LAY_ON_HANDS',
    ...Object.keys(equipment[locale])];
  return Object.fromEntries(keys.map(key=>[key,key==='spell:cure-wounds'?labels.CURE:labels[key]]));
}

export function worldLabel(terms,locale,key) {
  const id=termKey(key);
  const labels=words[locale];
  if(key==='EXTEND_RAGE' && terms?.locale===locale && terms.names?.RAGE)return labels.rageExtendPrefix+' '+terms.names.RAGE;
  if(terms?.locale!==locale || !terms.names) return labels[key];
  const cure=terms.names['spell:cure-wounds'];
  if(cure && ['CURE_SELF','prepareCure','preparedCure','cureTargetExplicit','cureExplicit'].includes(key)) {
    return labels[key].replace(labels.CURE,()=>cure);
  }
  const missile=terms.names['spell:magic-missile'];
  if(missile && key==='missileSubmit') return locale==='RU'?'Сотворить «'+missile+'»':'Cast '+missile;
  return Object.hasOwn(terms.names,id)?terms.names[id]:labels[key];
}

/** World terms are read-only; state owns the local book/name display preferences. */
export function worldBookEntries(terms,locale){return buildWorldBookEntries(terms,locale,vocabulary(locale));}
export function showVocabulary(parent,{terms,client,state,add,draw}) {
  return renderWorldBook(parent,{terms:terms??client?.view?.company?.worldTerms,state,add,draw,base:vocabulary(state.locale)});
}
