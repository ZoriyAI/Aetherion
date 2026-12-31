import {validRosterSource} from './campaign-roster-sources.mjs';
import {operationId} from './campaign-client.mjs';
import {speciesKeys} from './campaign-species.mjs';
import {rosterWords} from './campaign-roster-words.mjs';
import {classes} from './campaign-words.mjs';
import {validWorldSetting} from './campaign-validation.mjs';
import {reportCampaignEvent} from './campaign-operation.mjs';

export const creationDraftKey='p2campaignCreationDraft';
export const creationDraftLifetime=24*60*60*1000;
const limit=196608;
const fields=new Set(['premise','count','starter','sourceKind','ideaSeed','generatedPremise','rosterReady','rosterManual',
  'rosterModelReady','rosterPremise','rosterLocale','rosterRoles','rosterNames','suggestedClasses','rosterSources',
  'rosterResearchMode','rosterMode','rosterSourceStatus','worldTerms','rosterPlayer','rosterPage']);
const heroField=/^p[1-4](character|basis|skin|gender|heritage|species|elvenLineage|originChoice|originId|originMode|fromSetting|nameEdited|basisEdited|skinEdited|suggested|automatic|style)$/;
const text=(value,max)=>typeof value==='string' && value.length<=max;
const object=value=>value!==null && typeof value==='object' && !Array.isArray(value);
function safeTree(value,depth=0){
  if(depth>16)return false;
  if(value===null || typeof value==='boolean')return true;
  if(typeof value==='number')return Number.isFinite(value);
  if(typeof value==='string')return value.length<=8192;
  if(Array.isArray(value))return value.length<=1024 && value.every(v=>safeTree(v,depth+1));
  return object(value) && Object.entries(value).every(([k,v])=>!['__proto__','prototype','constructor'].includes(k) && safeTree(v,depth+1));
}
function validValues(values,locale){
  if(!object(values) || !safeTree(values) || !Object.keys(values).every(k=>fields.has(k)||heroField.test(k)))return false;
  if(!text(values.premise,1000) || !text(values.count,1) || !/^[1-4]$/.test(values.count) || !/^p[1-4]$/.test(values.starter)
    || Number(values.starter.slice(1))>Number(values.count))return false;
  if(values.sourceKind!==undefined && !Object.hasOwn(rosterWords.EN.media,values.sourceKind))return false;
  if(values.rosterModelReady && (!values.rosterReady || !values.rosterRoles?.length))return false;
  if(values.rosterManual && !values.rosterReady)return false;
  if(values.rosterLocale!==undefined && values.rosterLocale!==locale)return false;
  if(values.rosterPlayer!==undefined && (!/^p[1-4]$/.test(values.rosterPlayer) || Number(values.rosterPlayer.slice(1))>Number(values.count)))return false;
  if(values.rosterPage!==undefined && !['world','introduction','classes','profile','review'].includes(values.rosterPage))return false;
  for(const [k,v] of Object.entries(values)){
    if(heroField.test(k) && !/^p[1-4](nameEdited|basisEdited|skinEdited|fromSetting|automatic)$/.test(k) && !text(v,1000))return false;
    if(/^p[1-4]automatic$/.test(k) && (!object(v) || !classes.includes(v.basis) || !text(v.skin,80)))return false;
    if(/^p[1-4]species$/.test(k) && !speciesKeys.includes(v))return false;
    if(/^p[1-4]elvenLineage$/.test(k) && !['DROW','HIGH','WOOD'].includes(v))return false;
    if(/^p[1-4]gender$/.test(k) && !['','FEMALE','MALE'].includes(v))return false;
    if(/^p[1-4]originMode$/.test(k) && !['automatic','choice','custom','none'].includes(v))return false;
    if(/^p[1-4]basis$/.test(k) && v!=='' && !classes.includes(v))return false;
    if(/^p[1-4](character|heritage)$/.test(k) && !text(v,60))return false;
    if(/^p[1-4]skin$/.test(k) && !text(v,80))return false;
    if(/^p[1-4](nameEdited|basisEdited|skinEdited|fromSetting)$/.test(k) && typeof v!=='boolean')return false;
  }
  if(values.rosterRoles!==undefined && (!Array.isArray(values.rosterRoles) || values.rosterRoles.length>12 ||
    !values.rosterRoles.every(r=>object(r) && classes.includes(r.basis) && ['title','path','hook'].every(k=>text(r[k],8192)))))return false;
  if(values.rosterSources!==undefined && (!Array.isArray(values.rosterSources) || !values.rosterSources.every(validRosterSource)))return false;
  if(values.suggestedClasses!==undefined && (!Array.isArray(values.suggestedClasses) || !values.suggestedClasses.every(c=>classes.includes(c))))return false;
  if(values.rosterNames!==undefined && (!object(values.rosterNames) || !Object.values(values.rosterNames).every(names=>Array.isArray(names) && names.length<=4 && names.every(n=>text(n,60)))))return false;
  if(values.worldTerms!==undefined && (!validWorldSetting(values.worldTerms) || values.worldTerms.locale!==locale))return false;
  if(values.rosterReady && values.rosterPremise!==values.premise.replace(/[\p{Cc}]/gu,' ').trim())return false;
  return ['rosterReady','rosterManual','rosterModelReady'].every(k=>values[k]===undefined || typeof values[k]==='boolean');
}

