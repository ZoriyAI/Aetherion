import assert from 'node:assert/strict';

export async function verifyMartialLabels(page,order,t) {
  const first=order.startsWith('FLURRY_'),second=order.startsWith('FOLLOW_');
  const help=first?t.martialFirstHelp:second?t.martialFlurryHelp:t.martialHelp;
  assert.equal(await page.locator('#martial-help').innerText(),help);
  assert.equal(await page.locator('#martial-detail').innerText(),second?t.martialSTR_FIXED:t.martialDEX_DIE);
  const clipped=await page.locator('#martial-action,#martial-variant').evaluateAll(controls=>{
    const ctx=document.createElement('canvas').getContext('2d');
    return controls.flatMap(select=>{
      const style=getComputedStyle(select);
      ctx.font=[style.fontWeight,style.fontSize,style.fontFamily].join(' ');
      const available=select.clientWidth-parseFloat(style.paddingLeft)-parseFloat(style.paddingRight)-20;
      return [...select.options].map(option=>option.text).filter(text=>ctx.measureText(text).width>available);
    });
  });
  assert.deepEqual(clipped,[],'Every option must fit the closed selector');
}
