import type {Config} from './contract.ts'
import type {Skill} from '../packages/rules-engine/index.ts'
import {affirmativeIntentText} from './intent-language.ts'

export type ArcText={ru:string,en:string}
const t=(ru:string,en:string):ArcText=>({ru,en})
export type ArcMotive='whale-song'|'mother-voice'|'healer-trial'|'sister-memory'|'missing-brother'|'personal-goal'
export type ArcNodeRole='harbor'|'archive'|'market'|'forge'|'observatory'|'sanctuary'|'spire'
export type PersonalArcContract={
 heroName:string,motive:ArcMotive,personalGoal:ArcText,forbiddenThemes:string[],worldFactBinding:ArcText,
 keyNpcs:{id:string,name:ArcText,role:ArcText}[],clueChain:{id:string,text:ArcText}[],
 alternativePaths:string[],epilogueBranches:{goalAchieved:ArcText,goalCompromised:ArcText,goalFailed:ArcText}
}
export type PersonalArcState={hero_name:string,personal_goal:string,forbidden_themes:string[],goalAchieved:boolean,contract:PersonalArcContract,clues:string[],completedActions:string[],attemptedActions:string[],goal:'open'|'achieved'|'compromised'|'failed',historyPenalty:number}
export type ArcAction={id:string,label:ArcText,detail:ArcText,nodeRole:ArcNodeRole,check?:{skill:Skill,dc:number},cost?:{supplies:number},spell?:'minor-illusion',requires?:'refugees-rescued'}
type ArcStep=ArcAction&{clue?:string,success:ArcText,failure:ArcText,failureClue?:string,successMinutes?:number,failureMinutes?:number,failureThreat?:number,failureHistoryPenalty?:number,goal?:PersonalArcState['goal']}
type ArcDefinition={goal:ArcText,binding:ArcText,npcs:PersonalArcContract['keyNpcs'],clues:PersonalArcContract['clueChain'],steps:ArcStep[],endings:PersonalArcContract['epilogueBranches']}
export type ArcResolution={status:'success'|'fail'|'success_at_cost',delta_hp:number,delta_threat:number,delta_time_min:number,unlocked_clues:string[],consumed_resources:{resource:'supplies',amount:number}[],xp_awarded:number,historyPenalty:number}
export type ArcEvidence={success?:boolean,total?:number,paidSupplies?:number,spellCast?:'minor-illusion',refugeesRescued?:boolean}
const endings=(goalAchieved:ArcText,goalCompromised:ArcText,goalFailed:ArcText)=>({goalAchieved,goalCompromised,goalFailed})
const npc=(id:string,name:ArcText,role:ArcText)=>({id,name,role})
const clue=(id:string,text:ArcText)=>({id,text})
const step=(id:string,nodeRole:ArcNodeRole,label:ArcText,detail:ArcText,success:ArcText,failure:ArcText,extra:Partial<ArcStep>={}):ArcStep=>({id:'arc:'+id,nodeRole,label,detail,success,failure,...extra})
const definitions:Record<ArcMotive,ArcDefinition>={
 'whale-song':{
  goal:t('Вернуть песню небесному киту','Restore the sky whale’s song'),
  binding:t('Наместник перехватывает сеть резонансных буйков, заглушая песню ради грозового заряда.','The governor has seized the resonant buoy network, suppressing the song to harvest storm energy.'),
  npcs:[npc('song-keeper',t('Смотритель верфи','Dockyard keeper'),t('Бывший настройщик песен, знающий сеть буйков','A former song tuner who knows the buoy network'))],
  clues:[clue('network',t('Сеть буйков передаёт заряд наместнику.','The buoy network channels energy to the governor.')),clue('jammer',t('Пеленг указывает на заглушку в цитадели.','The bearing identifies a suppressor inside the citadel.')),clue('manual-code',t('Хранитель знает ручной код отключения.','The guardian knows the manual shutdown code.'))],
  steps:[
   step('song-network','archive',t('Изучить сеть буйков','Trace the buoy network'),t('Найти связь между песней и сбором заряда.','Find how the song is linked to energy harvesting.'),t('Схема раскрывает перехват резонансной сети.','The schematic exposes the resonant network’s interception.'),t('След обрывается; смотритель предлагает проверить камертон.','The trail ends; the keeper suggests checking the tuning fork.'),{check:{skill:'investigation',dc:13},clue:'network'}),
   step('song-tune','observatory',t('Починить камертон','Repair the tuning fork'),t('Чистая нота позволит восстановить песню.','A clear note can restore the song.'),t('Камертон даёт чистую ноту и пеленг заглушки.','The fork produces a clear note and locates the suppressor.'),t('Чистая нота не получилась. Кит отвечает тревожным раскатом; щит трескается, но пеленг заглушки получен.','The clear note fails. The whale answers with an alarmed rumble; the shield cracks, but the suppressor’s bearing is found.'),{check:{skill:'arcana',dc:14},clue:'jammer',failureClue:'jammer',failureThreat:1}),
   step('song-mercy','spire',t('Пощадить хранителя и попросить код','Spare the guardian and ask for the code'),t('Переговоры открывают ручное отключение глушителя.','Negotiation can open a manual shutdown route.'),t('Пощажённый хранитель выдаёт код. Песня возвращается чистой.','The spared guardian shares the code. The song returns uncorrupted.'),t('Хранитель пока не доверяет вам.','The guardian does not yet trust you.'),{check:{skill:'persuasion',dc:14},clue:'manual-code',goal:'achieved'}),
   step('song-release','spire',t('Отключить заглушку по пеленгу','Disable the located suppressor'),t('Восстановить песню, сохранив последствия повреждённой настройки.','Restore the song while preserving the consequences of damaged tuning.'),t('Заглушка отключена. Песня возвращена, но в ней слышен тревожный раскат.','The suppressor is disabled. The song returns with an anxious rumble.'),t('Пеленг заглушки ещё не установлен.','The suppressor’s bearing is not yet known.'),{clue:'jammer',goal:'compromised'})],
  endings:endings(t('Песня небесного кита возвращена чистой; сеть восстанавливает свободное звучание.','The sky whale’s song is restored uncorrupted; the network regains its free voice.'),t('Песня возвращена искажённой. След тревожного раската остаётся в сети.','The song returns distorted. An anxious rumble remains in the network.'),t('Песня кита утрачена; сеть так и не обрела свободного голоса.','The whale’s song is lost; the network never regains its free voice.'))
 },
 'mother-voice':{
  goal:t('Вернуть голос матери в Колодец Эха','Return the mother’s voice to the Echo Well'),
  binding:t('Совет заглушил Колодец Эха кристаллами-поглотителями.','The council has muted the Echo Well with absorbing crystals.'),
  npcs:[npc('blind-lapidary',t('Слепой гранильщик-архивист','Blind lapidary archivist'),t('Хранит тональность голоса матери','Keeps the mother’s vocal tone'))],
  clues:[clue('mother-tone',t('Архивист сохранил тональность матери.','The archivist preserved the mother’s tone.')),clue('tuning-copy',t('Сохранён дубликат камертона.','A duplicate tuning fork is secured.')),clue('resonance-plate',t('Резонансная пластина обходит поглотители.','A resonant plate bypasses the absorbers.'))],
  steps:[
   step('mother-tone','archive',t('Расспросить гранильщика','Ask the lapidary'),t('Найти сохранённую тональность голоса.','Find the preserved vocal tone.'),t('Архивист передаёт сохранённую тональность матери.','The archivist shares the mother’s preserved tone.'),t('Архивист просит сначала помочь беженцам.','The archivist asks you to help the refugees first.'),{check:{skill:'persuasion',dc:13},clue:'mother-tone'}),
   step('mother-align','observatory',t('Настроить кристалл Колодца','Tune the Well’s crystal'),t('Проверка СЛ 14. Неудача не даёт опыта и не завершает настройку.','DC 14 check. Failure awards no experience and does not complete the tuning.'),t('Кристалл настроен. Голос матери снова звучит в Колодце Эха.','The crystal is tuned. The mother’s voice returns to the Echo Well.'),t('Вместо голоса слышен треск. Потеряно 10 минут, угроза выросла; настройка не завершена.','Only crackling is heard. Ten minutes are lost and threat rises; tuning remains incomplete.'),{check:{skill:'arcana',dc:14},clue:'mother-tone',failureMinutes:10,failureThreat:1,goal:'achieved'}),
   step('mother-refugees','sanctuary',t('Получить дубликат от спасённых беженцев','Receive a duplicate from rescued refugees'),t('Восстановить голос в обход настройки.','Restore the voice without tuning.'),t('Беженцы передают дубликат камертона. Голос матери возвращается в Колодец Эха.','The refugees give you a duplicate fork. The mother’s voice returns to the Echo Well.'),t('Помощь беженцам ещё не подтверждена.','Aid to the refugees has not yet been established.'),{requires:'refugees-rescued',clue:'tuning-copy',goal:'achieved'}),
   step('mother-plate','market',t('Выкупить резонансную пластину','Buy a resonant plate'),t('Один пай; сохранить голос в личном кристалле без настройки.','One supply ration; preserve the voice in a personal crystal without tuning.'),t('Пластина куплена. Голос матери сохранён в личном кристалле.','The plate is purchased. The mother’s voice is preserved in a personal crystal.'),t('Обмен не состоялся.','The exchange did not take place.'),{cost:{supplies:1},clue:'resonance-plate',goal:'compromised'})],
  endings:endings(t('Голос матери возвращён в Колодец Эха и снова слышен жителям.','The mother’s voice returns to the Echo Well and can again be heard by its people.'),t('Голос матери сохранён в личном кристалле; Колодец Эха остаётся без него.','The mother’s voice survives in a personal crystal; the Echo Well remains without it.'),t('Голос матери утрачен; в Колодце Эха осталась тишина.','The mother’s voice is lost; silence remains in the Echo Well.'))
 },
 'healer-trial':{
  goal:t('Добиться справедливого суда над целительницей и спасти детей','Secure a just verdict for the healer and save the children'),
  binding:t('Солевая утечка из печати под городом вызвала эпидемию; совет скрыл причину, а целительница нарушила запрет ради детей.','A salt leak from the seal beneath the city caused the epidemic; the council hid its cause, and the healer broke the ban to save the children.'),
  npcs:[npc('healer',t('Целительница под стражей','Detained healer'),t('Обвиняемая, лечившая детей','The accused who treated the children')),npc('apothecary',t('Сера','Sera'),t('Свидетель-аптекарь','Apothecary witness'))],
  clues:[clue('testimony',t('Сера подтверждает лечение детей.','Sera confirms the children’s treatment.')),clue('ledger-lead',t('Узнан путь к амбарной книге.','The route to the storehouse ledger is known.')),clue('ledger',t('Амбарная книга связывает болезнь с утечкой.','The storehouse ledger links the illness to the leak.')),clue('salt-sample',t('Физическая проба доказывает солевую утечку.','A physical sample proves the salt leak.'))],
  steps:[
   step('healer-witness','market',t('Опросить Серу','Question Sera'),t('Установить причину эпидемии и мотив лечения.','Establish the epidemic’s cause and the reason for treatment.'),t('Сера соглашается свидетельствовать в защиту целительницы.','Sera agrees to testify in the healer’s defense.'),t('Сера испугана и уходит под охрану. Угроза растёт, но вы узнаёте о её амбарной книге в скриптории.','Sera is frightened and seeks protection. Threat rises, but you learn about her storehouse ledger in the scriptorium.'),{check:{skill:'persuasion',dc:14},clue:'testimony',failureClue:'ledger-lead',failureThreat:1}),
   step('healer-ledger','archive',t('Проверить амбарную книгу','Examine the storehouse ledger'),t('Независимое документальное подтверждение утечки.','Independent documentary evidence of the leak.'),t('Книга подтверждает скрытую утечку и лечение детей.','The ledger confirms the concealed leak and the children’s treatment.'),t('Записи повреждены; остаётся путь к физической пробе.','The records are damaged; collecting a physical sample remains possible.'),{check:{skill:'investigation',dc:13},clue:'ledger'}),
   step('healer-sample','forge',t('Взять пробу под городом','Collect a sample beneath the city'),t('Предъявить вещественное доказательство вместо показаний.','Present physical evidence instead of testimony.'),t('Проба взята. Солевая утечка доказана независимо от свидетелей.','The sample is collected. The salt leak is established independently of witnesses.'),t('Пробу пока не удалось взять.','The sample could not yet be collected.'),{check:{skill:'investigation',dc:13},clue:'salt-sample'}),
   step('healer-acquit','spire',t('Предъявить доказательства на суде','Present the evidence at trial'),t('Требовать оправдания и помощи детям.','Demand acquittal and aid for the children.'),t('Целительница оправдана. Дети получают лечение.','The healer is acquitted. The children receive treatment.'),t('Для оправдания нужны доказательства.','Acquittal requires evidence.'),{goal:'achieved'}),
   step('healer-exile','spire',t('Добиться изгнания вместо казни','Seek exile instead of execution'),t('Спасти обвиняемую ценой разлуки с городом.','Save the accused at the cost of exile.'),t('Казнь отменена, но целительница изгнана. Спасённые дети остаются живы.','The execution is canceled, but the healer is exiled. The rescued children survive.'),t('Суд ещё не состоялся.','The trial has not yet taken place.'),{goal:'compromised'})],
  endings:endings(t('Суд оправдал целительницу. Причина эпидемии раскрыта; спасённые дети получают дальнейшую помощь.','The court acquits the healer. The epidemic’s cause is exposed; the rescued children receive continued care.'),t('Суд изгнал целительницу. Спасённые дети живы, но город потерял своего защитника.','The court exiles the healer. The rescued children live, but the city loses their protector.'),t('Суд приговорил целительницу к казни. Без её помощи дети остаются под угрозой эпидемии.','The court condemns the healer to execution. Without her help, the children remain threatened by the epidemic.'))
 },
 'sister-memory':{
  goal:t('Вернуть сестру и сохранить её память','Recover the sister and preserve her memory'),
  binding:t('Узел памяти сестры вплетён в центральный канат живого моста как плата за равновесие города.','The sister’s memory node is woven into the living bridge’s central rope as payment for the city’s balance.'),
  npcs:[npc('bridge-weaver',t('Страж-ткач','Guardian weaver'),t('Охраняет живой мост и узлы памяти','Guards the living bridge and its memory nodes'))],
  clues:[clue('sister-thread',t('Нить сестры найдена в центральном канате.','The sister’s thread is located in the central rope.')),clue('sister-pattern',t('Мост узнал родной узор сестры.','The bridge recognizes the sister’s familiar pattern.')),clue('lower-rope',t('Нижний технический канат ведёт к узлу.','The lower maintenance rope leads to the node.'))],
  steps:[
   step('sister-bargain','market',t('Торговаться с живым мостом','Bargain with the living bridge'),t('СЛ 14; неудача требует дорогой памяти, а не чужой сюжетной ветки.','DC 14; failure demands a costly memory rather than an unrelated story branch.'),t('Мост освобождает нить сестры без платы памятью.','The bridge releases the sister’s thread without a memory payment.'),t('Мост отказывает. Он требует дорогую личную память; воспоминания истории слабеют на 1.','The bridge refuses. It demands a costly personal memory; recall of history weakens by 1.'),{check:{skill:'persuasion',dc:14},clue:'sister-thread',failureHistoryPenalty:1,goal:'achieved'}),
   step('sister-pattern','observatory',t('Воспроизвести узор сестры','Reproduce the sister’s pattern'),t('Настоящее применение доступного эффекта Малой иллюзии, с его действием и ограничениями.','Requires an actual available Minor Illusion cast, with its action and restrictions.'),t('Мост узнаёт родной узор. Сестра освобождена вместе с памятью.','The bridge recognizes the familiar pattern. The sister is freed with her memory intact.'),t('Эффект не был применён.','The effect was not cast.'),{spell:'minor-illusion',clue:'sister-pattern',goal:'achieved'}),
   step('sister-rope','forge',t('Пройти по нижнему канату','Cross the lower maintenance rope'),t('Путь под дождём лжи в обход торга.','A route through the rain of lies that bypasses bargaining.'),t('Технический канат приводит к узлу. Сестра возвращается, но часть памяти остаётся ценой равновесия.','The maintenance rope reaches the node. The sister returns, but part of the memory remains as the price of balance.'),t('Дождь лжи скрывает опоры. Угроза растёт, путь остаётся открытым для другого решения.','The rain of lies obscures the supports. Threat rises; other solutions remain open.'),{check:{skill:'acrobatics',dc:14},clue:'lower-rope',failureThreat:1,goal:'compromised'})],
  endings:endings(t('Сестра возвращена, её память сохранена; мост больше не удерживает родную нить.','The sister returns with her memory intact; the bridge no longer holds her thread.'),t('Сестра возвращена ценой части памяти. История помнит, чем оплачено равновесие.','The sister returns at the cost of part of her memory. The story records the price of balance.'),t('Сестра осталась в узле живого моста; её память не удалось освободить.','The sister remains in the living bridge’s node; her memory could not be freed.'))
 },
 'missing-brother':{
  goal:t('Найти брата и доказать, кто заблокировал шлюз','Find the brother and prove who blocked the airlock'),
  binding:t('Оператор шлюза запер сектор, скрывая хищение резервного кислорода; брат сохранил лог перекачки.','The airlock operator sealed the sector to conceal theft of reserve oxygen; the brother saved the transfer log.'),
  npcs:[npc('sera',t('Сера','Sera'),t('Архивист, знающий об оплате логов братом','Archivist who knows the brother paid for the logs')),npc('dispatcher',t('Диспетчер «Паутины»','Web dispatcher'),t('Хранит сведения о смене шлюза','Keeps the airlock shift records')),npc('operator',t('Оператор смены 7','Shift 7 operator'),t('Скрыл хищение кислорода блокировкой сектора','Concealed oxygen theft by sealing the sector'))],
  clues:[clue('transfer-log',t('Лог перекачки связывает оператора смены 7 с закрытым сектором.','The transfer log links the Shift 7 operator to the sealed sector.')),clue('telemetry',t('Телеметрия фиксирует время закрытия и ID смены 7.','Telemetry records the closure time and Shift 7 ID.')),clue('testimony',t('Свидетели называют оператора смены 7 заказчиком блокировки.','Witnesses identify the Shift 7 operator as the person who ordered the blockade.')),clue('receipt',t('Дубликат квитанции доказывает перекачку оператором смены 7.','A duplicate receipt proves the Shift 7 operator’s transfer.'))],
  steps:[
   step('brother-lock','archive',t('Вскрыть контейнер отмычкой','Pick the container lock'),t('СЛ 15; неудача оставляет контейнер закрытым.','DC 15; failure leaves the container closed.'),t('Контейнер открыт. Лог указывает на оператора смены 7 и сектор брата.','The container opens. The log identifies the Shift 7 operator and the brother’s sector.'),t('Контейнер закрыт. Потеряно 10 минут, шум повысил угрозу. Другие улики доступны.','The container remains closed. Ten minutes are lost and noise raises threat. Other evidence remains available.'),{check:{skill:'sleightOfHand',dc:15},clue:'transfer-log',failureMinutes:10,failureThreat:1,goal:'achieved'}),
   step('brother-force','archive',t('Силой вскрыть контейнер','Force the container open'),t('СЛ 15; независимая попытка, не блокирующая другие улики.','DC 15; an independent attempt that does not block other evidence.'),t('Контейнер вскрыт. Найдены лог и координаты сектора брата.','The container is forced open. The log and the brother’s sector coordinates are found.'),t('Контейнер не поддался. Потеряно 10 минут, шум повысил угрозу. Другие улики доступны.','The container resists. Ten minutes are lost and noise raises threat. Other evidence remains available.'),{check:{skill:'athletics',dc:15},clue:'transfer-log',failureMinutes:10,failureThreat:1,goal:'achieved'}),
   step('brother-telemetry','observatory',t('Прочитать телеметрию шлюза','Read the airlock telemetry'),t('СЛ 13: остаточное время закрытия и ID смены.','DC 13: residual closure timestamp and shift ID.'),t('Телеметрия доказывает приказ оператора смены 7. Сектор брата найден и открыт.','Telemetry proves the Shift 7 operator’s order. The brother’s sector is located and opened.'),t('Остаточный лог не прочитан; свидетель и техник остаются доступными.','The residual log is unreadable; the witness and technician remain available.'),{check:{skill:'investigation',dc:13},clue:'telemetry',goal:'achieved'}),
   step('brother-witness','market',t('Сопоставить показания об оплате логов','Cross-examine the witnesses about the log payment'),t('СЛ 14: Сера или диспетчер подтверждают заказчика блокировки.','DC 14: Sera or the dispatcher identifies who ordered the blockade.'),t('Свидетель подтверждает оплату логов и называет оператора смены 7. Брат освобождён.','The witness confirms payment for the logs and names the Shift 7 operator. The brother is freed.'),t('Свидетель молчит; телеметрия и обмен с техником остаются доступны.','The witness stays silent; telemetry and a trade with the technician remain available.'),{check:{skill:'persuasion',dc:14},clue:'testimony',goal:'achieved'}),
   step('brother-witness-intimidation','market',t('Потребовать показания о блокировке','Demand testimony about the blockade'),t('СЛ 14, Запугивание: сопоставить оплату логов с приказом закрыть сектор.','DC 14, Intimidation: connect the log payment to the order sealing the sector.'),t('Свидетель называет оператора смены 7. Брат освобождён.','The witness identifies the Shift 7 operator. The brother is freed.'),t('Свидетель не поддался давлению; другие улики доступны.','The witness resists pressure; other evidence remains available.'),{check:{skill:'intimidation',dc:14},clue:'testimony',goal:'achieved'}),
   step('brother-witness-insight','market',t('Сопоставить оговорки свидетеля','Read the witness’s inconsistencies'),t('СЛ 14, Проницательность: установить заказчика по рассказу об оплате логов.','DC 14, Insight: identify the person responsible from the account of payment for the logs.'),t('Несостыковки доказывают приказ оператора смены 7. Брат найден и освобождён.','The inconsistencies establish the Shift 7 operator’s order. The brother is found and freed.'),t('Оговорки не раскрыли заказчика; другие улики доступны.','The inconsistencies do not identify the person responsible; other evidence remains available.'),{check:{skill:'insight',dc:14},clue:'testimony',goal:'achieved'}),
   step('brother-receipt','forge',t('Обменять пай на квитанцию техника','Trade a ration for the technician’s receipt'),t('Один кислородный пай или услуга; проверка взлома не нужна.','One oxygen ration or service; no lock check required.'),t('Техник передаёт дубликат квитанции: оператор смены 7. Брат найден живым в закрытом секторе.','The technician provides the duplicate receipt: the Shift 7 operator. The brother is found alive in the sealed sector.'),t('Техник ждёт обещанного обмена.','The technician awaits the promised exchange.'),{cost:{supplies:1},clue:'receipt',goal:'achieved'}),
   step('brother-service','forge',t('Обслужить фильтры в обмен на квитанцию','Service the filters in exchange for the receipt'),t('Услуга технику занимает 10 минут; кислородный пай и взлом не нужны.','Ten minutes of filter maintenance for the technician; no oxygen ration or lock check required.'),t('Фильтры обслужены. Техник передаёт квитанцию оператора смены 7; брат найден живым.','The filters are serviced. The technician provides the Shift 7 operator’s receipt; the brother is found alive.'),t('Услуга не выполнена.','The service was not performed.'),{successMinutes:10,clue:'receipt',goal:'achieved'})],
  endings:endings(t('Доказано: блокировку заказал оператор смены 7, скрывая хищение кислорода. Брат найден живым и освобождён.','Proven: the Shift 7 operator ordered the blockade to conceal oxygen theft. The brother is found alive and freed.'),t('Брат найден, но доказательства хищения неполны; оператор шлюза избежал открытого суда.','The brother is found, but evidence of the theft is incomplete; the airlock operator escapes a public trial.'),t('Имя оператора шлюза не доказано. Брат остался в запертом секторе.','The airlock operator’s identity remains unproven. The brother remains in the sealed sector.'))
 },
 'personal-goal':{
  goal:t('Осуществить личный замысел','Fulfill the personal goal'),binding:t('Личная цель связана с причиной текущего конфликта мира.','The personal goal is tied to the cause of the world’s current conflict.'),
  npcs:[npc('goal-witness',t('Свидетель','Witness'),t('Знает обстоятельства личной цели','Knows the circumstances of the personal goal'))],
  clues:[clue('goal-evidence',t('Найдено доказательство, связанное с личной целью.','Evidence tied to the personal goal is found.')),clue('goal-witness',t('Получено независимое свидетельство.','Independent testimony is secured.')),clue('goal-route',t('Получен обходной путь к цели.','An alternative route to the goal is secured.'))],
  steps:[
   step('goal-investigate','archive',t('Найти след к своей цели','Investigate the personal lead'),t('Исследовать связь личного замысла с конфликтом.','Investigate how the personal goal relates to the conflict.'),t('Доказательство открывает путь к вашей цели.','The evidence opens a route to your goal.'),t('След не подтверждён; переговоры и обмен остаются доступны.','The lead is unconfirmed; negotiation and trade remain available.'),{check:{skill:'investigation',dc:13},clue:'goal-evidence'}),
   step('goal-social','market',t('Заручиться свидетельством','Secure testimony'),t('Установить личную связь через переговоры.','Establish the personal connection through negotiation.'),t('Свидетель подтверждает путь к вашей цели.','The witness confirms a route to your goal.'),t('Доверие пока не установлено.','Trust has not yet been established.'),{check:{skill:'persuasion',dc:14},clue:'goal-witness'}),
   step('goal-trade','forge',t('Получить обходной путь обменом','Trade for an alternative route'),t('Обменять один пай на помощь без проверки.','Exchange one supply ration for help without a check.'),t('Договор открывает путь к вашей цели.','The agreement opens a route to your goal.'),t('Условия обмена ещё не выполнены.','The trade’s terms have not been met.'),{cost:{supplies:1},clue:'goal-route'}),
   step('goal-conclude','spire',t('Завершить личный замысел','Complete the personal goal'),t('Использовать полученную улику для личной развязки.','Use the acquired evidence to reach a personal resolution.'),t('Найденный путь приводит к исполнению личного замысла.','The discovered route fulfills the personal goal.'),t('Для развязки нужен подтверждённый след.','A confirmed lead is needed before resolution.'),{goal:'achieved'})],
  endings:endings(t('Личный замысел осуществлён; найденные свидетельства изменили вашу судьбу.','The personal goal is fulfilled; the evidence you found changes your fate.'),t('Цель достигнута частично, ценой незавершённого обещания.','The goal is partly achieved at the cost of an unfinished promise.'),t('Личный замысел остался незавершённым.','The personal goal remains unfinished.'))
 }
}

