import type {Config,WorldSeed} from './contract.ts'
import {offlineWorld,forge} from './director.ts'
import {affirmativeIntentText} from './intent-language.ts'
import {localWorldGraph,WORLD_ROLES} from './world-graph.ts'

const pair=(ru:string,en:string)=>({ru,en})
type Pair=ReturnType<typeof pair>
type Profile={names:Pair[],front:Pair,goal:Pair,npc:Pair,boss:Pair}
const names=(ru:string[],en:string[])=>ru.map((name,i)=>pair(name,en[i]))
// Authored genre vocabulary feeds the existing world planner; it is not an act sequence.
const profiles:Record<string,Profile>={
 noir:{names:names(['Вокзальная площадь','Редакционный архив','Полуночное кафе','Полицейский кордон','Телефонная станция','Квартира свидетеля','Кабинет заказчика'],['Station Square','Newspaper Archive','Midnight Cafe','Police Cordon','Telephone Exchange','Witness Apartment','Client Office']),front:pair('Исчезающие свидетели','Vanishing Witnesses'),goal:pair('Скрыть следы и заставить свидетелей молчать.','Erase the evidence and silence the witnesses.'),npc:pair('Осведомитель','Informant'),boss:pair('Заказчик','Client')},
 cyber:{names:names(['Транспортный терминал','Хранилище данных','Ночной обменник','Корпоративный кордон','Ретранслятор','Независимая клиника','Узел управления'],['Transit Terminal','Data Vault','Night Exchange','Corporate Cordon','Signal Relay','Independent Clinic','Control Hub']),front:pair('Захват городской сети','City Network Takeover'),goal:pair('Перехватить связь и лишить кварталы независимости.','Seize communications and strip districts of independence.'),npc:pair('Сетевой посредник','Network Broker'),boss:pair('Корпоративный куратор','Corporate Curator')},
 horror:{names:names(['Площадь безлюдного городка','Архив исчезновений','Дом последнего свидетеля','Заброшенная лечебница','Старая радиовышка','Освещённое убежище','Дом за туманом'],['Deserted Town Square','Missing Persons Archive','Last Witness House','Abandoned Infirmary','Old Radio Tower','Lamplit Refuge','House Beyond the Mist']),front:pair('Пропавшие голоса','Missing Voices'),goal:pair('Изолировать жителей и оборвать связь с внешним миром.','Isolate the residents and cut contact with the outside world.'),npc:pair('Ночной смотритель','Night Caretaker'),boss:pair('Хозяин дома','House Keeper')},
 western:{names:names(['Пыльная станция','Земельный архив','Салун у колодца','Железнодорожный пост','Телеграфная контора','Ранчо переселенцев','Контора компании'],['Dusty Station','Land Records','Wellside Saloon','Railway Checkpoint','Telegraph Office','Settler Ranch','Company Office']),front:pair('Захват водных прав','Water Rights Grab'),goal:pair('Лишить поселение воды и подделать права на землю.','Cut off the settlement water and forge its land deeds.'),npc:pair('Телеграфист','Telegraph Operator'),boss:pair('Управляющий компании','Company Manager')},
 steam:{names:names(['Вокзал дирижаблей','Патентный архив','Площадь механиков','Фабричная застава','Паровая башня','Мастерская союзников','Диспетчерская гильдии'],['Airship Station','Patent Archive','Mechanic Square','Factory Checkpoint','Steam Tower','Allied Workshop','Guild Control Room']),front:pair('Монополия на энергию','Power Monopoly'),goal:pair('Перекрыть подачу энергии независимым кварталам.','Cut power to the independent districts.'),npc:pair('Инженер смены','Shift Engineer'),boss:pair('Глава гильдии','Guild Director')},
 wasteland:{names:names(['Караванная стоянка','Довоенный архив','Рынок у цистерны','Блокпост конвоя','Фильтровальная станция','Убежище общины','Бункер снабжения'],['Caravan Stop','Prewar Archive','Cistern Market','Convoy Checkpoint','Filtration Station','Community Refuge','Supply Bunker']),front:pair('Блокада снабжения','Supply Blockade'),goal:pair('Подчинить общины, захватив очистку воды и снабжение.','Control the communities by seizing water treatment and supplies.'),npc:pair('Проводник каравана','Caravan Guide'),boss:pair('Начальник снабжения','Supply Commander')}
}

