/** Transport boundary. The server chooses the authenticated seat and all available actions. */
export type Payload = Readonly<Record<string,unknown>>;
type Command = Readonly<{
  protocolVersion:'2.0', type:'COMMAND', campaignId:string, actorId:string, turnId:string,
  stateVersion:number, payload:Payload
}>;
type Envelope = {
  protocolVersion:'2.0'; type:'WELCOME'|'STATE_SNAPSHOT'|'DOMAIN_EVENTS'|'COMMAND_REJECTED'|'PONG';
  campaignId:string; actorId:string; stateVersion:number; lastEventSeq:number;
  turnId?:string; payload:Payload
};
const validVersion = (n: number) => Number.isSafeInteger(n) && n >= 0;
const plain = (v: unknown): v is Payload => !!v && typeof v === 'object' && !Array.isArray(v);
export {validateGuestItem} from './browser/guest.mjs';

export class MobileSessionClient {
  #campaign:string;
  #seat:string;
  #turn:string | undefined;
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
    const operationId=operationUuid();
    this.#pending=Object.freeze({
      protocolVersion:'2.0',type:'COMMAND',campaignId:this.#campaign,actorId:this.#seat,
      turnId:this.#turn ?? operationId,stateVersion:this.#version,
      payload:Object.freeze({actionId,operationId,args:structuredClone(args)}),
    });
    return structuredClone(this.#pending);
  }

  retry():Command {
    if(this.#syncing || !this.#pending || this.#pending.stateVersion!==this.#version) throw Error('RECONCILE_REQUIRED');
    return structuredClone(this.#pending);
  }

  reconcileStalePending():boolean {
    if(this.#syncing || !this.#pending || this.#pending.stateVersion===this.#version) return false;
    this.#pending=undefined;
    return true;
  }

  receive(frame:Envelope):'ignored'|'resume'|'applied' {
    if(frame.protocolVersion!=='2.0'||frame.actorId!==this.#seat||frame.campaignId!==this.#campaign||
        !validVersion(frame.stateVersion)||!validVersion(frame.lastEventSeq)||!plain(frame.payload)||
        frame.stateVersion<this.#version||frame.lastEventSeq<this.#seq) return 'ignored';
    const ack=frame.payload.ackOperationId;
    const matchesPending=ack!==undefined && ack===this.#pending?.payload.operationId;
    if (frame.type==='COMMAND_REJECTED' && !matchesPending) return 'ignored';
    if(frame.type==='DOMAIN_EVENTS'){
      if(frame.lastEventSeq===this.#seq) return 'ignored';
      if(this.#syncing||frame.lastEventSeq!==this.#seq+1){ this.#syncing=true;return 'resume'; }
    } else if(frame.type==='COMMAND_REJECTED'){
      if(!ack) return 'ignored';
      this.#pending=undefined;
      this.#syncing=true;
      return 'resume';
    } else if(frame.type==='PONG') return 'applied';
    else if(frame.type!=='STATE_SNAPSHOT'&&frame.type!=='WELCOME') return 'ignored';
    if(frame.turnId) this.#turn=frame.turnId;
    this.#version=frame.stateVersion;
    this.#seq=frame.lastEventSeq;
    this.#syncing=false;
    if(matchesPending) this.#pending=undefined;
    return 'applied';
  }
}

// LAN HTTP does not expose randomUUID in all browsers. Keep a single UUIDv4 per user action.
export function operationUuid():string {
  const bytes=crypto.getRandomValues(new Uint8Array(16));
  bytes[6]=(bytes[6]&15)|64;
  bytes[8]=(bytes[8]&63)|128;
  return Array.from(bytes,(value,i)=>([4,6,8,10].includes(i)?'-':'')+value.toString(16).padStart(2,'0')).join('');
}
