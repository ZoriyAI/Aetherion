import type {Action} from './contract.ts';
import type {Scene} from './table-scene.ts';
import type {TableIntentProposal} from './table-intent.ts';
import {advance,type RNG} from './game.ts';
import {campaignRitualActions,campaignRitualAct,CAMPAIGN_RITUALS} from './campaign-rituals.ts';
import {hasIntentNegation} from './intent-language.ts';
import {tableSight} from './table-visibility.ts';
import type {PartyMagicSession} from './party-spells.ts';

const clean=(s:string)=>s.toLowerCase().replace(/ё/gu,'е').replace(/[^\p{L}\p{N}]+/gu,' ').trim();
const text=(s:Scene,ru:string,en:string)=>s.config.locale==='ru-RU'?ru:en;
function ritualActor(s:Scene,id:string){
 const source=s.actors[id],location=s.campaign?.current,state=source?.campaignRituals;
 if(!source||!state||!location||state.locationId===location)return source;
 const actor=structuredClone(source),next=actor.campaignRituals!;
 // Unknown legacy observations bind only on first use. Once scoped, travelling
 // cannot carry a stationary aura or continuously touched page to another site.
 if(next.locationId!==undefined){next.observations=[];next.texts=[];next.findings=[];next.presence=null;next.surveyComplete=false;}
 next.locationId=location;return actor;
}

export function tableRitualActions(s:Scene,id:string):Action[]{
 if(s.phase!=='explore'||!s.actors[id])return [];
 const g=ritualActor(s,id),visible=tableSight(s,id).visible;
 const prepared=(g as PartyMagicSession).partySpellLoadout?.wizard??g.classCombat?.loadout.wizard??[];
 return campaignRitualActions(g).filter(action=>{
  if((action.id==='ritual:auras'||action.id.startsWith('ritual:read:'))&&!visible)return false;
  const cast=action.id==='ritual:complete'?g.campaignRituals?.casting:undefined;
  const bookSpell=action.id.startsWith('ritual:cast:wizard:')?action.id.split(':')[3]:cast?.classId==='wizard'&&!cast.scrollItemId?cast.spellId:undefined;
  return !bookSpell||prepared.includes(bookSpell)||visible;
 });
}

/** Resolve the same casting state as solo play, with the whole party's clock.
 * Stage all actors before committing so failed journey settlement cannot leave
 * one participant ahead of the others. No slot payment is introduced here. */
export function resolveTableRitual(s:Scene,id:string,action:string,rng:RNG):string {
 if(s.phase!=='explore'||!s.actors[id])throw new Error('Ritual unavailable in this scene');
 if(!tableRitualActions(s,id).some(a=>a.id===action))throw new Error('Ritual unavailable: current sight, components or preparation');
 const source=s.actors[id],scoped=ritualActor(s,id);
 const input=action==='ritual:auras'?structuredClone(scoped):scoped;
 if(action==='ritual:auras'&&input.campaignRituals?.observations)input.campaignRituals.observations=input.campaignRituals.observations.map(o=>({...o,visible:o.visible&&tableSight(s,id,o.distanceFt).visible}));
 const actor=campaignRitualAct(input,action,rng);
 if(!actor)throw new Error('Unknown ritual action');
 if(action==='ritual:auras'&&scoped.campaignRituals?.observations)actor.campaignRituals!.observations=structuredClone(scoped.campaignRituals.observations);
 const elapsed=actor.minutes-source.minutes,staged:typeof s.actors={...s.actors,[id]:actor};
 if(elapsed>0)for(const [other,g] of Object.entries(s.actors))if(other!==id){
  const next=structuredClone(g);advance(next,elapsed,0,rng);staged[other]=next;
 }
 s.actors=staged;
 if(s.campaign&&elapsed>0)s.campaign.elapsedMinutes=(s.campaign.elapsedMinutes??0)+elapsed;
 if(action==='ritual:auras')return text(s,'Герой изучает магические ауры. Наблюдения доступны только ему.','The hero examines magical auras. Only this hero receives the observations.');
 if(action.startsWith('ritual:read:'))return text(s,'Герой читает текст, касаясь его. Перевод доступен только ему.','The hero reads the text while touching it. Only this hero receives the translation.');
 return actor.gm;
}

/** Only caster-owned mechanical results are projected; authored observations,
 * untranslated writing, hidden targets and unselected spellbook data stay private. */
export function tableRitualView(s:Scene,id:string){
 const g=ritualActor(s,id),state=g?.campaignRituals;if(!g||!state)return undefined;
 return {casting:state.casting?{spellId:state.casting.spellId,startedAt:state.casting.startedAt,requiredMinutes:state.casting.requiredMinutes}:undefined,
  effects:state.effects?.filter(e=>e.expiresAt>g.minutes),presence:state.effects?.some(e=>e.spellId==='detect-magic'&&e.expiresAt>g.minutes)?state.presence:undefined,
  identified:state.identified,readings:state.readings,findings:state.findings};
}

/** Deterministic language adapter: words select legal actions, never facts,
 * spell access, a success result, a target or a material possession. */
