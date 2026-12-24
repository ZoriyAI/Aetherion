// Emit a handoff for one immutable Git object. Never infer a release from package.json.
import {execFileSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import {resolve} from 'node:path'

const root=fileURLToPath(new URL('../',import.meta.url))
const git=(...args)=>execFileSync('git',args,{cwd:root,encoding:'utf8',stdio:['ignore','pipe','pipe']}).trim()
export function architectBrief(args){
 const [arg,value]=args
 const review=arg==='--commit'
 if(review ? args.length!==2 || !/^[a-f0-9]{40}$/.test(value) :
     args.length!==1 || !/^v\d+\.\d+\.\d+(?:-[\w.-]+)?$/.test(arg)){
  throw Error('Укажите тег релиза vX.Y.Z[-…] или --commit и полный SHA.')
 }
 const ref=review?value:'refs/tags/'+arg
 const sha=git('rev-parse','--verify',ref+'^{commit}')
 if(review && sha!==value) throw Error('Ожидается полный SHA коммита.')
 const url='https://github.com/ZoriyAI/Aetherion'
 const path='docs/ARCHITECT-FULL-TABLE-REVIEW-RU.md'
 const header=review?'Промежуточная проверка кода, релиз не объявлен.':'Релиз '+arg+' · '+url+'/releases/tag/'+arg
 // Pin today's audit protocol separately so a historical tag cannot restore
 // an obsolete review workflow or the former per-archive size allowance.
 const spec=git('rev-parse','--verify','HEAD^{commit}')
 git('cat-file','-e',spec+':'+path)
 return [
  'Ты — архитектор Aetherion и независимый ведущий D&D 2024. '+header,
  'Проведи три полных прохода. I — исходная версия и сверка с книгами. II — повтор всей матрицы с первыми исправлениями. III — свежая сборка со всеми накопленными патчами, повтор полной проверки и новые партии. Отдельно оцени исходную и исправленную версии.',
  'Код для проверки — '+url+'/tree/'+sha,
  'Проверь каждую строку BUG-01…09, W1…W6, R01…R20, D-01…D-28 и все 10 условий допуска отдельно. В перечне 14 разных P0, хотя в заголовке указано 13. Перепроверь и сами рекомендации по первоисточникам. Сравнение с 130306d — '+url+'/blob/'+spec+'/docs/TABLETOP-BLUEPRINT-REVIEW-RU.md',
  'Полное задание — '+url+'/blob/'+spec+'/'+path,
  'Сверь git rev-parse HEAD с '+sha+'. Не подменяй срез текущей веткой. Исходник не изменяй.',
  'Верни один ZIP с отчётом, тестами, исправлениями и доказательствами. Суммарный лимит на все три прохода вместе — 25 000 000 байт включительно. Обязательны README, manifest.json, полный SHA и SHA256SUMS.txt.',
  'Выгрузка этого среза — '+url+'/tree/'+sha+'/docs/srd-review. Проверь каждую запись, сверь доступность правил в игре и составь план расширения, включая новые данные, классификацию, источники, RU/EN и проверку разнообразия на одинаковых сидах.',
  'Без упрощений проверь весь пилот по книгам, включая неизменённый код. У Codex тоже есть PHB 2024 RUS, SRD 5.2 и только главы 5, 7, 8 DMG 2024 RUS. Для совпадений и дефектов укажи издание, главу, правило, страницу PDF и печатную, код со строками и наблюдаемое доказательство. Отдели RAW, варианты, решения ведущего и авторские правила. Пробелы отмечай честно, сверяй с официальными источниками и errata.',
  'Сыграй с нуля и с сохранения в соло, на общем телефоне и с разными клиентами до четырёх игроков. От Сессии 0 до финала проследи речь и действия ГМа, каждого игрока, союзников и врагов, очерёдность, реакции, условия и порядок всех бросков, бой, магию, физику, исследование, общение, экономику, отдых и рост. Проверь приватность, обрывы, баланс и все R01–R20. Докажи достижимость правил через игру. Не допускай ручного прицеливания и повторного согласия на ясную заявку.',
  'Сверь все экраны, 3D, голос и RU/EN на ПК и iPhone с S4 и v16. Для каждого нового экрана без утверждённого образца сразу запроси согласование и подготовь полноценные AAA-референсы обеих платформ по реальным данным и состояниям. Не придумывай упрощённую замену.',
  'Для каждого подтверждённого дефекта реализуй исправление на изолированной копии, предъяви воспроизводимый RED → GREEN и перепроверь смежные режимы. Если исправление невозможно, укажи точный блокер и критерий проверки. Не подменяй RAW желаемым балансом.',
  'Верни матрицу покрытия, воспроизведения, трассы, тесты до и после, патчи на отдельной копии и визуальные доказательства. Раздели реальные устройства и эмуляцию. Для итогового ZIP проверь unzip -t, укажи размер и SHA-256. Назови блокеры и что не проверено.',
  git('show',spec+':'+path).replaceAll('@TAG@',review?sha:arg)
   .replaceAll('refs/tags/${TAG}^{commit}',review?sha:'refs/tags/${TAG}^{commit}')
   .replaceAll('https://github.com/ZoriyAI/Aetherion/releases/tag/'+sha,url+'/tree/'+sha)
   .replaceAll('Объект нового аудита: релиз',review?'Объект нового аудита: промежуточный коммит':'Объект нового аудита: релиз')
 ].join('\n\n')
}
if(process.argv[1] && resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 try{console.log(architectBrief(process.argv.slice(2)))}
 catch(error){console.error(error.message);process.exitCode=1}
}
