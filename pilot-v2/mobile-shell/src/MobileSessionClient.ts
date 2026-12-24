/** Transport boundary. The server chooses the authenticated seat and all available actions. */
export type Payload = Readonly<Record<string,unknown>>;
type Command = Readonly<{
  protocolVersion:'2.0', type:'COMMAND', campaignId:string, actorId:string, turnId:string,
  stateVersion:number, payload:Payload
}>;
type Envelope = {
  protocolVersion:'2.0'; type:'STATE_SNAPSHOT'|'DOMAIN_EVENTS'|'COMMAND_REJECTED';
  campaignId:string; actorId:string; stateVersion:number; lastEventSeq:number;
  turnId?:string; payload:Payload
};
const validVersion = (n: number) => Number.isSafeInteger(n) && n >= 0;
const plain = (v: unknown): v is Payload => !!v && typeof v === 'object' && !Array.isArray(v);
function only(x:unknown, keys:string[]): x is Payload {
  return plain(x) && Object.keys(x).length===keys.length && keys.every(k=>Object.hasOwn(x,k));
}

/** Closed allowlist for the item fixture only. No speculative parsing of arbitrary game frames. */
export function validateGuestItem(input:unknown) {
  if (!only(input,['session','stateVersion','labels']) || typeof input.session !== 'string' ||
      !/^[a-f0-9]{64}$/.test(input.session) || typeof input.stateVersion !== 'number' ||
      !validVersion(input.stateVersion) || !only(input.labels,['RU','EN'])) throw Error('INVALID_GUEST_PROJECTION');
  for (const label of Object.values(input.labels)) {
    if (!only(label,['name','description']) || typeof label.name!=='string' || typeof label.description!=='string') {
      throw Error('INVALID_GUEST_PROJECTION');
    }
  }
  return input;
}

export class MobileSessionClient {
  #campaign:string;
  #seat:string;
  #version=0;
  #seq=0;
  #pending:Command | undefined;
  #syncing=true;
  constructor(campaignId: string, actorId: string) {
    if (!campaignId.trim() || !actorId.trim()) throw Error('MISSING_CONTEXT');
    this.#campaign=campaignId;
    this.#seat=actorId;
  }

  resume() {
    this.#syncing=true;
    return {protocolVersion:'2.0',type:'RESUME',campaignId:this.#campaign,actorId:this.#seat,
      stateVersion:this.#version,lastEventSeq:this.#seq,payload:{}} as const;
  }

  command(actionId:string,args:Payload={}):Command {
    if (this.#syncing || this.#pending || !actionId.trim()) throw Error('AWAITING_SNAPSHOT_OR_ACK');
    const operationId=crypto.randomUUID();
    this.#pending=Object.freeze({
      protocolVersion:'2.0',type:'COMMAND',campaignId:this.#campaign,actorId:this.#seat,
      turnId:operationId,stateVersion:this.#version,
      payload:Object.freeze({actionId,operationId,args:structuredClone(args)}),
    });
    return structuredClone(this.#pending);
  }

  retry():Command {
    if(this.#syncing || !this.#pending || this.#pending.stateVersion!==this.#version) throw Error('RECONCILE_REQUIRED');
    return structuredClone(this.#pending);
  }

  receive(frame:Envelope):'ignored'|'resume'|'applied' {
    if(frame.protocolVersion!=='2.0'||frame.actorId!==this.#seat||frame.campaignId!==this.#campaign||
        !validVersion(frame.stateVersion)||!validVersion(frame.lastEventSeq)||!plain(frame.payload)||
        frame.stateVersion<this.#version||frame.lastEventSeq<this.#seq) return 'ignored';
    const ack=frame.payload.ackOperationId;
    if (ack!==undefined && (ack!==this.#pending?.turnId || (frame.turnId!==undefined && frame.turnId!==ack))) return 'ignored';
    if(frame.type==='DOMAIN_EVENTS'){
      if(frame.lastEventSeq===this.#seq) return 'ignored';
      if(this.#syncing||frame.lastEventSeq!==this.#seq+1){ this.#syncing=true;return 'resume'; }
    } else if(frame.type==='COMMAND_REJECTED'){
      if(!ack) return 'ignored';
      this.#pending=undefined;
      this.#syncing=true;
      return 'resume';
    } else if(frame.type!=='STATE_SNAPSHOT') return 'ignored';
    this.#version=frame.stateVersion;
    this.#seq=frame.lastEventSeq;
    this.#syncing=false;
    if(ack!==undefined) this.#pending=undefined;
    return 'applied';
  }
}
