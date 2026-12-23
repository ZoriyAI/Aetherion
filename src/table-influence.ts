import {createHash,randomInt,randomUUID} from 'node:crypto'
import type {Action} from './contract.ts'
import type {Scene} from './table-scene.ts'
import type {TableIntentProposal} from './table-intent.ts'
import {hasIntentNegation} from './intent-language.ts'
import {rollD20,testBonus,proficiency,type RNG,type Skill} from '../packages/rules-engine/index.ts'
import type {DeclarationReceipt} from './director.ts'

type Approach='persuasion'|'deception'|'intimidation'|'performance'|'animalHandling'
type Request='rumor'|'aid'|'self_harm'|'betray_refugees'
type Npc=Scene['actors'][string]['npcs'][number]&{creatureType?:'Beast'|'Monstrosity'|'Humanoid';understandsSpeech?:boolean}
export type TableInfluenceState={npcs:Record<string,Npc[]>;blocked:Record<string,number>;last?:{verdict:Exclude<DeclarationReceipt['verdict'],'CLARIFY'>;npc:string;approach:Approach;request:Request;willingness:'willing'|'unwilling'|'hesitant';success:boolean;dc:number|null;faces:number[];bonus:number|null}}
const normalize=(s:string)=>s.toLowerCase().replace(/ё/gu,'е').replace(/[^\p{L}\p{N}]+/gu,' ').trim()
const text=(s:Scene,ru:string,en:string)=>s.config.locale==='ru-RU'?ru:en
const where=(s:Scene)=>s.campaign?.current??Object.values(s.actors)[0]?.node??''
function npcs(s:Scene):Npc[]{
 const place=where(s)
 return s.influence?.npcs[place]??structuredClone(Object.values(s.actors)[0]?.npcs.filter(n=>n.node===place)??[])
}
const labels:Record<Approach,[string,string]>={persuasion:['Убеждение','Persuasion'],deception:['Обман','Deception'],intimidation:['Запугивание','Intimidation'],performance:['Выступление','Performance'],animalHandling:['Уход за животными','Animal Handling']}
const approaches:Record<Approach,RegExp>={
 persuasion:/^(?:(?:я|i) )?(?:убеждаю|уговариваю|прошу|убеждать|попрошу|persuade|convince|ask|request)\b/iu,
 deception:/^(?:(?:я|i) )?(?:обманываю|лгу|совру|deceive|lie|bluff)\b/iu,
 intimidation:/^(?:(?:я|i) )?(?:запугиваю|угрожаю|пугаю|intimidate|threaten|scare)\b/iu,
 performance:/^(?:(?:я|i) )?(?:выступаю|развлекаю|впечатляю|perform|entertain|amuse|impress)\b/iu,
 animalHandling:/^(?:(?:я|i) )?(?:успокаиваю|приручаю|уговариваю зверя|calm|coax|soothe)\b/iu,
}
// Russian word boundaries need Unicode letters rather than JavaScript's ASCII \b.
function approach(value:string):Approach|undefined{
 return (Object.keys(approaches) as Approach[]).find(a=>new RegExp(approaches[a].source.replace('\\b','(?= |$)'),'iu').test(value))
}
function identityTokens(npc:Npc){
 return [...new Set([npc.id,...normalize(npc.name.ru).split(' '),...normalize(npc.name.en).split(' ')].filter(w=>w.length>=3).flatMap(w=>
  /^[а-я]+$/u.test(w)?[w,w+'а',w+'у',w+'ом',...(w.endsWith('а')?[w.slice(0,-1)+'у',w.slice(0,-1)+'е',w.slice(0,-1)+'ы']:w.endsWith('я')?[w.slice(0,-1)+'ю',w.slice(0,-1)+'е',w.slice(0,-1)+'и']:[])]:[w]))]
}
function identity(value:string,npc:Npc){
 const words=normalize(value).split(' ')
 return identityTokens(npc).some(v=>words.includes(v))
}
function requestBody(value:string,npc:Npc){
 let body=' '+value+' '
 // A place or profession in a generated NPC name is not the request. Remove
 // the addressed identity first, preserving a separately spoken request.
 for(const name of [normalize(npc.name.ru),normalize(npc.name.en),normalize(npc.id)].sort((a,b)=>b.length-a.length)){
  if(body.includes(' '+name+' '))return body.replace(' '+name+' ',' ').trim()
 }
 for(const token of identityTokens(npc))body=body.replace(' '+token+' ',' ')
 return body.trim()
}
function request(value:string):Request|undefined{
 if(/самоуб|убить себя|умереть|suicide|kill yourself|die for/u.test(value))return 'self_harm'
 if(/преда[тй]|выдать бежен|betray|hand over refugees/u.test(value))return 'betray_refugees'
 if(/слух|рассказ|сведени|информац|rumor|rumour|information|tell|news/u.test(value))return 'rumor'
 if(/помо[гщч]|помощ|пропуст|проход|открыть|ворот|help|aid|let us|passage|open|gate/u.test(value))return 'aid'
}
function encode(npc:Npc,skill:Approach,ask:Request){
 const stamp=createHash('sha256').update(JSON.stringify([npc.intelligence,npc.attitude,npc.willing,npc.hesitant,npc.unwilling,npc.creatureType??null,npc.understandsSpeech??null])).digest('hex')
 return 'influence:'+Buffer.from(JSON.stringify([npc.id,skill,ask,stamp])).toString('base64url')
}
function decode(action:string):[string,Approach,Request,string]|undefined{
 if(!/^influence:[A-Za-z0-9_-]{1,600}$/u.test(action))return
 try{const a=JSON.parse(Buffer.from(action.slice(10),'base64url').toString('utf8'));if(!Array.isArray(a)||a.length!==4||typeof a[0]!=='string'||!Object.hasOwn(labels,a[1])||!['rumor','aid','self_harm','betray_refugees'].includes(a[2])||typeof a[3]!=='string'||!/^[a-f0-9]{64}$/u.test(a[3])||'influence:'+Buffer.from(JSON.stringify(a)).toString('base64url')!==action)return;return a as [string,Approach,Request,string]}catch{return}
}
function adjudicate(s:Scene,id:string,action:string){
 const a=decode(action);if(!a||s.phase!=='explore'||s.floor!==id||s.campaign?.completed.includes(where(s)))return
 const npc=npcs(s).find(n=>n.id===a[0]);if(!npc||!Number.isSafeInteger(npc.intelligence)||npc.intelligence<1||npc.intelligence>30)return
 if(!Array.isArray(npc.willing)||!Array.isArray(npc.hesitant)||!Array.isArray(npc.unwilling))return
 const [,skill,ask]=a
 if(encode(npc,skill,ask)!==action)return
 if(skill==='animalHandling'&&!['Beast','Monstrosity'].includes(npc.creatureType??''))return
 if((skill==='deception'||skill==='persuasion')&&npc.understandsSpeech===false)return
 const willingness:'willing'|'unwilling'|'hesitant'|undefined=npc.unwilling.includes(ask)?'unwilling':npc.willing.includes(ask)?'willing':npc.hesitant.includes(ask)?'hesitant':undefined
 if(!willingness)return
 const now=Math.max(...Object.values(s.actors).map(g=>g.minutes)),key=JSON.stringify([where(s),npc.id,skill,ask])
 if((s.influence?.blocked[key]??0)>now)return
 const attitude=npc.attitude>=30?'friendly':npc.attitude<=-30?'hostile':'indifferent'
 return {npc,skill,ask,willingness,attitude,dc:willingness==='hesitant'?Math.max(15,npc.intelligence):null,key,now}
}
export function influenceAction(s:Scene,id:string,action:string):Action|undefined{
 const result=adjudicate(s,id,action);if(!result)return
 const {npc,skill,willingness,attitude,dc}=result
 const name=text(s,npc.name.ru,npc.name.en),reason=willingness==='willing'?text(s,'Просьба соответствует желаниям собеседника: согласие без броска.','The request matches their wishes: willing, no roll.'):willingness==='unwilling'?text(s,'Просьба противоречит убеждениям собеседника: отказ без броска.','The request opposes their convictions: refusal, no roll.'):text(s,`Сомнение: СЛ ${dc}. ${attitude==='friendly'?'Преимущество':attitude==='hostile'?'Помеха':'Обычная проверка'}. При провале повтор того же подхода закрыт на 24 часа.`,`Hesitant: DC ${dc}. ${attitude==='friendly'?'Advantage':attitude==='hostile'?'Disadvantage':'Normal check'}. Failure blocks this approach for 24 hours.`)
 return {id:action,label:text(s,'Влияние: ','Influence: ')+name+' · '+text(s,...labels[skill]),detail:reason}
}
export function adjudicateInfluenceAction(s:Scene,id:string,action:string):DeclarationReceipt|undefined{
 const result=adjudicate(s,id,action),visible=influenceAction(s,id,action)
 if(!result||!visible)return
 return {verdict:result.willingness==='willing'?'AUTO_SUCCESS':result.willingness==='unwilling'?'AUTO_FAIL':'ROLL_REQUIRED',action,reason:visible.detail!}
}
export function proposeInfluence(s:Scene,id:string,line:string):TableIntentProposal|undefined{
 const value=normalize(line),opening=line.split(',')[0],rest=normalize(line.includes(',')?line.slice(line.indexOf(',')+1):value.split(' ').slice(1).join(' '))
 const addressed=npcs(s).some(n=>identity(line.includes(',')?opening:value.split(' ')[0],n))
 const direct=addressed&&/^(?:пожалуйста |please )?(?:помоги|расскажи|пропусти|открой|help|tell|let|open)(?= |$)/u.test(rest)
 const skill=approach(value)??(direct?'persuasion':undefined)
 if(!skill)return
 const clarify={clarification:text(s,'Назовите одного собеседника, просьбу и подход. Непонятная просьба не вызывает бросок.','Name one NPC, your request and approach. An unclear request does not roll dice.')}
 if(hasIntentNegation(line)||/[?;\n]/u.test(line)||/\b(?:and|or|then|if)\b|(?:^| )(?:и|или|затем|если)(?: |$)/u.test(value))return clarify
 const matches=npcs(s).filter(n=>identity(value,n)),ask=matches.length===1?request(requestBody(value,matches[0])):undefined
 if(matches.length!==1||!ask)return clarify
 const action=influenceAction(s,id,encode(matches[0],skill,ask))
 return action?{action:action.id,stake:[action.label,action.detail].join(' · ')}:clarify
}
export function influenceMenu(s:Scene):Action[]{return npcs(s).map(n=>({id:'social:'+n.id,label:text(s,'Поговорить: ','Speak to: ')+text(s,n.name.ru,n.name.en),detail:text(s,'Скажите, о чём просите и как обращаетесь. Цель собеседника: ','Describe your request and approach. Their goal: ')+text(s,n.goal.ru,n.goal.en)}))}
export function resolveInfluence(s:Scene,id:string,action:string,rng:RNG=(min,max)=>randomInt(min,max+1)):string{
 const r=adjudicate(s,id,action);if(!r)throw Error('unavailable')
 const {npc,skill,ask,willingness,attitude,dc,key,now}=r,g=s.actors[id],hero=g.hero,ability=skill==='animalHandling'?'wis':'cha'
 const trained=hero.skillProficiencies?.includes(skill)??false,bonus=dc===null?null:testBonus(hero.stats[ability],hero.level,trained,hero.exhaustion)+(hero.expertiseSkills?.includes(skill)?proficiency(hero.level):0)+(!trained&&hero.jackOfAllTrades?Math.floor(proficiency(hero.level)/2):0)
 const faces:number[]=[],aid=s.help?.ally===id&&s.help.skill===skill
 const face=dc===null?null:rollD20((lo,hi)=>{const n=rng(lo,hi);faces.push(n);return n},attitude==='friendly'||aid,attitude==='hostile')
 const success=willingness==='willing'||dc!==null&&face!+bonus!>=dc
 s.influence??={npcs:{},blocked:{}};s.influence.npcs[where(s)]??=npcs(s)
 if(dc!==null&&!success)s.influence.blocked[key]=now+1440
 s.influence.last={verdict:willingness==='willing'?'AUTO_SUCCESS':willingness==='unwilling'?'AUTO_FAIL':'ROLL_REQUIRED',npc:npc.id,approach:skill,request:ask,willingness,success,dc,faces,bonus}
 s.lastPublicRoll=faces.length?{id:randomUUID(),faces}:undefined
 if(success){s.solution=ask==='rumor'?text(s,npc.secret.ru,npc.secret.en):text(s,'Собеседник согласился помочь группе.','The NPC agrees to help the party.');if(s.campaign)s.campaign.approaches[where(s)]='negotiate'}
 const roll=dc===null?text(s,'Без броска. ','No roll. '):`d20 [${faces.join(', ')}] ${bonus!>=0?'+':''}${bonus} = ${face!+bonus!} / ${dc}. `
 return `${g.config.heroName} → ${text(s,npc.name.ru,npc.name.en)} · ${text(s,...labels[skill])}. ${roll}`+(success?text(s,'Согласие. ','Agrees. ')+(s.solution??''):text(s,'Отказ.','Refuses.'))
}
