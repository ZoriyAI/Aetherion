import {tableText} from './shared-locale.js'
const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))
export function rulesProfile(config,locale,{editable=false,summaryOnly=false}={}){
 // Compatibility for existing pair-translator callers; new callers pass the locale.
 const culture=typeof locale==='function'?locale('ru-RU','en-US'):locale
 const ui=(key,args={})=>tableText(culture,key,args)
 const strict=config.strictDnd2024===true
 const content=`<strong>${strict?ui('SoloStrictProfile'):ui('SoloAuthoredProfile')}</strong><p>${strict?ui('SoloStrictProfileDescription'):ui('SoloAuthoredProfileDescription')}</p><small>${ui('SoloPilotRulesScope')}</small>`
 if(summaryOnly)return content
 return `<section class="rules-profile" data-testid="rules-profile">${editable?`<label class="rules-switch"><input type="checkbox" name="strictDnd2024" ${strict?'checked':''}><span>${ui('SoloStrictMode')}</span></label>`:''}<div data-rules-summary>${content}</div>${!editable?`<span class="rules-profile-state">${esc(ui('SoloCampaignProfile'))}</span>`:''}</section>`
}
