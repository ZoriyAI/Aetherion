// Replay only synthetic public responses captured by verification/campaign-group.py from the real server.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {words} from '../src/browser/campaign-words.mjs';
import {validateCampaignView} from '../src/browser/campaign-client.mjs';

const {chromium} = createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE || 'playwright-core');
const files = new URL('../src/browser/',import.meta.url);
const assets = new URL('../../../ops/pilot-2.0/lan/',import.meta.url);
const steps = JSON.parse(await readFile(join(process.argv[2],'views.json'),'utf8'));
assert.equal(steps[0].verb,'SPEAK');
assert.equal(steps.filter(s => s.verb === 'REACT').length,2);
assert.equal(steps.filter(s => s.verb === 'CONTINUE').length,1);
for (const step of steps) validateCampaignView(step.response.view);
const browser = await chromium.launch({headless:true,executablePath:process.env.PLAYWRIGHT_EXECUTABLE_PATH,args:['--no-sandbox']});
const results = [];
try {
  for (const [locale,width,height] of [['RU',390,844],['EN',412,915]]) {
    const context = await browser.newContext({viewport:{width,height},hasTouch:true});
    const page = await context.newPage();
    page.setDefaultTimeout(6000);
    let cursor = 0, curtains = 0;
    const errors = [];
    page.on('pageerror',error => errors.push(error.message));
    await page.route('http://pilot.test/**',async route => {
      const path = new URL(route.request().url()).pathname;
      if (path === '/api/campaign') {
        const body = route.request().postDataJSON();
        if (body.verb) {
          const current = steps[cursor].response;
          const expected = steps[cursor+1];
          assert.equal(body.expected,current.view.revision);
          assert.equal(body.gameId,current.gameId);
          assert.equal(body.seat,current.view.seat);
          assert.equal(body.verb,expected.verb);
          assert.deepEqual(body.input,expected.input);
          cursor++;
        }
        return route.fulfill({json:steps[cursor].response});
      }
      if (path === '/favicon.ico') return route.fulfill({status:204});
      const url = path === '/' ? new URL('campaign.html',files) :
        path.startsWith('/client/') ? new URL(path.slice(8),files) : new URL(path.slice(1),assets);
      const ext = url.pathname.split('.').at(-1);
      await route.fulfill({body:await readFile(url),contentType:{html:'text/html',mjs:'text/javascript',css:'text/css',png:'image/png',woff2:'font/woff2'}[ext]});
    });
    await page.goto('http://pilot.test/');
    await page.getByRole('button',{name:words.RU.confirmGroup,exact:true}).waitFor();
    if (locale === 'EN') await page.locator('#lang').click();
    const t = words[locale];
    const button = key => page.getByRole('button',{name:t[key],exact:true});
    for (let i=1;i<steps.length;i++) {
      const {verb,input} = steps[i];
      const view = steps[i-1].response.view;
      assert.equal(cursor,i-1);
      if (view.phase === 'HANDOFF') {
        await button('reveal').waitFor();
        const visible = await page.locator('#stage').innerText();
        assert.doesNotMatch(visible,/Рада|Соляной двор|вызываю|Ян/iu);
        assert.equal(await page.locator('#stage input,#stage textarea').count(),0);
        curtains++;
      }
      if (verb === 'CONTINUE') {
        await page.reload();
        await button('declineReaction').waitFor();
        assert.equal(cursor,i-1);
      }
      const key = await choice(page,verb,input);
      await button(key).waitFor();
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1),false);
      await Promise.all([page.waitForResponse(r => r.url().endsWith('/api/campaign')),button(key).click()]);
      await page.locator('#stage[aria-busy="false"]').waitFor();
    }
    assert.equal(cursor,steps.length-1);
    assert.deepEqual(errors,[]);
    assert.ok(curtains >= 3);
    results.push({locale,width,height,commands:cursor,curtains,errors});
    await context.close();
  }
  console.log(JSON.stringify({boundary:'Chromium, recorded server replies, synthetic story service',results}));
} finally {
  await browser.close();
}

async function choice(page,verb,input) {
  if (verb === 'CONFIRM') {
    if (input.join === false) return 'declineCombat';
    await page.locator('select[name=speed]').selectOption(String(input.speed));
    if (input.join) return 'joinCombat';
    for (const id of input.opponents.slice(1)) await page.locator('input[name=opponents][value="'+id+'"]').check();
    return 'confirmGroup';
  }
  if (verb === 'REACT') return input.accept ? 'acceptReaction' : 'declineReaction';
  if (verb === 'REVEAL') return 'reveal';
  return verb === 'BATTLE' ? input.order : verb;
}
