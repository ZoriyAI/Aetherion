// Complete isolated provider fixture and visible onboarding for the ending verifier.
// Never imported by production. No endpoint replacement or hidden UI controls.
import assert from 'node:assert/strict';
import {partySize} from './verify-character-controls.mjs';
import {classes} from '../../../pilot-v2/mobile-shell/src/browser/campaign-words.mjs';
import {vocabulary} from '../../../pilot-v2/mobile-shell/src/browser/campaign-world-terms.mjs';
import {classGuide} from '../../../pilot-v2/mobile-shell/src/browser/campaign-class-guide.mjs';
const englishAppearances={
  ATHLETICS:'Boots press against the wet harbour stones.',
  ACROBATICS:'A balanced step follows the swaying ferry rail.',
  SLEIGHT_OF_HAND:'Fingers curl beneath the salt stained sleeve.',
  STEALTH:'Soft soles settle between the creaking dock boards.',
  ARCANA:'A tracing finger follows the old chalk sigil.',
  HISTORY:'A quiet voice compares the dates on harbour seals.',
  INVESTIGATION:'The lamp moves slowly over the broken latch.',
  NATURE:'Eyes compare the reed tips with the river current.',
  RELIGION:'Lips shape the local prayer beside a worn carving.',
  ANIMAL_HANDLING:'A lowered hand waits near the mule muzzle.',
  INSIGHT:'A steady gaze follows pauses in the ferryman speech.',
  MEDICINE:'Clean fingers gently check the edge of a bandage.',
  PERCEPTION:'The listener turns toward a scrape beneath the quay.',
  SURVIVAL:'A stick parts damp reeds around a faint footprint.',
  DECEPTION:'A measured voice holds the rhythm of the dockside tale.',
  INTIMIDATION:'A lowered tone cuts through the noise of the market.',
  PERFORMANCE:'A reed pipe carries a tune above the mooring ropes.',
  PERSUASION:'An open palm accompanies a patient offer by the ferry.',
  'spell:ray-of-frost':'A cold ray trails rime above the damp harbour stones.',
  'spell:shocking-grasp':'Electric sparks gather at the palm beside the woven cuff.',
  RECKLESS_ATTACK:'An open stance leaves the raised arm unguarded.',
  MARTIAL_ARTS:'A bare palm turns beside the salt stained sleeve.',
  FLURRY_OF_BLOWS:'Quick unarmed motions follow the sway of the ferry.',
  RAGE:'A fierce breath shakes the collar above the shoulders.',
  'spell:fire-bolt':'An ember streak hisses through the damp harbour air.',
  'spell:eldritch-blast':'A pale force beam hums beside the outstretched wrist.',
  'spell:poison-spray':'A thin venom mist curls beyond the fingertips.',
  'spell:sacred-flame':'White radiance gathers like dawn above river mist.',
  'spell:magic-missile':'Separate force darts shimmer like beads upon a cord.',
  'spell:healing-word':'A clear healing call rises over the harbour bells.',
  'spell:cure-wounds':'The touching palm glimmers with a soft green sheen.',
  'spell:hellish-rebuke':'A sharp reply sends curling embers toward the assailant.',
  ACOLYTE:'A river shrine cord hangs beside a polished prayer bead.',
  CRIMINAL:'A concealed seam holds the slender tools of dockside work.',
  SAGE:'Weathered notes carry ink marks from the tide library.',
  SOLDIER:'A repaired uniform bears the faded harbour watch stitch.',
  SECOND_WIND:'A deep breath lifts the damp collar against the neck.',
  SNEAK_ATTACK:'A small wrist turn follows a gap beside the guard.',
  BARDIC_INSPIRATION:'A brief encouraging refrain rings above the busy landing.',
  LAY_ON_HANDS:'The offered hand bears a steady pearl coloured glow.',
  BREASTPLATE:'A curved chest shell reflects the lantern near its straps.',
  CHAIN_MAIL:'Heavy iron links rustle beneath the salt stained cloak.',
  CHAIN_SHIRT:'Fine linked sleeves whisper under a short wool coat.',
  HALF_PLATE:'Jointed shoulder shells rock above the dark chain skirt.',
  HIDE:'Thick hide panels bend around the stitched leather bindings.',
  LEATHER:'Waxed leather flexes quietly at the turned elbow.',
  PADDED:'Quilted cloth folds softly beneath a rough woven belt.',
  PLATE:'Fitted metal knees click as the polished plates shift.',
  RING_MAIL:'Broad sewn rings tug against the heavy river cloth.',
  SCALE_MAIL:'Overlapping iron scales rattle along the bent waist.',
  SPLINT:'Long metal strips follow the curve of the braced shin.',
  STUDDED_LEATHER:'Small rivet heads catch light above the supple seams.',
  shield:'The strapped wooden face rises with a scrape of the rim.',
  'weapon:battleaxe':'A broad edged axe turns beside the rope wrapped grip.',
  'weapon:club':'A knotted branch swings with a dull wooden rush.',
  'weapon:dagger':'A narrow knife slips clear of its waxed dockside sheath.',
  'weapon:flail':'An iron head circles with the clatter of a short chain.',
  'weapon:glaive':'A curved pole blade sweeps above the wet boards.',
  'weapon:greataxe':'The wide axe head draws a low arc through the fog.',
  'weapon:greatclub':'A heavy driftwood trunk shifts between both hands.',
  'weapon:greatsword':'The long double edge rings against its brass throat.',
  'weapon:halberd':'Hook and axe blade turn atop a weathered shaft.',
  'weapon:handaxe':'A compact wedge tilts above the tightly bound handle.',
  'weapon:javelin':'The light throwing shaft sways behind a lifted shoulder.',
  'weapon:lance':'A long mounted point dips beside the saddle guard.',
  'weapon:light-hammer':'A little iron hammer whistles beyond the bent elbow.',
  'weapon:longsword':'The straight blade slides past a salt darkened crossguard.',
  'weapon:mace':'A flanged metal crown turns over the leather wrist loop.',
  'weapon:maul':'The heavy square head pulls through a broad shoulder swing.',
  'weapon:morningstar':'A studded iron ball glints beyond the close grip.',
  'weapon:pike':'A slender steel point trembles along the extended pole.',
  'weapon:quarterstaff':'A smooth wooden staff taps the harbour paving stones.',
  'weapon:rapier':'A fine thrusting blade follows the turn of a basket hilt.',
  'weapon:scimitar':'The curved edge traces a bright crescent beneath the lantern.',
  'weapon:shortsword':'A short straight blade rests across the forward wrist.',
  'weapon:sickle':'The hooked harvesting edge swishes beside a woven cuff.',
  'weapon:spear':'A leaf shaped spearhead tilts with the ash shaft.',
  'weapon:trident':'Parallel prongs flash as the fishing haft rotates.',
  'weapon:war-pick':'A pointed iron beak rises against the river haze.',
  'weapon:warhammer':'The flat striking face turns beside a narrow rear spike.',
  'weapon:whip':'A braided lash uncoils with a sharp crack over the quay.',
};
const russianAppearances={
 ATHLETICS:'Сапоги упираются в мокрые камни у тяжёлого каната.',
 ACROBATICS:'Лёгкий шаг следует за качающимися перилами переправы.',
 SLEIGHT_OF_HAND:'Пальцы скрываются под просоленным краем рукава.',
 STEALTH:'Мягкие подошвы осторожно обходят скрипящие доски причала.',
 ARCANA:'Палец обводит старый меловой знак на дверях маяка.',
 HISTORY:'Тихий голос сопоставляет даты на печатях гавани.',
 INVESTIGATION:'Лампа медленно движется вдоль сломанной щеколды.',
 NATURE:'Взгляд сравнивает верхушки камышей с течением реки.',
 RELIGION:'Губы складывают местную молитву перед потёртой резьбой.',
 ANIMAL_HANDLING:'Опущенная ладонь замирает рядом с мордой мула.',
 INSIGHT:'Спокойный взгляд следит за паузами в речи паромщика.',
 MEDICINE:'Чистые пальцы осторожно касаются края мокрой повязки.',
 PERCEPTION:'Слушающий поворачивается к шороху под настилом пристани.',
 SURVIVAL:'Палка раздвигает влажный камыш вокруг слабого следа.',
 DECEPTION:'Ровный голос удерживает размеренный ритм портовой байки.',
 INTIMIDATION:'Низкий голос прорезает шум прибрежного рынка.',
 PERFORMANCE:'Камышовая дудка звучит над натянутыми швартовами.',
 PERSUASION:'Открытая ладонь сопровождает спокойное предложение у переправы.',
 'spell:ray-of-frost':'Морозный луч тянется над мокрыми камнями причала.',
 'spell:shocking-grasp':'Электрические искры собираются на ладони возле льняной манжеты.',
 RECKLESS_ATTACK:'Открытая стойка оставляет поднятую руку без защиты.',
 MARTIAL_ARTS:'Голая ладонь поворачивается возле просоленного края рукава.',
 FLURRY_OF_BLOWS:'Быстрые безоружные движения следуют качанию паромного настила.',
 RAGE:'Резкий выдох встряхивает воротник над напряжёнными плечами.',
 'spell:fire-bolt':'Огненная искра с шипением рассекает влажный воздух гавани.',
 'spell:eldritch-blast':'Бледный луч силы гудит возле вытянутого запястья.',
 'spell:poison-spray':'Тонкий ядовитый туман клубится за кончиками пальцев.',
 'spell:sacred-flame':'Белое священное сияние собирается над речным туманом.',
 'spell:magic-missile':'Отдельные светящиеся стрелы силы мерцают над ладонью.',
 'spell:healing-word':'Ясный исцеляющий возглас поднимается над портовыми колоколами.',
 'spell:cure-wounds':'Касающаяся ладонь мерцает мягким зелёным светом.',
 'spell:hellish-rebuke':'В ответ на удар искры и языки пламени устремляются к нападающему.',
 ACOLYTE:'Шнур речного святилища висит возле полированной бусины.',
 CRIMINAL:'Потайной шов скрывает тонкие инструменты портового ремесла.',
 SAGE:'Потрёпанные записи несут чернильные отметки приливной библиотеки.',
 SOLDIER:'На зашитой форме виднеется выцветший знак портовой стражи.',
 SECOND_WIND:'Глубокий вдох приподнимает влажный воротник над шеей.',
 SNEAK_ATTACK:'Небольшой поворот кисти следует за просветом возле защиты.',
 BARDIC_INSPIRATION:'Короткий ободряющий напев разносится над шумной пристанью.',
 LAY_ON_HANDS:'Протянутая рука светится ровным жемчужным сиянием.',
 BREASTPLATE:'Выпуклая нагрудная пластина отражает фонарь возле ремней.',
 CHAIN_MAIL:'Тяжёлые железные кольца шуршат под просоленным плащом.',
 CHAIN_SHIRT:'Тонкие кольчатые рукава шелестят под короткой шерстяной курткой.',
 HALF_PLATE:'Подвижные наплечники покачиваются над тёмной кольчатой юбкой.',
 HIDE:'Плотные кожаные панели сгибаются вокруг прошитых креплений.',
 LEATHER:'Вощёная кожа тихо гнётся возле повёрнутого локтя.',
 PADDED:'Стёганая ткань мягко складывается под грубым плетёным поясом.',
 PLATE:'Подогнанные наколенники щёлкают при движении полированных пластин.',
 RING_MAIL:'Широкие нашитые кольца оттягивают тяжёлую речную ткань.',
 SCALE_MAIL:'Железные чешуйки позвякивают на сгибающемся поясе.',
 SPLINT:'Длинные металлические полосы повторяют изгиб укреплённой голени.',
 STUDDED_LEATHER:'Маленькие заклёпки ловят свет над гибкими швами.',
 shield:'Деревянная поверхность поднимается со скрипом обода.',
 'weapon:battleaxe':'Широкое лезвие топора поворачивается над обмотанной рукоятью.',
 'weapon:club':'Суковатая ветка движется с глухим деревянным шумом.',
 'weapon:dagger':'Узкий нож скользит из вощёных портовых ножен.',
 'weapon:flail':'Железная головка кружится со звоном короткой цепи.',
 'weapon:glaive':'Изогнутое древковое лезвие проходит над мокрыми досками.',
 'weapon:greataxe':'Широкая головка секиры описывает низкую дугу в тумане.',
 'weapon:greatclub':'Тяжёлый плавучий ствол перемещается между обеими руками.',
 'weapon:greatsword':'Длинное двойное лезвие звенит о латунную горловину.',
 'weapon:halberd':'Крюк и лезвие топора поворачиваются над потёртым древком.',
 'weapon:handaxe':'Короткий клин наклоняется над туго обмотанной ручкой.',
 'weapon:javelin':'Лёгкое метательное древко покачивается за поднятым плечом.',
 'weapon:lance':'Длинное конное остриё опускается возле седельной гарды.',
 'weapon:light-hammer':'Маленький железный молот свистит за согнутым локтем.',
 'weapon:longsword':'Прямое лезвие проходит мимо потемневшего от соли перекрестья.',
 'weapon:mace':'Ребристое металлическое навершие поворачивается над кожаной петлёй.',
 'weapon:maul':'Тяжёлая квадратная головка следует за широким размахом плеч.',
 'weapon:morningstar':'Шипастый железный шар поблёскивает за крепким хватом.',
 'weapon:pike':'Тонкое стальное остриё дрожит на вытянутом древке.',
 'weapon:quarterstaff':'Гладкий деревянный посох касается камней портовой мостовой.',
 'weapon:rapier':'Тонкое колющее лезвие следует за поворотом корзинчатой гарды.',
 'weapon:scimitar':'Изогнутый край рисует светлый полумесяц под фонарём.',
 'weapon:shortsword':'Короткое прямое лезвие лежит поперёк выставленного запястья.',
 'weapon:sickle':'Кривое жатвенное лезвие шелестит возле плетёной манжеты.',
 'weapon:spear':'Листовидный наконечник наклоняется вместе с ясеневым древком.',
 'weapon:trident':'Параллельные зубцы вспыхивают при повороте рыбацкой рукояти.',
 'weapon:war-pick':'Острый железный клюв поднимается навстречу речной дымке.',
 'weapon:warhammer':'Плоская ударная грань поворачивается возле узкого заднего шипа.',
 'weapon:whip':'Плетёная плеть разворачивается с резким хлопком над набережной.',
};
const lineages=[
 ['Светлые','Lightborne','Тихое свечение ладоней заметно в ночных лодках.','A gentle glow from their palms shows in night boats.'],
 ['Чешуйчатые','Scalefolk','Чешуя на плечах блестит под солёными брызгами.','Shoulder scales glisten beneath the salty spray.'],
 ['Каменные','Stonefolk','Крепкие пальцы уверенно ощупывают прибрежные скалы.','Sturdy fingers carefully feel the coastal rocks.'],
 ['Сумеречные','Duskfolk','Внимательные глаза следят за тенями в вечерней гавани.','Attentive eyes follow shadows around the evening harbour.'],
 ['Искристые','Brightfolk','Небольшие ладони ловко поворачивают детали портовых механизмов.','Small hands deftly turn the parts of harbour machinery.'],
 ['Высокие','Tallfolk','Высокие плечи заметны над толпой у переправы.','Towering shoulders stand above the crowd at the ferry.'],
 ['Лёгкие','Lightfoot','Маленькие ступни проворно ступают по качающимся мосткам.','Small feet step nimbly across the swaying gangways.'],
 ['Речные','Riverfolk','Пытливый взгляд задерживается на незнакомом устройстве лодки.','A curious gaze rests upon an unfamiliar boat fitting.'],
 ['Неустанные','Steadfast','Могучая спина выпрямляется после долгой работы на пристани.','A powerful back straightens after long work at the landing.'],
 ['Рогатые','Hornfolk','Небольшие рога отбрасывают тени на борт лодки.','Small horns cast shadows upon the side of a boat.'],
];
export const endingPremise=locale=>locale==='RU'?
 'Наш собственный волшебный порт. Все виды и классы могут жить здесь. Группа сама выбирает путь.':
 'Our own magical harbour. All species and classes may live here. The group chooses its path.';
