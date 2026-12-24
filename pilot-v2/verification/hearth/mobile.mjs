// Isolated typography proof over supplied art. This is not a gameplay endpoint.
import { readFileSync, mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
import { IntlMessageFormatAdapter } from '../../client-i18n/build/src/adapters/IntlMessageFormatAdapter.js';

const { chromium, webkit }=createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE || 'playwright');
const file=path=>readFileSync(new URL(path,import.meta.url));
const json=path=>JSON.parse(file(path));
const art='../../docs/references/dev4/';
const {palette}=json(art+'specs/tokens.json');
const translations=json('../../../ops/pilot-2.0/lan/messages.json');
const bundleFor=lang=>Object.fromEntries(Object.entries(translations[lang])
  .filter(([key])=>/^UI\.(Brand|Combat|Session0)\./.test(key))
  .map(([key,value])=>[key,{kind:'icu',value}]));
const bundle={'ru-RU':bundleFor('RU'),'en-US':bundleFor('EN')};
const adapter=new IntlMessageFormatAdapter();
const output=resolve(process.argv[2]);
mkdirSync(output,{recursive:true});
const layers=['06-mobile-session0-chronicle','07-mobile-combat-turn'];
const viewports=[[320,568],[390,697],[390,844],[412,915]];
function labels(lang,session){
  const t=(key,args={})=>{
    const result=adapter.format(bundle,lang,'UI.'+key,args);
    assert.equal(result.status,'formatted',key);
    return result.value;
  };
  const ru=lang==='ru-RU';
  // Sample names and numbers come only from the reference composition.
  return session?[
    ['book ink',t('Session0.Title')],
    ['hero ink',t('Session0.Place',{world:ru?'Северный Предел':'Northern Reach'}),t('Session0.Hero',{hero:ru?'Элара':'Elara'})],
    ['hold',t('Session0.HoldToSpeak')]
  ]:[
    ['banner ink',t('Combat.YourTurn',{round:1})],
    ['result',t('Combat.RollResult',{natural:16,total:25})],
    ['shield',t('Combat.ShieldBadge')],
    ['voice',t('Combat.Voice')]
  ];
}
async function compose(page,layer){
  await page.setContent('<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><div id="app"><header><b></b><button></button></header><main><img alt=""></main></div>');
  await page.addStyleTag({content:file('mobile.css').toString()});
  const image=file(art+'clean-layers/'+layer+'-clean.jpg').toString('base64');
  await page.evaluate(async({image,palette,sets})=>{
    document.documentElement.style.setProperty('--oak',palette.oak);
    document.documentElement.style.setProperty('--ink',palette.sepia_ink);
    const picture=document.querySelector('img');
    picture.src='data:image/jpeg;base64,'+image;
    await picture.decode();
    if(picture.naturalWidth!==780||picture.naturalHeight!==1688) throw Error('Unexpected mobile asset');
    document.querySelector('b').textContent=sets.brand;
    const language=document.querySelector('button');
    language.textContent=sets.toggle;
    const set=lang=>{
      document.documentElement.lang=lang;
      document.querySelectorAll('section').forEach(s=>s.remove());
      for(const [role,...lines] of sets[lang]){
        const node=document.createElement('section');
        node.className=role;
        for(const line of lines){
          const span=document.createElement('span');
          span.textContent=line;
          if(!role.startsWith('hero')) span.style.textTransform='uppercase';
          node.append(span);
        }
        document.querySelector('main').append(node);
      }
    };
    language.onclick=()=>set(document.documentElement.lang==='ru'?'en':'ru');
    set('ru');
  },{image,palette,sets:{toggle:translations.EN['UI.Locale.Toggle'],brand:translations.RU['UI.Brand.Title'],ru:labels('ru-RU',layer.startsWith('06')),en:labels('en-US',layer.startsWith('06'))}});
}
async function inspect(page,engine,scene,w,h,locale){
  const issues=await page.evaluate(()=>{
    const nodes=[...document.querySelectorAll('span,button,b')];
    const boxes=nodes.map(n=>n.getBoundingClientRect());
    return nodes.flatMap((n,i)=>{
      const b=boxes[i];
      const overlaps=boxes.slice(i+1).some(r=>b.left<r.right && b.right>r.left && b.top<r.bottom-.25 && b.bottom>r.top+.25);
      if(overlaps||b.left<0||b.right>innerWidth||b.top<0||b.bottom>innerHeight-10||n.scrollWidth>n.clientWidth+1) return [n.textContent];
      return [];
    });
  });
  assert.deepEqual(issues,[],[engine,scene,w,h,locale,issues].join(' '));
  assert.equal(await page.locator('html').getAttribute('lang'),locale);
  await page.screenshot({path:resolve(output,[engine,scene,w,h,locale].join('-')+'.png')});
}
for(const [name,launcher] of Object.entries({chromium,webkit})){
  const browser=await launcher.launch({executablePath:process.env[name.toUpperCase()+'_PATH'] || undefined,
    args:name==='chromium'?['--no-proxy-server']:[]});
  try {
    const page=await browser.newPage({hasTouch:true,isMobile:true,offline:true});
    for(const [width,height] of viewports){
      await page.setViewportSize({width,height});
      for(const scene of layers){
        await compose(page,scene);
        await inspect(page,name,scene,width,height,'ru');
        await page.locator('button').tap();
        await inspect(page,name,scene,width,height,'en');
      }
    }
    console.log(name,browser.version(),16,'reference frames. RU/EN and text bounds PASS');
  } finally {await browser.close();}
}
