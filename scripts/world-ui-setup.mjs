import assert from 'node:assert/strict';

// Browser actions only. This helper never writes browser storage or server state.
export async function prepareWorld(page,{prompt,press=locator=>locator.click()}){
 assert.equal(await page.getByTestId('hero-name').count(),0,'identity is unavailable before world preparation');
 assert.equal(await page.locator('[name=classId]').count(),0,'class is unavailable before world preparation');
 await page.getByTestId('world-prompt').fill(prompt);
 await press(page.getByTestId('world-prepare'));
 await page.locator('[name=classId]').waitFor({timeout:90000});
 assert.equal(await page.locator('[name=classId] option[value]:not([value=""])').count(),12,'twelve world classes');
 assert.equal(await page.locator('[name=speciesId] option[value]:not([value=""])').count(),10,'ten world species');
 assert.equal(await page.locator('[name=backgroundId] option[value]:not([value=""])').count(),16,'sixteen world backgrounds');
}
export async function chooseHero(page,{name,classId='wizard',speciesId='human',backgroundId='sage',culture='defy',press=locator=>locator.click()}){
 await page.locator('[name=classId]').selectOption(classId);
 await page.locator('[name=speciesId]').selectOption(speciesId);
 await page.locator('[name=backgroundId]').selectOption(backgroundId);
 await press(page.getByTestId(`culture-${culture}`));
 const bonuses=page.locator('[data-testid^="origin-bonus-"]');
 assert.equal(await bonuses.count(),3,'background offers three eligible abilities');
 const keys=await bonuses.evaluateAll(xs=>xs.map(x=>x.dataset.testid.slice('origin-bonus-'.length)));
 await page.getByTestId(`origin-bonus-${keys[0]}`).selectOption('2');
 await page.getByTestId(`origin-bonus-${keys[1]}`).selectOption('1');
 await page.getByTestId(`origin-bonus-${keys[2]}`).selectOption('0');
 await page.getByTestId('hero-name').fill(name);
 return{classId,speciesId,backgroundId,culturePath:culture,originBonuses:Object.fromEntries(keys.map((k,i)=>[k,[2,1,0][i]]))};
}
export async function confirmForge(page,press=locator=>locator.click()){
 await press(page.getByTestId('hero-review'));
 await press(page.getByTestId('forge'));
 await page.locator('.ae-play').waitFor({timeout:90000});
}
