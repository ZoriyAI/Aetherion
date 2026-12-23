// Original numeric transcription from SRD 5.2, CC BY 4.0. PDF page, not provider page.
// This table only corrects the observed Open5e srd-2024 snapshot. Keep raw provenance intact.
const pdfSha256='cf18e1f88a360646940b6fada63fd1bd04c1c02581ca668a9115c2f4577bf8aa'
const timings={
 awaken:[111,'1hour','8 hours'],clairvoyance:[115,'1minute','10 minutes'],
 contingency:[119,'1minute','10 minutes'],'control-weather':[120,'1minute','10 minutes'],
 fabricate:[129,'1minute','10 minutes'],hallow:[138,'1hour','24 hours'],
 'hallucinatory-terrain':[139,'1minute','10 minutes'],'heroes-feast':[140,'1minute','10 minutes'],
 'legend-lore':[144,'1minute','10 minutes'],'mirage-arcane':[149,'1minute','10 minutes'],
 'planar-ally':[152,'1minute','10 minutes'],'plant-growth':[153,'1hour','Action (Overgrowth) or 8 hours (Enrichment)'],
 'prayer-of-healing':[154,'1minute','10 minutes'],'private-sanctum':[156,'1minute','10 minutes'],
 scrying:[160,'1minute','10 minutes'],simulacrum:[162,'1hour','12 hours']
}
export function reviewedSpells(bundle){
 const spells=bundle.spells.map(row=>{
  if(row.sourceDocument!=='srd-2024'||row.srdVersion!=='5.2'||!Object.hasOwn(timings,row.slug))return row
  const [page,observed,corrected]=timings[row.slug]
  if(row.castingTime!==observed)return row
  const castingTimeCorrection={page,pdfSha256,source:'SRD 5.2',original:observed,corrected}
  return {...row,castingTime:corrected,provenance:{...row.provenance,castingTimeCorrection}}
 })
 return {...bundle,spells}
}
