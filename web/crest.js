// Fine etched rings and enamel wings are vector artwork, independent of viewport scale.
export function rings(){
 let ticks=Array.from({length:120},(_,i)=>`<path transform="rotate(${3*i})" d="M0 -234v${i%10===0?13:i%5===0?8:3}" stroke="${i%5?'#77c5cc':'#fbd9a3'}" opacity=".8"/>`).join('')
 return `<svg viewBox="-260 -260 520 520" class="astrolabe" aria-hidden="true" fill="none"><g stroke="#61c8d1" stroke-width=".7"><circle r="204" opacity=".37"/><circle r="226" stroke-dasharray="1 5"/><circle r="236" opacity=".58"/><circle r="246" stroke-dasharray="47 85" opacity=".6"/>${ticks}<g stroke="#d6af73" opacity=".7"><path d="M0-218 189 109H-189ZM0 218 -189-109H189Z"/><circle r="218" stroke-dasharray="90 12 3 12" /><path d="M-218 0Q0-26 218 0Q0 26-218 0"/></g></g>${[0,60,120,180,240,300].map(d=>`<g transform="rotate(${d})"><path d="M0-255 9-235 0-214-9-235Z" fill="#0b1c29" stroke="#d0ab69"/><path fill="#84faff" d="M0-245 4-235 0-225-4-235Z"/></g>`).join('')}</svg>`
}
export function crest(subtitle){
 return `<div class="brand"><svg viewBox="0 0 700 210" aria-hidden="true" preserveAspectRatio="xMidYMid meet">
 <defs>
 <linearGradient id="brass" x2="0" y2="1"><stop stop-color="#8d562a"/><stop offset=".14" stop-color="#ffedba"/><stop offset=".39" stop-color="#cb9657"/><stop offset=".55" stop-color="#694426"/><stop offset=".76" stop-color="#efd890"/><stop offset="1" stop-color="#593922"/></linearGradient>
 <linearGradient id="enamel" x2="0" y2="1"><stop stop-color="#041322"/><stop offset=".3" stop-color="#163642"/><stop offset=".85" stop-color="#091523"/><stop offset="1" stop-color="#285a62"/></linearGradient>
 <linearGradient id="jewel" x2="1" y2="1"><stop stop-color="#ccffff"/><stop offset=".35" stop-color="#48ecfc"/><stop offset=".8" stop-color="#067c99"/><stop offset="1" stop-color="#012d3f"/></linearGradient>
 <g id="wing"><path fill="url(#brass)" d="M350 6 320 49 135 57Q61 49 12 18Q27 62 65 76L32 65Q42 91 81 105L61 99Q78 145 140 146L271 147 323 171 350 204 350 20Z"/>
 <path fill="url(#enamel)" stroke="#e6cb98" d="M350 20 324 54 136 62Q69 57 25 32L58 56 99 65 60 62 89 85 50 77 97 109 77 108Q98 140 151 140L279 143 326 166 350 190Z"/>
 <path d="M38 40Q60 59 118 67L85 70 76 76 54 68 82 89 112 94 81 98 101 116 126 120 103 122Q110 135 161 135" stroke="url(#brass)" stroke-width="5" fill="none"/>
 <path d="M79 66 128 74 108 78 90 75ZM95 102 131 111 108 113Z" fill="url(#jewel)"/><path d="M130 57 301 51 316 37 305 54 160 62 136 78 104 79 95 89 134 83 151 65 315 59 326 44 350 16 331 53 309 66H150L128 92 114 107 141 131 236 135 218 140 145 138 113 120 98 94Z" fill="url(#brass)"/>
 <path d="M136 128H283L332 153 350 185 324 166 278 146H134L116 137Z" fill="#0a1e27" stroke="url(#brass)" stroke-width="3"/>
 <path d="M163 133H269L311 150 273 138H167Z" fill="url(#jewel)"/>
 <path d="M300 47 329 27 338 9 316 25 312 37Z" fill="url(#brass)"/>
 </g></defs><use href="#wing"/><use href="#wing" transform="translate(700) scale(-1 1)"/>
 <path d="M136 67H564L598 100 564 133H136L102 100Z" fill="url(#enamel)" />
 <path d="M350 0 371 37 350 63 329 37Z M350 155 364 174 350 205 336 174Z" stroke="url(#brass)" stroke-width="4" fill="#071b22"/>
 <path d="M350 8 365 36 350 55 335 36Z M350 164 358 175 350 195 342 175Z" fill="url(#jewel)" stroke="#dac592"/><path fill="#efffff" opacity=".65" d="M350 8 350 33 335 36ZM350 164 350 177 342 175Z"/>
 <path d="M350 10 350 54M335 36 350 32 365 36" stroke="#025678" fill="none"/>
 </svg><h1>AETHERION</h1><div class="subtitle">${subtitle}</div></div>`
}