// A tab-local editable pre-CREATE form, never a command or an accepted decision.
// Canonical resume must prove the original table still has no saved campaign.
export function creationDraftRecovery(storage,client,state,{scope,now=Date.now,random=globalThis.crypto}={}){
  let pending=null,serialized,identity=null,expires=null,tracked=state.creation;
  const failed=()=>{client.storageFault=true;reportCampaignEvent('STORAGE_FAILED');};
  const write=value=>{
    const next=JSON.stringify(value);if(next===serialized)return;
    try{storage?.setItem(creationDraftKey,next);serialized=next;}catch{failed();}
  };
  const clear=()=>{pending=null;identity=null;expires=null;write(null);};
  try{
    const raw=storage?.getItem(creationDraftKey)??'null';serialized=raw;
    if(raw.length>limit)throw Error('INVALID_CREATION_DRAFT');
    pending=JSON.parse(raw);
    if(pending!==null && (!object(pending) || Object.keys(pending).sort().join(',')!=='expires,gameId,id,locale,scope,values,version' ||
      pending.version!==1 || pending.gameId!==null || !text(pending.id,32) || !/^[0-9a-f]{32}$/.test(pending.id) ||
      !['RU','EN'].includes(pending.locale) || !text(pending.scope,2048) || !Number.isSafeInteger(pending.expires) ||
      !validValues(pending.values,pending.locale)))throw Error('INVALID_CREATION_DRAFT');
    if(pending && (!scope || pending.scope!==scope || pending.locale!==state.locale ||
      pending.expires<=now() || pending.expires>now()+creationDraftLifetime))clear();
  }catch{failed();clear();}
  if(client.pending)clear();
  const save=()=>{
    if(!scope || !storage)return;
    if(client.view || client.gameId!==null || client.pending){clear();return;}
    if(!client.loaded || client.busy || pending)return;
    if(tracked!==state.creation){tracked=state.creation;clear();}
    const values=Object.fromEntries(Object.entries(state.creation).filter(([k,v])=>(fields.has(k)||heroField.test(k)) && v!==undefined));
    if(!values.premise?.trim()){clear();return;}
    // An interrupted preview returns to editable text; no request/controller survives.
    if(values.rosterReady && !values.rosterModelReady && !values.rosterManual){
      values.rosterReady=false;delete values.worldTerms;delete values.rosterRoles;
    }
    if(values.rosterLocale && values.rosterLocale!==state.locale){clear();return;}
    if(values.rosterPremise && values.rosterPremise!==values.premise.replace(/[\p{Cc}]/gu,' ').trim()){
      values.rosterReady=false;values.rosterModelReady=false;values.rosterManual=false;
      delete values.rosterPremise;delete values.worldTerms;delete values.rosterRoles;
    }
    try{
      if(!validValues(values,state.locale))throw Error('INVALID_CREATION_DRAFT');
      if(expires!==null && expires<=now()){clear();return;}
      identity??=operationId(random);expires??=now()+creationDraftLifetime;
      const value={version:1,scope,gameId:null,id:identity,locale:state.locale,expires,values};
      if(JSON.stringify(value).length>limit)throw Error('INVALID_CREATION_DRAFT');
      write(value);
    }catch{failed();clear();}
  };
  return {save,clear,reconcile(){
    if(!client.loaded || client.busy)return;
    if(client.view || client.gameId!==null || client.pending){clear();return;}
    if(!pending)return;
    const draft=pending;pending=null;
    if(draft.scope!==scope || draft.locale!==state.locale || draft.expires<=now()){clear();return;}
    identity=draft.id;expires=draft.expires;
    state.creation=draft.values;tracked=state.creation;
  }};
}
