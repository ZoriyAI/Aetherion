// Authorization for synthetic item inspections only. No model, campaign path or role comes from the browser.
import { createHash, randomBytes } from 'node:crypto';
import { mkdir, readFile, writeFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';

const key = () => randomBytes(32).toString('hex');
const hash = value => createHash('sha256').update(value).digest('hex');
const validKey = /^[0-9a-f]{64}$/;
const samples = new Set(['staff','baton','key','pouch']);
export class RequestError extends Error {
  constructor(status) { super('Request denied'); this.status = status; }
}
const requireThat = (ok,status=403) => { if (!ok) throw new RequestError(status); };

export function browserCookie(raw = '', name = 'aetherionEntry') {
  const fields = raw.split(';').map(s => s.trim()).filter(s => s.startsWith(name+'='));
  const value = fields[0]?.slice(name.length+1);
  if (fields.length !== 1 || !validKey.test(value)) return null;
  return value;
}

function command(input, names) {
  const {operationId,stateVersion} = input;
  requireThat(typeof operationId === 'string' && /^[0-9a-f]{32}$/.test(operationId),400);
  requireThat(Number.isSafeInteger(stateVersion) && stateVersion >= 0,400);
  const allowed = ['operationId','stateVersion',...names];
  requireThat(Object.keys(input).length === allowed.length && allowed.every(k => Object.hasOwn(input,k)),400);
}

// A fresh browser owns its own saves without any sign-in step. Only a digest reaches disk.
// There is one optional, read-only exhibit on the local table. It expires on restart.
export class ItemAccess {
  #table = null;
  #operations = new Map();
  #inflight = new Map();
  constructor(root,project) { this.root=root; this.project=project; }
  async request(token, route, body) {
    requireThat(typeof token === 'string' && validKey.test(token));
    requireThat(body && typeof body === 'object' && !Array.isArray(body),400);
    const who = hash(token);
    requireThat(typeof body.operationId==='string' && /^[0-9a-f]{32}$/.test(body.operationId),400);
    const id=who+':'+body.operationId;
    const signature=JSON.stringify([route,body]);
    const previous=this.#operations.get(id);
    if(previous) {
      requireThat(previous.signature===signature,409);
      return previous.result;
    }
    if (this.#inflight.has(id)) {
      const pending=this.#inflight.get(id);
      requireThat(pending.signature===signature,409);
      return pending.result;
    }
    requireThat(this.#inflight.size < 12,429);
    const result=this.#route(who,route,body);
    this.#inflight.set(id,{signature,result});
    try {
      const value=await result;
      if(route==='show'||route==='hide'){
        this.#operations.set(id,{signature,result:value});
        if(this.#operations.size>1024) this.#operations.delete(this.#operations.keys().next().value);
      }
      return value;
    } finally { this.#inflight.delete(id); }
  }

  async #route(who, route, input) {
    if (route==='create') return this.#create(who,input);
    if (route==='watch') {
      command(input,[]);
      const shown=this.#table;
      requireThat(shown && shown.owner!==who);
      const view=await this.#open(shown.session,'p2');
      requireThat(shown===this.#table,409);
      return {labels:view.labels,stateVersion:view.stateVersion};
    }
    if (route==='list') {
      command(input,[]);
      const entries=await readdir(this.root,{withFileTypes:true});
      const sessions=[];
      for(const entry of entries) {
        if(!entry.isDirectory() || !validKey.test(entry.name)) continue;
        const grant=await this.#grant(entry.name);
        if(grant?.owner===who && grant.ready) sessions.push({
          session:entry.name,item:grant.item,stateVersion:grant.ready,
          created:grant.created??null,shown:this.#table?.session===entry.name
        });
      }
      sessions.sort((a,b)=>(b.created??0)-(a.created??0));
      return {sessions,canWatch:Boolean(this.#table && this.#table.owner!==who)};
    }
    command(input,['session']);
    const grant=await this.#grant(input.session);
    requireThat(grant?.ready && grant.owner===who);
    requireThat(grant.ready===input.stateVersion,409);
    if(route==='inspect') {
      const view=await this.#open(input.session,'p1');
      requireThat(view.stateVersion===input.stateVersion,409);
      return {...view,shown:this.#table?.session===input.session};
    }
    requireThat(route==='show'||route==='hide',400);
    requireThat(!this.#table || this.#table.owner===who,409);
    if(route==='show') this.#table={session:input.session,owner:who};
    else if(this.#table?.session===input.session) this.#table=null;
    return {shown:this.#table?.session===input.session};
  }

  #opening = new Map();
  async #open(session,role,item) {
    const pending=this.#opening.get(session);
    if(pending) await pending.catch(()=>{});
    if(this.#opening.has(session)) return this.#open(session,role,item);
    const task=this.#project(session,role,item);
    this.#opening.set(session,task);
    try { return await task; }
    finally { this.#opening.delete(session); }
  }

  async #grant(session) {
    requireThat(typeof session === 'string' && validKey.test(session),400);
    try {
      const grant=JSON.parse(await readFile(join(this.root,session,'reservation.json'),'utf8'));
      requireThat(samples.has(grant.item) && validKey.test(grant.owner));
      const ready=await readFile(join(this.root,session,'ready'),'utf8').catch(e => {
        if (e.code!=='ENOENT') throw e;
      });
      if(ready!==undefined) requireThat(/^[1-9]\d*$/.test(ready) && Number.isSafeInteger(Number(ready)),409);
      return {...grant,ready:ready===undefined ? null : Number(ready)};
    } catch (e) { if(e.code==='ENOENT') return null; throw e; }
  }

  async #project(session,role,createItem) {
    const view = await this.project(join(this.root,session),role,createItem);
    requireThat(Number.isSafeInteger(view.version) && view.version > 0,503);
    const result={session,stateVersion:view.version,labels:{}};
    for (const lang of ['RU','EN']) {
      const label=view.labels?.[lang];
      requireThat(typeof label?.name === 'string' && typeof label.description === 'string',503);
      result.labels[lang]={name:label.name,description:label.description};
    }
    if (role==='p1') result.details=view.details;
    else requireThat(!Object.hasOwn(view,'details'),503);
    return result;
  }

  async #create(who,input) {
    command(input,['item']);
    requireThat(samples.has(input.item) && input.stateVersion === 0,400);
    const session=hash(who + ':' + input.operationId);
    const dir=join(this.root,session);
    await mkdir(dir,{recursive:true,mode:0o700});
    const previous=await this.#grant(session);
    if(previous) requireThat(previous.owner===who && previous.item===input.item,409);
    else await writeFile(join(dir,'reservation.json'),JSON.stringify({owner:who,item:input.item,created:Date.now()}),{flag:'wx',mode:0o600});
    // A lost response may leave a committed database. WifiEntry resumes before considering the recipe.
    const view=await this.#open(session,'p1',previous?.ready ? undefined : input.item);
    if(previous?.ready) requireThat(previous.ready===view.stateVersion,409);
    else await publishReady(dir,view.stateVersion);
    return {...view,shown:this.#table?.session===session};
  }

}

// Never replace a different marker or accept an incomplete publication as a replay.
async function publishReady(dir,version) {
  const path=join(dir,'ready');
  try {
    await writeFile(path,String(version),{flag:'wx',mode:0o600});
  } catch(error) {
    if(error.code!=='EEXIST') throw error;
    requireThat(await readFile(path,'utf8')===String(version),409);
  }
}

export function freshSeat() {
  return 'aetherionEntry='+key()+'; Path=/; HttpOnly; SameSite=Lax; Max-Age=2592000';
}
