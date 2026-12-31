// Synthetic rendering evidence only. Pillow reads retained pixels; W3C luminance uses computed foreground colors.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {writeFile} from 'node:fs/promises';

export async function verifyCampaignPalette(page,output,prefix) {
  const samples=await page.evaluate(()=>{
    const sheet=document.querySelector('#campaign-sheet');
    const targets=[['speaker-label',sheet.querySelector('.role')],['speaker-heading',sheet.querySelector('h2')],['activity-heading',sheet.querySelector('h3')]];
    [...sheet.querySelectorAll('.fact')].slice(0,5).forEach((fact,index)=>{
      targets.push(['fact-'+index+'-label',fact.querySelector('strong')],['fact-'+index+'-value',fact.querySelector('p')]);
    });
    const clip=sheet.getBoundingClientRect();
    return targets.map(([role,element])=>{
      if(!element)throw Error('PALETTE_TARGET_MISSING');
      const style=getComputedStyle(element),range=document.createRange();range.selectNodeContents(element);
      return {role,color:style.color,fontSize:style.fontSize,fontWeight:style.fontWeight,
        rects:[...range.getClientRects()].map(rect=>({left:Math.max(rect.left,clip.left,0),right:Math.min(rect.right,clip.right,innerWidth),
          top:Math.max(rect.top,clip.top,0),bottom:Math.min(rect.bottom,clip.bottom,innerHeight)}))};
    });
  });
  assert.equal(samples.length,13);
  for(const sample of samples)assert.ok(sample.rects.some(rect=>rect.right>rect.left&&rect.bottom>rect.top),'PALETTE_TARGET_NOT_VISIBLE:'+sample.role);
  const background=output+'/'+prefix+'-contrast-background.png';
  // Temporary screenshot styling hides glyphs, retaining the actual texture, alpha blending and layout beneath them.
  await page.screenshot({path:background,style:'#campaign-sheet :is(.role,h2,h3,.fact strong,.fact p){color:transparent!important;text-shadow:none!important}'});
  const report=JSON.parse(execFileSync('python3',['-c',String.raw`
import json,math,re,sys
from PIL import Image
image=Image.open(sys.argv[1]).convert('RGB')
samples=json.load(sys.stdin)
def luminance(rgb):
    channels=[c/255 for c in rgb]
    linear=[c/12.92 if c<=0.04045 else ((c+0.055)/1.055)**2.4 for c in channels]
    return sum(c*w for c,w in zip(linear,[0.2126,0.7152,0.0722]))
results=[]
for sample in samples:
    rgba=[float(c) for c in re.findall(r'[\d.]+',sample['color'])]
    alpha=rgba[3] if len(rgba)>3 else 1
    worst=None
    for rect in sample['rects']:
        for y in range(max(0,math.ceil(rect['top'])),min(image.height,math.floor(rect['bottom']))):
            for x in range(max(0,math.ceil(rect['left'])),min(image.width,math.floor(rect['right']))):
                bg=image.getpixel((x,y));fg=[alpha*c+(1-alpha)*b for c,b in zip(rgba[:3],bg)]
                a,b=sorted([luminance(fg),luminance(bg)])
                ratio=(b+0.05)/(a+0.05)
                if worst is None or ratio<worst['ratio']:worst={'ratio':ratio,'background':list(bg),'point':[x,y]}
    if worst is None:raise RuntimeError('PALETTE_NO_PIXELS:'+sample['role'])
    results.append({**sample,**worst,'minimumRequired':4.5,'passed':worst['ratio']>=4.5})
print(json.dumps({'kind':'computed_foreground_vs_rendered_background','standard':'WCAG 2.2 SC 1.4.3','threshold':4.5,
    'minimum':min(item['ratio']for item in results),'samples':results}))
`,background],{input:JSON.stringify(samples),encoding:'utf8'}));
  await writeFile(output+'/'+prefix+'-contrast.json',JSON.stringify(report,null,2));
  assert.ok(report.samples.every(sample=>sample.passed),'PALETTE_CONTRAST:'+JSON.stringify({prefix,minimum:report.minimum}));
  return {prefix,minimum:report.minimum,samples:report.samples.length,report:prefix+'-contrast.json'};
}
