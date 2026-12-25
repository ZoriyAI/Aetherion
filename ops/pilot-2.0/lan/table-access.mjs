import { createHash, randomBytes } from 'node:crypto';
import { mkdir, readFile, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { RequestError } from './access.mjs';

const digest = data => createHash('sha256').update(data).digest('hex');
const nonce = () => randomBytes(24).toString('hex');
function check(ok, status = 400) {
  if (!ok) throw new RequestError(status);
}
function fields(body, names) {
  check(body && typeof body === 'object' && !Array.isArray(body));
  check(Object.keys(body).length === names.length && names.every(k => Object.hasOwn(body,k)));
}

// The launcher holds an exclusive lock. Pin the first configuration and browser across restarts.
async function pin(path, bytes) {
  try {
    await writeFile(path,bytes,{flag:'wx',mode:0o600});
  } catch (e) {
    if (e.code !== 'EEXIST') throw e;
    check((await readFile(path)).equals(Buffer.from(bytes)),403);
  }
}

export async function openTable(root, file, run) {
  const info = await stat(file);
  check(info.isFile() && info.size > 0 && info.size <= 65536);
  const setup = await readFile(file);
  const {id} = JSON.parse(setup);
  check(typeof id === 'string' && id.length > 0);
  const dir = join(root,'phone',digest(id));
  await mkdir(dir,{recursive:true,mode:0o700});
  const snapshot = join(dir,'table.json');
  await pin(snapshot,setup);
  const execute = (...args) => run(dir,snapshot,...args.map(String));
  await execute('init');
  return new TableAccess(dir,execute);
}

class TableAccess {
  #grant;
  #busy = false;
  constructor(dir,execute) {
    this.dir=dir;
    this.execute=execute;
  }

  async request(token,route,body) {
    check(typeof token === 'string' && /^[0-9a-f]{64}$/.test(token),403);
    check(!this.#busy,409);
    this.#busy=true;
    try {
      if (route==='status') {
        fields(body,[]);
        await pin(join(this.dir,'owner.sha256'),digest(token));
        this.#grant=null;
        return this.#handoff(await this.execute('status'));
      }
      check(route==='answer' || route==='reveal');
      fields(body,route==='answer' ? ['key','revision','choice'] : ['key','revision']);
      const owner = await readFile(join(this.dir,'owner.sha256'),'utf8').catch(()=>null);
      check(owner===digest(token),403);
      return await this.#consume(route,body);
    } finally {
      this.#busy=false;
    }
  }

  #handoff({revision,seat}) {
    check(Number.isSafeInteger(revision) && revision>=0 && Number.isInteger(seat) && seat>=0 && seat<=4,503);
    const key=nonce();
    this.#grant={key,revision,seat,operation:'reveal'};
    return {revision,seat,key};
  }

  async #consume(route,body) {
    const g=this.#grant;
    check(g && g.operation===route && body.key===g.key && body.revision===g.revision,409);
    this.#grant=null;
    if (route==='answer') {
      check(g.choices.includes(body.choice),409);
      return this.#handoff(await this.execute('answer',g.revision,body.choice));
    }
    // Rechecking the window in Kotlin prevents a delayed reveal from following a changed actor.
    const {revision,seat,phase,message,remaining,hp,targetSeat}=await this.execute('reveal',g.revision);
    check(seat===g.seat && revision===g.revision,409);
    const key=nonce();
    if (phase==='OPPORTUNITY' || phase==='SAVE') {
      const choices=phase==='SAVE' ? ['CONCENTRATION_SAVE'] : ['ACCEPT','DECLINE'];
      this.#grant={key,revision,seat,operation:'answer',choices};
      return {revision,seat,key,phase,...(phase==='OPPORTUNITY' ? {message,targetSeat} : {})};
    }
    check(phase==='MOVED' || phase==='STOPPED',503);
    return seat===0 ? {revision,seat,phase} : {revision,seat,phase,remaining,hp};
  }
}