export function endingWorldResponse(input,locale){
 const schema=input.response_format.json_schema.schema,properties=schema.properties,ru=locale==='RU',book=vocabulary(locale);
 const data=JSON.parse(input.messages[1].content);
 if(properties.setting)return {sources:[],setting:{world:ru?'Пристань семи ветров':'Seven Winds Harbour',era:ru?'Эпоха на выбор':'Open era',
  principles:ru?['Прилив меняет глубину, поэтому лодочники сверяют время по маяку.','Речной лес идёт на лодки, а кузницы делают крепления.']:['The tide changes depth, so boat crews keep time by the lighthouse.','River timber becomes boats, while local smiths make their fittings.'],
  communities:[
   {people:ru?'Житель побережья':'Coastal resident',life:ru?'Герой мог изучать старые маячные записи с местным наставником.':'A hero may have studied old lighthouse records with a local mentor.',example:ru?'При чтении старых записей можно попробовать применить навык История.':'When reading old records, a hero could try using History.',background:'SAGE'},
   {people:ru?'Житель речной долины':'River valley resident',life:ru?'Герой мог упражняться со стражей у речной переправы.':'A hero may have trained with the watch by the river ferry.',example:ru?'При подъёме тяжёлого каната можно попробовать применить навык Атлетика.':'When lifting a heavy rope, a hero could try using Athletics.',background:'SOLDIER'},
   {people:ru?'Житель островов':'Island resident',life:ru?'Герой мог помогать наставнику в островном святилище.':'A hero may have helped a mentor in an island shrine.',example:ru?'При разговоре о чужих мотивах можно попробовать применить навык Проницательность.':'When considering another person motives, a hero could try Insight.',background:'ACOLYTE'},
  ]}};
 if(data.prototypes)return Object.fromEntries(Object.keys(properties).map(key=>{const row=lineages[Object.keys(data.prototypes).indexOf(key)];assert.ok(row);return [key,{title:row[ru?0:1],description:row[ru?2:3]}];}));
 if(properties.corrections)return properties.menu?{menu:data.headings,corrections:[]}:{corrections:[]};
 if(properties.roles)return {roles:Object.fromEntries(classes.map(basis=>[basis,{title:book['class'+basis],path:ru?'Школа побережья':'Coastal school',hook:classGuide(basis,locale).identity}])),names:Object.fromEntries(Object.keys(properties.names.properties).map(key=>[key,book[key]])),givenNames:ru?{MALE:['Борен','Лин','Радомир','Велин'],FEMALE:['Ива','Рута','Мира','Лея']}:{MALE:['Boren','Linn','Radomir','Velin'],FEMALE:['Iva','Ruta','Mira','Leia']},suggestedClasses:[]};
 if(data.requestedKeys){const lines=ru?russianAppearances:englishAppearances;return Object.fromEntries(data.requestedKeys.map(key=>{assert.ok(lines[key],'Missing complete appearance: '+key);return [key,lines[key]];}));}
 if(data.dictionary)return Object.fromEntries(Object.keys(properties).map(key=>[key,ru?book[key]+' пристани':'Harbour '+book[key]]));
 throw Error('Unexpected Architect schema');
}
export async function chooseEndingHeroes(page,locale,seats,names,observe=async()=>{},bases=seats.map(()=>'FIGHTER')){
 assert.equal(bases.length,seats.length);for(const basis of bases)assert.ok(classes.includes(basis));
 await partySize(page,seats.length);await page.locator('[name=premise]').fill(endingPremise(locale));
 const request=page.waitForResponse(response=>new URL(response.url()).pathname==='/api/architect/roles'&&response.request().method()==='POST');
 await page.getByRole('button',{name:locale==='RU'?'Изучить мир и подобрать героев':'Explore the world and suggest heroes',exact:true}).click();
 const response=await request;assert.equal(response.status(),200);const transcript=await response.text();
 const events=transcript.trim().split('\n').map(line=>JSON.parse(line));assert.ok(events.at(-1).result,transcript);assert.equal(events.at(-1).result.mode,'model');
 await page.locator('[data-world-accept]').waitFor({state:'visible',timeout:30000});
 assert.equal(await page.locator('.world-introduction').isVisible(),true);await observe('architect-world');await page.locator('[data-world-accept]').click();
 for(const [index,seat] of seats.entries()){
  assert.equal(await page.locator('.class-grid [data-class-choice]').count(),12);
  const choice=page.locator('[data-class-choice='+bases[index]+']');assert.equal(await choice.isVisible(),true);await choice.click();
  const name=page.locator('[name='+seat+'character]');assert.equal(await name.isVisible(),true);await name.fill(names[index]);
  await page.locator('[data-setup-next]').click();
 }
 const submit=page.locator('[data-setup-actions=review] button[type=submit]');await submit.waitFor({state:'visible'});
 assert.equal(await page.locator('.party-recap .party-member').count(),seats.length);await observe('party-review');return {submit,events};
}