// Match story motives only. The hero's name is deliberately not part of inference.
export function inferArcMotive(text:string):ArcMotive{
 const positive=affirmativeIntentText(text).toLowerCase().replace(/ё/g,'е')
 if(/(?:брат|brother)/u.test(positive)&&/(?:пропа|исчез|разыск|шлюз|станци|кислород|missing|disappear|vanish|airlock|station|oxygen)/u.test(positive))return 'missing-brother'
 if(/(?:сестр|sister)/u.test(positive)&&/(?:памят|воспоминан|нить|мост|memor|thread|bridge)/u.test(positive))return 'sister-memory'
 if(/(?:целител|лекар|врач|healer|physician|medic)/u.test(positive)&&/(?:суд|казн|испыта|обвин|оправд|trial|court|execut|accus|acquit)/u.test(positive))return 'healer-trial'
 if(/(?:матер|мать|мам|mother)/u.test(positive)&&/(?:голос|эхо|voice|echo)/u.test(positive))return 'mother-voice'
 if(/(?:кит|whale)/u.test(positive)&&/(?:песн|пени|напев|мелоди|парус|гром|song|sing|sail|thunder)/u.test(positive))return 'whale-song'
 return 'personal-goal'
}
function personalGoalInPrompt(prompt:string):string|undefined{
 const goal=/^(?:(?:я\s+)?(?:хочу\s+|намерен[а]?\s+|должен[а]?\s+)?(?:вернуть|спасти|найти|добиться|разыскать|освободить|защитить|отомстить|исцелить|стать|научиться)|(?:я\s+)?ищу|(?:i\s+(?:(?:want|need)\s+to\s+|intend\s+to\s+|must\s+|will\s+)?)?(?:find|restore|recover|save|seek|rescue|avenge|protect|reunite|become|learn)\b|i\s+want\s+my\s+.+\s+back\b)/iu
 return prompt.split(/[.!?\n]/u).map(affirmativeIntentText).map(s=>s.trim()).find(s=>goal.test(s))
}
export function createPersonalArc(config:Pick<Config,'heroName'|'worldPrompt'|'playerConcept'|'lines'|'locale'|'worldRoster'>):PersonalArcState{
 const motive=inferArcMotive([config.worldPrompt,config.playerConcept].filter(Boolean).join('. ')),definition=definitions[motive]
 const contract:PersonalArcContract={heroName:config.heroName,motive,personalGoal:structuredClone(definition.goal),forbiddenThemes:[...new Set([...config.lines.split(/[,;\n]+/u).map(x=>x.trim()).filter(Boolean),...(config.worldRoster?.ontology.tabooLexicon||[])])],worldFactBinding:structuredClone(definition.binding),keyNpcs:structuredClone(definition.npcs),clueChain:structuredClone(definition.clues),alternativePaths:definition.steps.map(s=>s.id),epilogueBranches:structuredClone(definition.endings)}
 // A request for a world or campaign is not a hero goal. Look for an
 // affirmative goal action; the explicit character concept retains priority.
 const personalConcept=config.playerConcept?.trim()||personalGoalInPrompt(config.worldPrompt)
 if(motive==='personal-goal'&&personalConcept){
  // Preserve the player's own wording only in its language; the other locale keeps
  // the authored goal label instead of pretending an untranslated phrase is English.
  if(/[а-яё]/iu.test(personalConcept)&&!/[a-z]/iu.test(personalConcept))contract.personalGoal.ru=personalConcept
  else if(/[a-z]/iu.test(personalConcept)&&!/[а-яё]/iu.test(personalConcept))contract.personalGoal.en=personalConcept
 }
 return {hero_name:config.heroName,personal_goal:contract.personalGoal[config.locale==='ru-RU'?'ru':'en'],forbidden_themes:[...contract.forbiddenThemes],goalAchieved:false,contract,clues:[],completedActions:[],attemptedActions:[],goal:'open',historyPenalty:0}
}
function definitionFor(state:PersonalArcState){const definition=definitions[state.contract.motive];if(!definition)throw new RangeError('Unknown personal arc motive');return definition}
function offered(state:PersonalArcState,entry:ArcStep){
 if(state.attemptedActions.includes(entry.id)||state.goal!=='open')return false
 if(entry.id==='arc:song-release')return state.clues.includes('jammer')
 if(entry.id==='arc:healer-acquit')return state.clues.some(c=>['testimony','ledger','salt-sample'].includes(c))
 if(entry.id==='arc:goal-conclude')return state.clues.length>0
 return true
}
export function personalArcActions(state:PersonalArcState,nodeRole?:string):ArcAction[]{return definitionFor(state).steps.filter(s=>offered(state,s)&&(!nodeRole||s.nodeRole===nodeRole)).map(({id,label,detail,nodeRole,check,cost,spell,requires})=>({id,label:structuredClone(label),detail:structuredClone(detail),nodeRole,...(check?{check:{...check}}:{}),...(cost?{cost:{...cost}}:{}),...(spell?{spell}:{}),...(requires?{requires}:{})}))}
export function resolvePersonalArc(state:PersonalArcState,actionId:string,evidence:ArcEvidence={}):{state:PersonalArcState,resolution:ArcResolution,narration:ArcText}{
 const entry=definitionFor(state).steps.find(s=>s.id===actionId)
 if(!entry||!offered(state,entry))throw new RangeError('Personal arc action unavailable: '+actionId)
 if(entry.check&&typeof evidence.success!=='boolean')throw new TypeError('Authoritative check result required')
 if(entry.check&&evidence.total!==undefined&&evidence.success!==(evidence.total>=entry.check.dc))throw new RangeError('Check result contradicts total and DC')
 if(entry.cost&&evidence.paidSupplies!==entry.cost.supplies)throw new RangeError('Confirmed resource payment required')
 if(entry.spell&&evidence.spellCast!==entry.spell)throw new RangeError('Confirmed spell cast required')
 if(entry.requires==='refugees-rescued'&&evidence.refugeesRescued!==true)throw new RangeError('Confirmed refugee rescue required')
 const success=entry.check?evidence.success!:true,next=structuredClone(state)
 next.attemptedActions.push(entry.id)
 if(success){next.completedActions.push(entry.id);if(entry.goal)next.goal=entry.id==='arc:song-release'&&state.completedActions.includes('arc:song-tune')?'achieved':entry.goal;next.goalAchieved=next.goal==='achieved'}
 const clueId=success?entry.clue:entry.failureClue,unlocked=clueId&&!next.clues.includes(clueId)?[clueId]:[]
 next.clues.push(...unlocked)
 const historyPenalty=success?0:entry.failureHistoryPenalty||0;next.historyPenalty+=historyPenalty
 return{state:next,resolution:{status:success?entry.cost?'success_at_cost':'success':'fail',delta_hp:0,delta_threat:success?0:entry.failureThreat||0,delta_time_min:success?entry.successMinutes||0:entry.failureMinutes||0,unlocked_clues:unlocked,consumed_resources:success&&entry.cost?[{resource:'supplies',amount:entry.cost.supplies}]:[],xp_awarded:0,historyPenalty},narration:structuredClone(success?entry.success:entry.failure)}
}
export function personalArcEpilogue(state:PersonalArcState,{victory,guardianSpared}:{victory:boolean,guardianSpared?:boolean}):ArcText{
 const key=state.goal==='achieved'?'goalAchieved':state.goal==='compromised'?'goalCompromised':'goalFailed'
 const text=structuredClone(state.contract.epilogueBranches[key])
 if(state.contract.motive==='personal-goal'){text.ru=`${state.contract.personalGoal.ru}. ${text.ru}`;text.en=`${state.contract.personalGoal.en}. ${text.en}`}
 if(state.contract.motive==='whale-song'){
  const fate=(guardianSpared??state.completedActions.includes('arc:song-mercy'))?t('Хранитель пощажён.','The guardian is spared.'):t('Хранитель не был пощажён.','The guardian was not spared.')
  text.ru+=' '+fate.ru;text.en+=' '+fate.en
 }
 if(!victory){text.ru+=' Герой не пережил завершение общего конфликта.';text.en+=' The hero did not survive the conclusion of the wider conflict.'}
 return text
}

