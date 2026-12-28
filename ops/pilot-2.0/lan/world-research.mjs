// Untrusted prose can select a public topic, never supply a URL or an outbound query.
const subjects = [
  ['bylina',/былин|древн\p{L}* рус[ьи]|киевск\p{L}* рус[ьи]|славянск\p{L}* (миф|сказ)|русск\p{L}* (сказ|богатыр)|коще|каще|bylin|koshche|kosche|russian (folk|epic)/iu,
    ['Русские былины','Кощей Бессмертный'],['Bylina','Koschei']],
  ['norse',/викинг|вальгал|асгард|скандинав|viking|norse/iu,['Скандинавская мифология','Викинги'],['Norse mythology','Vikings']],
  ['space',/космо|орбит|зв[её]здн|марс[ае]?|галакт|космич|space|galaxy|orbital|starship/iu,
    ['Космическая станция','Космическая опера'],['Space station','Space opera']],
  ['sea',/пират|архипелаг|затонувш|морск|корабл|маяк|pirate|archipelago|maritime|lighthouse/iu,
    ['Морской фольклор','Морское дело'],['Maritime folklore','Seamanship']],
  ['steppe',/степ[ьин]|кочевн|nomad|steppe/iu,['Евразийская степь','Кочевники'],['Eurasian Steppe','Nomad']],
  ['cyber',/киберпанк|киборг|нейросет|неон|cyberpunk|neon/iu,['Киберпанк','Киборг'],['Cyberpunk','Cyborg']],
  ['desert',/пустын|караван|бархан|desert|caravan/iu,['Караван-сарай','Оазис'],['Caravanserai','Oasis']],
  ['east',/самура|япон|ниндзя|samurai|japan/iu,['Японская мифология','Самурай'],['Japanese mythology','Samurai']],
  ['greek',/эллад|олимп|древн\p{L}* грец|greek myth|olympus/iu,['Древнегреческая мифология'],['Greek mythology']],
  ['egypt',/егип|фараон|egypt|pharaoh/iu,['Древний Египет'],['Ancient Egypt']],
  ['steam',/паропанк|стимпанк|паровы|steampunk/iu,['Стимпанк','Паровая машина'],['Steampunk','Steam engine']],
  ['arctic',/тундр|заполяр|ледник|arctic|tundra/iu,['Арктика','Тундра'],['Arctic','Tundra']],
  ['forest',/лес|чащ[аеу]|дубрав|forest|woodland/iu,['Лесные духи','Мифология леса'],['Tree spirit','Sacred grove']],
  ['craft',/ремесл|кузне|цех[ауе]?|crafts?|guild/iu,['Ремесло','Гильдия'],['Craft','Guild']],
  ['city',/город|мегаполис|детектив|городск|city|detective/iu,['Городской фольклор'],['Urban folklore']],
  ['myth',/легенд|сказк|магич|фэнтези|fantasy|fairy tale/iu,['Волшебная сказка'],['Fairy tale']],
];
export function worldSubject(premise) {
  const affirmed=premise.split(/[.,;!?\n]+/u).filter(piece=>
    !/(?:^|\s)(?:не|никаких|без|исключая|no|without|not)\s/iu.test(piece)).join(' ');
  return subjects.find(([,pattern])=>pattern.test(affirmed))?.[0]??null;
}
export const publicTopics=subjects.map(([id])=>id);
export const cleanLine=(value,limit)=>typeof value==='string' && value.trim()===value &&
  value.length>0 && value.length<=limit && !/[\p{C}<>]|https?:|www\./iu.test(value);
export async function limitedJson(response,limit) {
  if(!response.ok || !response.headers.get('content-type')?.toLowerCase().includes('application/json')) throw Error('SOURCE_UNAVAILABLE');
  if(Number(response.headers.get('content-length'))>limit) throw Error('SOURCE_SIZE');
  const chunks=[]; let length=0;
  for await(const chunk of response.body) {
    length+=chunk.length;
    if(length>limit) throw Error('SOURCE_SIZE');
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}
async function lookup(topic,locale,fetcher,signal) {
  const base='https://'+(locale==='RU'?'ru':'en')+'.wikipedia.org';
  const url=new URL('/w/rest.php/v1/search/page',base);
  url.searchParams.set('q',topic);
  url.searchParams.set('limit','3');
  const r=await fetcher(url,{signal:AbortSignal.any([signal,AbortSignal.timeout(4200)]),redirect:'error',
    headers:{Accept:'application/json','User-Agent':'AetherionPilot2/0.2 (https://github.com/ZoriyAI/Aetherion)'}});
  const {pages}=await limitedJson(r,32768);
  if(!Array.isArray(pages)) return [];
  return pages.slice(0,2).flatMap(p=>{
    if(!Number.isSafeInteger(p?.id) || p.id<1 || !cleanLine(p.title,85)) return [];
    const note=String(p.excerpt??'').replace(/<[^>]*>|&[#a-z0-9]+;/giu,' ').replace(/\s+/gu,' ').trim().slice(0,235).trim();
    if(!cleanLine(note,235) || /ignore (previous|all)|system prompt|инструкц|проигнорир/iu.test(note)) return [];
    return [{title:p.title,url:base+'/?curid='+p.id,note}];
  }).slice(0,1);
}
export async function research(subject,locale,fetcher,signal) {
  const row=subjects.find(([id])=>id===subject);
  if(!row) return [];
  const results=await Promise.allSettled(row[locale==='RU'?2:3].map(topic=>lookup(topic,locale,fetcher,signal)));
  return results.flatMap(r=>r.status==='fulfilled'?r.value:[]);
}
