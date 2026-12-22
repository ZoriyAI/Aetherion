import {icon} from './play-icons.js'

export const corners='<i class="etch nw" aria-hidden="true"></i><i class="etch ne" aria-hidden="true"></i><i class="etch sw" aria-hidden="true"></i><i class="etch se" aria-hidden="true"></i>'

// Visible resources come from the current turn ledger. No simulated "ready" lights.
export function tableHero({ui,item,number,chosen,current,status,reaction,spotlight,room,heroName,path,color,ptt,control,esc,busy}){
 const actor=room.combat?.participants?.find(entry=>entry.id===item.player_id)
 const hp=actor?.hp??item.hp,max=actor?.maxHp??item.max_hp,ac=actor?.ac??item.ac
 const known=Number.isFinite(hp)&&max>0
 const vitals=known?`<span class="vital-hp">${ui('HP')} <b>${hp} / ${max}</b>${actor?.tempHP>0?' +'+actor.tempHP:''}</span><span class="health-rail"><i style="width:${Math.max(0,Math.min(hp/max,1))*100}%"></i></span>`:''
 const gems=actor?[[actor.actionAvailable?'ActionUnused':'ActionUnavailable',actor.actionAvailable],[actor.bonusActionAvailable?'BonusActionUnused':'BonusActionUnavailable',actor.bonusActionAvailable],[actor.reactionUsed?'ReactionUsed':'ReactionUnused',!actor.reactionUsed]]:[]
 const pips=gems.map(([key,on])=>{const text=ui(key);return `<i role="img" title="${text}" aria-label="${text}" class="${on?'lit':''}"></i>`}).join('')
 const hasReaction=reaction?.options?.some(option=>option.id!=='decline')
 const state=hp===0||reaction||!actor?status:ui('Actions')
 const seatLabel=`${ui('SeatNumber',{SeatIndex:number})} · ${current?ui('YourTurn'):ui(['GemEmerald','GemGold','GemAmethyst','GemSapphire'][number-1])}`
 const heroCaption=`<span class="sector-number">${seatLabel}</span><strong>${esc(heroName)} <span>· ${esc(path)}</span></strong>`
 return `<article class="hero-sector seat-${color} ${chosen?'is-selected':''} ${current?'is-active':''} ${reaction?'has-reaction':''} ${spotlight?'is-spotlight':''}" data-seat-card="${number}">
  ${corners}
  ${control(heroCaption,'seat',{seat:number,kind:'hero-name',disabled:busy,pressed:chosen,title:heroName+' · '+path})}
  <div class="vital-group">
   <span class="seat-art" data-class="${esc(item.class_id)}" aria-hidden="true">${corners}</span>
   <span class="vital-ledger">${vitals}<span class="resource-title">${state}</span><span class="resource-pips">${pips}</span></span>
   <span class="ward"><small>${ui('AC')}</small><b>${ac??'—'}</b></span>
  </div>
  ${room.player_count===1&&actor?`<div class="solo-ledger">${ui('Initiative')} ${actor.initiative} · ${ui('MovementRemaining',{Feet:actor.movementLeft})} · ${ui(actor.reactionUsed?'ReactionUsed':'ReactionUnused')}</div>`:''}
  <div class="sector-controls">${ptt(number,room.player_count===1?ui('PttSoloPrompt'):ui('PttCompactPrompt'))}
   ${item.secret_count>0?control(icon('eye'),'secret',{seat:number,kind:'hero-secret',ariaLabel:ui('PrivateNotesCount',{Count:item.secret_count})}):''}
   ${hasReaction?`<a class="shared-button sector-reaction" href="#encounter-overlay" aria-controls="encounter-overlay" aria-label="${ui('ReactionWindow')}" title="${ui('ReactionWindow')}">${icon('spark')}</a>`:''}</div>
 </article>`
}

export function tableOrder(combat,seats,colors,esc,ui){
 if(!combat?.initiative?.length)return ''
 const tokens=combat.initiative.map(entry=>{
  const seat=seats.find(item=>item.player_id===entry.actorId)
  const name=seat?.hero_name||entry.name
  return `<li class="${seat?'seat-'+colors[seat.seat_index-1]:'hostile'} ${entry.active?'is-active':''}" ${entry.active?'aria-current="step"':''} title="${esc(name)} · ${entry.total}">
   <small>${seat?ui('SeatNumber',{SeatIndex:seat.seat_index}):ui('Enemy')} · ${entry.total}</small><strong>${esc(name)}</strong></li>`
 }).join('')
 return `<section class="shared-initiative turn-order" aria-label="${ui('Initiative')}"><ol tabindex="0">${tokens}</ol>
 <span>${ui('RoundNumber',{Round:combat.round})} · ${ui('Initiative')}</span></section>`
}

// The arrow terminates on the active seat even after rotation and on the second row.
export function aimHandoff(){
 const origin=document.querySelector('.gold-handoff')
 const target=document.querySelector('.hero-sector.is-active')
 const svg=origin?.querySelector('svg.handoff-path')
 if(!svg||!target)return
 const box=origin.getBoundingClientRect(),card=target.getBoundingClientRect()
 const x=card.left-box.left+card.width/2,y=card.top-box.top+2,cx=box.width/2
 const second=y>box.height+card.height/2
 const curve=second?`M ${cx} ${box.height-6} V ${y-16} Q ${cx} ${y-8} ${cx+Math.sign(x-cx)*12} ${y-8} H ${x-Math.sign(x-cx)*12} Q ${x} ${y-8} ${x} ${y}`
  :`M ${cx} ${box.height-9} C ${cx} ${box.height-3} ${x} -8 ${x} ${y}`
 svg.querySelector('path').setAttribute('d',curve)
 svg.querySelector('polygon').setAttribute('transform',`translate(${x} ${y})`)
}
