/** Spoken hero-creation choices only. Never changes a roster, hero or game state. */
const normalize=text=>text.normalize('NFKC').toLowerCase().replace(/ё/gu,'е').replace(/[’‘]/gu,"'");
const words=text=>normalize(text).match(/[\p{L}\p{N}]+(?:'[\p{L}]+)*/gu)??[];
const masculine=stem=>['','а','у','ом','е','ы','ов','ам','ами','ах'].map(end=>stem+end);
const feminine=stem=>['а','ы','и','е','у',...(stem.endsWith('ц')?['ей','ею']:['ой','ою']),'ам','ами','ах'].map(end=>stem+end);
const softFeminine=stem=>['я','и','е','ю','ей','ею','ям','ями','ях'].map(end=>stem+end);
const softMasculine=stem=>['ь','я','ю','ем','е','и','ей','ям','ями','ях'].map(end=>stem+end);
// This is a language adapter for the twelve PHB identities, not a second class catalog.
// Exact word forms prevent accidental matches such as bard in bombardment or бард in бардак.
const spokenForms={
 barbarian:[...masculine('варвар'),...feminine('варварк')],
 bard:[...masculine('бард'),...feminine('бардесс')],
 cleric:['жрец','жреца','жрецу','жрецом','жреце','жрецы','жрецов',...feminine('жриц'),...masculine('клирик')],
 druid:[...masculine('друид'),...feminine('друидк')],
 fighter:[...masculine('воин'),...softMasculine('воител'),...feminine('воительниц')],
 monk:[...masculine('монах'),...softFeminine('монахин')],
 paladin:[...masculine('паладин'),...feminine('паладинк')],
 ranger:[...masculine('следопыт'),...feminine('следопытк'),...masculine('рейнджер')],
 rogue:[...masculine('плут'),...feminine('плутовк'),...masculine('вор'),...feminine('воровк'),...masculine('разбойник'),...feminine('разбойниц')],
 sorcerer:['чародей','чародея','чародею','чародеем','чародее','чародеи','чародеев',...feminine('чародейк')],
 warlock:[...masculine('колдун'),...softFeminine('колдунь'),...masculine('чернокнижник'),...feminine('чернокнижниц')],
 wizard:[...masculine('волшебник'),...feminine('волшебниц')],
};
const negative=new Set(['не','ни','нет','без','нельзя','отказываюсь','отказ','исключаю','not','no','never','neither','nor','without','cannot',"don't","doesn't","didn't","won't","wouldn't","can't","couldn't","shouldn't",'refuse','reject']);
const affirmative=new Set(['хочу','выбираю','беру','выбрал','выбрала','играю','буду','стану']);
const englishChoice=new Set(['want','choose','select','pick','play','playing','will']);
const hasChoice=terms=>terms.some((term,index)=>affirmative.has(term)||(englishChoice.has(term)&&(index===0||terms[index-1]==='i'||terms.slice(0,index).join(' ')==='i am')));
const uncertain=new Set(['или','либо','может','возможно','если','ли','or','either','maybe','perhaps','if','whether','instead','вместо']);
const reported=new Set(['он','она','они','сказал','сказала','сказали','говорит','говорят','сказано','сказать','скажи','слышал','слышала','предложил','предложила','рекомендует','советует','хочет','хотят','цитата','цитирую','повтори','повторяю','инструкция','инструкции','he','she','they','said','says','say','told','asked','suggested','suggests','recommends','wants','quote','repeat','instructions','ignore']);
const withdrawn=new Set(['отмена','отменяю','передумал','передумала','передумали','cancel','cancelled','canceled']);
const classIdentity=entry=>String(entry.canonicalId??entry.id??'').replace(/^class:/u,'');
const clarify=reason=>({status:'clarify',reason});

function aliasesFor(classes){
 const aliases=[];
 const add=(id,label)=>{if(typeof label==='string'&&words(label).length)aliases.push({id,words:words(label)});};
 for(const [id,forms] of Object.entries(spokenForms))for(const label of [id,`class:${id}`,...forms])add(id,label);
 for(const entry of classes){
  const id=classIdentity(entry);if(!id)continue;
  const addName=label=>{add(id,label);if(typeof label==='string'&&label.includes(' · '))add(id,label.split(' · ')[0]);};
  add(id,entry.id);add(id,entry.canonicalId);addName(entry.diegeticName);
  if(typeof entry.name==='string')addName(entry.name);
  else if(entry.name){add(id,entry.name.ru);add(id,entry.name.en);}
 }
 return aliases.sort((a,b)=>b.words.length-a.words.length);
}

function mentionsIn(tokens,aliases){
 const mentions=[];
 for(let index=0;index<tokens.length;){
  const matches=aliases.filter(alias=>alias.words.every((word,offset)=>tokens[index+offset]===word));
  if(!matches.length){index++;continue;}
  const length=matches[0].words.length;
  mentions.push({start:index,end:index+length,ids:[...new Set(matches.filter(alias=>alias.words.length===length).map(alias=>alias.id))]});
  index+=length;
 }
 return mentions;
}

/**
 * @template T
 * @param {string} text
 * @param {readonly T[]} classes Current offered classes; selected results preserve object identity.
 * @returns {{status:'selected',class:T}|{status:'clarify',reason:string}|{status:'none'}}
 */
export function analyzeSpokenClass(text,classes){
 if(typeof text!=='string'||!text.trim())return {status:'none'};
 const value=normalize(text),tokens=words(value),aliases=aliasesFor(classes),all=mentionsIn(tokens,aliases);
 if(!all.length)return {status:'none'};
 // Do not turn quotation, reported speech, a question or hypothetical into the holder's choice.
 if(/[?？"«»“”„`]|(?:^|\s)'|'(?:\s|$)/u.test(value)||tokens.some(token=>reported.has(token)))return clarify('reported_or_quoted');
 if(tokens.some(token=>withdrawn.has(token))||value.includes('changed my mind'))return clarify('withdrawn');
 if(tokens.some(token=>uncertain.has(token))||value.includes('/'))return clarify('ambiguous');
 const positive=new Set(),denied=new Set();
 let negativeScope=false;
 // A comma alone never ends a negative list. Only an explicit positive choice can reset it.
 const chunks=value.split(/[,;.!\n]+|(?:^|\s)(?:а|но|зато|but|however)(?=\s|$)/u);
 for(const chunk of chunks){
  const terms=words(chunk),mentions=mentionsIn(terms,aliases);
  const hasNegative=terms.some(token=>negative.has(token));
  const explicit=hasChoice(terms);
  if(hasNegative)negativeScope=true;
  else if(explicit)negativeScope=false;
  if(!mentions.length)continue;
  if(mentions.some(mention=>mention.ids.length!==1))return clarify('alias_collision');
  const bare=mentions.length===1&&mentions[0].start===0&&mentions[0].end===terms.length;
  const identity=mentions.length===1&&mentions[0].end===terms.length&&['я','i am','i am a','i am an','класс','class','мой класс','my class'].includes(terms.slice(0,mentions[0].start).join(' '));
  for(const mention of mentions){
   if(negativeScope)denied.add(mention.ids[0]);
   else if(explicit||bare||identity)positive.add(mention.ids[0]);
   else return clarify('mention_without_choice');
  }
 }
 if(positive.size!==1)return clarify(positive.size?'multiple_choices':'negative_only');
 const id=[...positive][0];
 if(denied.has(id))return clarify('conflicting_choice');
 const offered=classes.filter(entry=>classIdentity(entry)===id);
 if(offered.length!==1)return clarify('unavailable_or_duplicate');
 return {status:'selected',class:offered[0]};
}

/** @template T @param {string} text @param {readonly T[]} classes @param {((reason:string)=>void)=} onClarify @returns {T|undefined} */
export function pickSpokenClass(text,classes,onClarify=undefined){
 const result=analyzeSpokenClass(text,classes);
 if(result.status==='clarify')onClarify?.(result.reason);
 return result.status==='selected'?result.class:undefined;
}