export function tableRitualProposal(s:Scene,id:string,statement:string):TableIntentProposal|undefined {
 const value=clean(statement),state=s.actors[id]?.campaignRituals;
 const ritualWord=/ритуал|\britual\b/u.test(value);
 const spells=Object.entries(CAMPAIGN_RITUALS).filter(([key,d])=>[key,d.en,d.ru].some(n=>(' '+value+' ').includes(' '+clean(n)+' ')));
 const book=/spellbook|spell book|книг/u.test(value);
 const complete=/^(?:я |i )?(?:завершаю|завершить|продолжаю|продолжить|заканчиваю|закончить|finish|complete|continue)(?: (?:(?:the|my) )?(?:ритуал|сотворение(?: заклинания)?|ritual|casting|spell))?$/u.test(value);
 const cancel=/^(?:я |i )?(?:прерываю|прервать|отменяю|отменить|interrupt|cancel|stop)(?: (?:(?:the|my) )?(?:ритуал|сотворение(?: заклинания)?|ritual|casting|spell))?$/u.test(value);
 const auras=/аур|\bauras?\b/u.test(value);
 const read=/читаю|прочитать|читать|\bread\b/u.test(value);
 const stow=/^(?:я |i )?(?:(?:убрать|убираю|stow|put away) (?:свой |my |the )?(?:фокус|focus)|(?:освободить|освобождаю) (?:свою )?руку|free (?:a|my) hand)$/u.test(value);
 const stowOffhand=/^(?:я |i )?(?:(?:убрать|убираю) (?:второе оружие|оружие во второй руке)|(?:stow|put away) (?:my |the )?offhand(?: weapon| dagger| sickle| shortsword)?)$/u.test(value);
 const stowMention=/(?:убрать|убираю|stow|put away).*(?:фокус|focus|второе оружие|во второй руке|offhand)|(?:освободить|освобождаю).*руку|free (?:a|my) hand/u.test(value);
 if(!ritualWord&&!spells.length&&!stowMention&&!auras&&!(state?.casting&&(complete||cancel))&&!(read&&state?.effects?.some(e=>e.spellId==='comprehend-languages'&&e.expiresAt>s.actors[id].minutes)))return undefined;
 const clarify=():TableIntentProposal=>({clarification:text(s,'Уточните один ритуал и его цель. Нужны подготовленное заклинание либо запись в книге волшебника, доступные компоненты и концентрация.','Specify one ritual and its target. You need a prepared spell or a Wizard spellbook entry, available components and Concentration.')});
 if(s.phase!=='explore'||hasIntentNegation(statement)||/[?？]/u.test(statement)||/(?:^|\s)(?:или|либо|затем|потом|если|и|or|then|if|maybe|and)(?=\s|$)/u.test(value))return clarify();
 const actions=tableRitualActions(s,id);
 let matches:Action[]=[];
 if(stowOffhand)matches=actions.filter(a=>a.id==='ritual:stow-offhand');
 else if(stow)matches=actions.filter(a=>a.id==='ritual:stow-focus');
 else if(state?.casting&&(complete||cancel))matches=actions.filter(a=>a.id===`ritual:${cancel?'cancel':'complete'}`);
 else if(auras&&/^(?:я |i )?(?:изучаю|изучить|осматриваю|осмотреть|examine|inspect|study)(?: |$)/u.test(value))matches=actions.filter(a=>a.id==='ritual:auras');
 else if(read&&/^(?:я |i )?(?:читаю|прочитать|читать|read)(?: |$)/u.test(value)){
  const target=value.replace(/^(?:я |i )?(?:читаю|прочитать|читать|read) /u,'').replace(/^(?:the|my|текст) /u,'');
  matches=actions.filter(a=>a.id.startsWith('ritual:read:')&&target===clean(a.id.slice(12)));
 }
 else if(spells.length===1){
  const [key]=spells[0];
  if(book&&/^(?:я |i )?(?:выбираю|выбрать|вписываю|вписать|записываю|записать|добавляю|добавить|choose|select|add|write|inscribe)(?: |$)/u.test(value))matches=actions.filter(a=>a.id==='ritual:book:'+key);
  else if(ritualWord&&!book&&(/^(?:я |i )?(?:кастую|применяю|сотворяю|сотворить|начинаю|начать|провожу|провести|произношу|произнести|cast|start|begin|perform)(?: |$)/u.test(value)||[CAMPAIGN_RITUALS[key as keyof typeof CAMPAIGN_RITUALS].en,CAMPAIGN_RITUALS[key as keyof typeof CAMPAIGN_RITUALS].ru].some(n=>value.startsWith(clean(n)+' ')))){
   matches=actions.filter(a=>a.id.startsWith('ritual:cast:')&&a.id.split(':')[3]===key);
   if(key==='identify'){
    const names=[CAMPAIGN_RITUALS.identify.en,CAMPAIGN_RITUALS.identify.ru].map(clean),name=names.find(n=>(' '+value+' ').includes(' '+n+' '));
    const targetPhrase=name?value.slice(value.indexOf(name)+name.length).replace(/(?:^| )(?:as (?:a )?ritual|как ритуал|ритуалом|ритуал)(?= |$)/gu,' ').trim().replace(/^(?:on|на|для) /u,'').replace(/^(?:my|the|свой|свою|мое|мою) /u,''):'';
    matches=matches.filter(a=>{const target=a.id.split(':').slice(4).join(':'),item=s.actors[id].pilot!.gear.items.find(i=>i.id===target);return [target,item?.name].some(n=>n&&targetPhrase===clean(n));});
   }else {
    const names=[CAMPAIGN_RITUALS[key as keyof typeof CAMPAIGN_RITUALS].en,CAMPAIGN_RITUALS[key as keyof typeof CAMPAIGN_RITUALS].ru,key].map(clean);
    const declaration=value.replace(/^(?:я |i )?(?:(?:кастую|применяю|сотворяю|сотворить|начинаю|начать|провожу|провести|произношу|произнести|cast|start|begin|perform) )?/u,'').replace(/(?:^| )(?:as (?:a )?ritual|как ритуал|ритуалом|ритуал)(?= |$)/gu,' ').trim().replace(/ (?:on myself|on me|на себя)$/u,'');
    if(!names.includes(declaration))matches=[];
   }
  }
 }
 if(matches.length!==1)return clarify();
 const action=matches[0];return {action:action.id,stake:[action.label,action.detail].filter(Boolean).join(' · ')};
}
