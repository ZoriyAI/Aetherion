import {tableText} from './shared-locale.js'
// S5 node-map: only public locations and currently projected legal route edges.
const escape=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))
const labelLines=title=>{
 const words=String(title).split(/\s+/u),lines=['']
 for(const word of words){const i=lines.length-1;if(lines[i]&&lines[i].length+word.length>21)lines.push(word);else lines[i]+=(lines[i]?' ':'')+word}
 return lines.slice(0,2).map((line,i)=>i===1&&lines.length>2?line+'…':line)
}
function mapDrawing(c,locale,id){
 const ui=(key,args)=>tableText(locale,key,args)
 // Screen coordinates are schematic, never world distances or invented passages.
 const anchors=[[110,170],[290,85],[300,290],[490,160],[505,345],[665,80]]
 let index=0
 const nodes=c.locations.map(site=>{
  const here=site.id===c.current.id,i=index++,at=here?[755,240]:anchors[i%anchors.length]
  if(here)index--
  const extra=i>=anchors.length&&!here?i-anchors.length:-1
  return {...site,x:extra<0?at[0]:155+extra%3*245,y:extra<0?at[1]:445+Math.floor(extra/3)*125,here}
 })
 const current=nodes.find(site=>site.here),height=Math.max(430,...nodes.map(n=>n.y+80)),edges=[],seen=new Set()
 for(const route of c.routes??[]){
  const target=nodes.find(n=>n.id===route.target)
  if(!current||!target||target.here||seen.has(target.id))continue
  seen.add(target.id)
  const bend=Math.min(current.y,target.y)-65
  edges.push(`<path data-map-edge="${escape(current.id)}:${escape(target.id)}" class="atlas-route ${target.visited?'is-traced':''}" d="M${current.x} ${current.y} Q${(current.x+target.x)/2} ${bend} ${target.x} ${target.y}"/>`)
 }
 const contours=Array.from({length:12},(_,i)=>`<path d="M-25 ${40+i*36} C100 ${-40+i*35} 195 ${160+i*21} 330 ${52+i*32} S570 ${135+i*24} 935 ${20+i*39}"/>`).join('')
 const sites=nodes.map(site=>{
  const status=site.here?ui('CurrentLocation'):site.completed?ui('PartyAtlasCompleted'):site.visited?ui('PartyAtlasVisited'):ui('PartyAtlasUnexplored')
  const state=site.here?'is-current':site.completed?'is-complete':site.visited?'is-visited':'is-unexplored'
  const labels=labelLines(site.title).map((line,i)=>`<tspan x="0" dy="${i?17:0}">${escape(line)}</tspan>`).join('')
  return `<g class="atlas-map-node ${state}" data-map-node="${escape(site.id)}" transform="translate(${site.x} ${site.y})" role="img" aria-label="${escape(site.title+' · '+status)}" ${site.here?'aria-current="location" tabindex="0"':''}>
   <title>${escape(site.title+' · '+status)}</title><ellipse class="atlas-node-aura" rx="39" ry="15"/><ellipse class="atlas-node-ring" rx="23" ry="9"/><ellipse class="atlas-node-core" rx="12" ry="5"/>
   ${site.here?`<ellipse class="atlas-position-ring" rx="58" ry="23"/><path class="atlas-location-pin" d="M0 -7 C-5 -18 -18 -29 -18 -42 A18 18 0 1 1 18 -42 C18 -29 5 -18 0 -7Z"/><circle class="atlas-pin-eye" cy="-42" r="7"/><text class="atlas-here-label" text-anchor="middle" y="39">${ui('PartyAtlasHereMarker')}</text>`:''}
   <text class="atlas-node-label" text-anchor="middle" y="${site.here?58:33}">${labels}</text>
  </g>`
 }).join('')
 return `<div class="atlas-map-viewport" tabindex="0" aria-label="${ui('PartyAtlasScrollHelp')}"><svg class="atlas-world-map" viewBox="0 0 900 ${height}" role="group" aria-label="${escape(ui('PartyAtlasCurrentLocationLabel',{LocationName:c.current.title}))}" xmlns="http://www.w3.org/2000/svg">
  <defs><radialGradient id="${id}-light"><stop stop-color="#16445a" stop-opacity=".64"/><stop offset="1" stop-color="#070b12" stop-opacity="0"/></radialGradient><pattern id="${id}-grid" width="45" height="45" patternUnits="userSpaceOnUse"><path d="M45 0H0V45" fill="none" stroke="#22d3ee" stroke-opacity=".07"/></pattern></defs>
  <rect width="900" height="${height}" fill="#0a1320"/><rect width="900" height="${height}" fill="url(#${id}-grid)"/><ellipse cx="450" cy="200" rx="450" ry="300" fill="url(#${id}-light)"/>
  <g class="atlas-contours" aria-hidden="true">${contours}</g><g class="atlas-routes" aria-hidden="true">${edges.join('')}</g>${sites}
  <g class="atlas-compass" transform="translate(835 73)" aria-hidden="true"><circle r="25"/><path d="M0 -32V32M-32 0H32M0 -23L6 0 0 23 -6 0Z"/><circle r="5"/></g>
 </svg></div>`
}
export function tableAtlas(room,locale){
 // Accept the former translator argument while external consumers migrate.
 if(typeof locale==='function')locale=locale('ru-RU','en-US')
 const ui=(key,args)=>tableText(locale,key,args)
 const c=room.campaign
 if(!c||room.phase==='lobby')return ''
 const {current,locations,front}=c
 const id='atlas-'+String(room.campaign_id??current.id).replace(/[^a-z0-9-]/gi,'')
 const pressure=Array.from({length:front.max},(_,i)=>`<i class="${i<front.clock?'lit':''}"></i>`).join('')
 return `<section class="table-atlas" data-location="${escape(current.id)}" aria-label="${ui('PartyAtlasAccessibleTitle')}">
  <header class="atlas-heading"><span class="atlas-heading-rule" aria-hidden="true"></span><h2>${ui('PartyAtlasHeading')}<small> // ${ui('PartyAtlasNodeGraph')}</small></h2><span class="atlas-heading-rule" aria-hidden="true"></span></header>
  <div class="atlas-cartography">${mapDrawing(c,locale,id)}<i class="atlas-corner c-ne" aria-hidden="true"></i><i class="atlas-corner c-nw" aria-hidden="true"></i><i class="atlas-corner c-se" aria-hidden="true"></i><i class="atlas-corner c-sw" aria-hidden="true"></i></div>
  <div class="atlas-map-key"><span><i class="key-current"></i>${ui('PartyAtlasCurrentKey')}</span><span><i class="key-visited"></i>${ui('PartyAtlasVisited')} ${c.visited.length}/${locations.length}</span><span><i class="key-fog"></i>${ui('PartyAtlasUnexplored')}</span></div>
  <div class="atlas-mission"><div><small>${ui('PartyAtlasLocationHeading')}</small><h3>${escape(current.title)}</h3></div><div class="atlas-records"><span>${ui('PartyAtlasClues')} <b>${c.evidence_count}</b></span><span>${ui('PartyAtlasAllies')} <b>${c.ally_count}</b></span></div><p>${escape(c.ending||current.objective)}</p></div>
  <div class="atlas-pressure"><div><strong>${escape(front.title)}</strong><small>${ui('PartyAtlasThreat')} ${front.clock}/${front.max}</small></div><span class="atlas-clock-segments" aria-hidden="true">${pressure}</span></div>
  <details class="atlas-journal"><summary>${ui('PartyAtlasJournal')}<span aria-hidden="true">⌄</span></summary>
   <p>${escape(current.description)}</p><p>${escape(front.goal)}</p>
   ${c.consequences.length?`<ol>${c.consequences.map(line=>`<li>${escape(line)}</li>`).join('')}</ol>`:`<p class="atlas-empty-record">${ui('PartyAtlasEmptyJournal')}</p>`}
  </details>
 </section>`
}