export type ArcEvent='align_failed'|'align_succeeded'|'lockpick_failed'|'force_failed'|'lock_opened'|'counterweight_moved'
// Existing object mechanics own time, threat and XP; this observer only updates story evidence.
export function noteArcEvent(state:PersonalArcState,event:ArcEvent):PersonalArcState{
 const next=structuredClone(state),motive=next.contract.motive
 const add=(list:string[],value:string)=>{if(!list.includes(value))list.push(value)}
 if(motive==='mother-voice'&&(event==='align_failed'||event==='align_succeeded')){
  add(next.attemptedActions,'arc:mother-align')
  if(event==='align_succeeded'){add(next.completedActions,'arc:mother-align');add(next.clues,'mother-tone');next.goal='achieved'}
 }
 if(motive==='whale-song'&&(event==='align_failed'||event==='align_succeeded')){
  add(next.attemptedActions,'arc:song-tune');add(next.clues,'jammer')
  if(event==='align_succeeded')add(next.completedActions,'arc:song-tune')
 }
 if(motive==='missing-brother'){
  if(event==='lockpick_failed')add(next.attemptedActions,'arc:brother-lock')
  if(event==='force_failed')add(next.attemptedActions,'arc:brother-force')
  if(event==='lock_opened'){add(next.clues,'transfer-log');add(next.completedActions,'arc:brother-lock-opened');next.goal='achieved'}
 }
 next.goalAchieved=next.goal==='achieved'
 return next
}