/** Honest local generation: prompt motifs and setting choose vocabulary and graph topology. */
export function localTableWorld(config:Config):WorldSeed {
 const seed=offlineWorld(config),intent=affirmativeIntentText(`${config.setting}. ${config.worldPrompt}`).toLowerCase()
 const key=/косм|зв[её]зд|орбит|spaceship|\bspace\b|orbital|\bscifi\b|sci-fi/u.test(intent)?undefined
  :/кибер|cyber/u.test(intent)?'cyber':/нуар|детектив|noir|detective/u.test(intent)?'noir'
  :/хоррор|ужас|horror/u.test(intent)?'horror':/вестерн|western|ковбо|cowboy/u.test(intent)?'western'
  :/стимпанк|steampunk/u.test(intent)?'steam':/постапок|пустош|post.?apoc|wasteland/u.test(intent)?'wasteland':undefined
 const profile=key?profiles[key]:undefined
 if(profile){
  WORLD_ROLES.forEach((role,i)=>{seed.nodes[role].name=profile.names[i]})
  seed.front={title:profile.front,goal:profile.goal};seed.npc={name:profile.npc};seed.boss={name:profile.boss}
 }
 // Facts and immediate obstacles are about this world's threat, never a universal floodgate.
 const title=seed.front.title,goal=seed.front.goal
 const desc=[
  pair(`Тревожная весть: «${title.ru}». Посыльный просит выяснить, кто за этим стоит.`,`An urgent message: ${title.en}. A messenger asks who is responsible.`),
  pair('Кто-то изъял важную запись. На столе остались следы подмены.','An important record is missing. Signs of a substitution remain on the desk.'),
  pair(`${seed.npc.name.ru} предлагает сведения в обмен на защиту тех, кто ему доверился.`,`${seed.npc.name.en} offers information in exchange for protecting those who trusted them.`),
  pair('Охрана проверяет разрешения. Служебный путь позволяет обойти пост.','Security checks authorizations. A service route goes around the checkpoint.'),
  pair(`Сигнал координирует угрозу «${title.ru}». Управление ещё можно перехватить.`,`A signal coordinates ${title.en}. Its controls are still within reach.`),
  pair('Местные жители просят помочь укрыть преследуемого свидетеля.','Local residents ask for help sheltering a pursued witness.'),
  pair(`${seed.boss.name.ru} готовится завершить свой план: ${goal.ru} Решение ещё можно изменить.`,`${seed.boss.name.en} is preparing the final move: ${goal.en} You can still change the outcome.`)
 ]
 const clue=[
  pair('Послание связывает исчезнувшую запись, свидетеля и управляющий узел.','The message connects a missing record, a witness and a control node.'),
  pair('Копия записи подтверждает, кто отдал приказ.','A copy of the record identifies who gave the order.'),
  pair('Свидетель знает безопасный обход и готов дать показания.','The witness knows a safe bypass and is willing to testify.'),
  pair('Разрешения поддельные: охрана выполняет чужой приказ.','The authorizations are forged: security is following a false order.'),
  pair('Управление можно отключить, сохранив независимую связь.','The controls can be shut down while preserving independent communications.'),
  pair('Скрытые жители готовы помочь, если их не выдадут.','The sheltered residents will help if their identities stay protected.'),
  pair('Собранные свидетельства позволяют остановить план или предать его огласке.','The gathered evidence can stop the plan or expose it to the public.')
 ]
 WORLD_ROLES.forEach((role,i)=>{seed.nodes[role].desc=desc[i];seed.nodes[role].secret=clue[i]})
 const premise=config.worldPrompt.trim().slice(0,240)
 if(premise)seed.nodes.harbor.desc=config.locale==='ru-RU'
  ?{...seed.nodes.harbor.desc,ru:`${seed.nodes.harbor.desc.ru} Ваш мир: «${premise}».`}
  :{...seed.nodes.harbor.desc,en:`${seed.nodes.harbor.desc.en} Your world: “${premise}”.`}
 seed.graph=localWorldGraph(config,seed)
 return seed
}

export async function prepareTableWorld(config:Config,offline:boolean):Promise<WorldSeed>{
 if(offline)return localTableWorld(config)
 const generated=await forge(config)
 // The director explicitly falls back to its local seed when inference is unavailable.
 // Prefer the table's genre vocabulary in that declared local mode.
 return JSON.stringify(generated.seed)===JSON.stringify(offlineWorld(config))?localTableWorld(config):generated.seed
}
