import {reportCampaignEvent,requireTime} from './campaign-operation.mjs';

const temporarySpeechStatus = status => [500,502,503,504].includes(status);

// Only immutable recordings and confirmed, game-bound SPEAK envelopes may use this transport.
// Reuse the caller's signal and request bytes. A retry never renews the original deadline.
export async function speechFetch(fetcher, url, options, current, clock=globalThis) {
  const {signal} = options;
  const active = () => !signal.aborted && current();
  if (!active()) throw Error('SPEECH_CANCELLED');
  let first;
  try {
    first = await fetcher(url,options);
  } catch (error) {
    // Fetch reports a broken connection as TypeError. Parsing and validation happen outside this function.
    if (error?.name !== 'TypeError' || !active()) throw error;
  }
  if (first) {
    if (!temporarySpeechStatus(first.status) || !active()) return first;
    try { first.body?.cancel()?.catch(()=>reportCampaignEvent('BODY_CANCEL_FAILED')); }
    catch { reportCampaignEvent('BODY_CANCEL_FAILED'); }
  }
  await new Promise(resolve=>{
    const done=()=>{
      clock.clearTimeout(timer);
      signal.removeEventListener('abort',done);
      resolve();
    };
    const timer=clock.setTimeout(done,350);
    signal.addEventListener('abort',done,{once:true});
    if (signal.aborted) done();
  });
  if (!active()) throw Error('SPEECH_CANCELLED');
  reportCampaignEvent('RETRY');
  const second=await fetcher(url,options);
  if (active() && second.ok) reportCampaignEvent('RETRIED');
  return second;
}

// The delivery policy can ask for a receipt, but only CampaignClient can apply a view.
export class SpeechDelivery {
  #uncertain=false;
  constructor(client,body,signal,request) {
    this.client=client;
    this.body=body;
    this.signal=signal;
    this.request=request;
  }
  #current=()=>this.client.pending===this.body && !this.client.isPendingStale(this.client.view);
  #check() {
    requireTime(this.signal);
    if (!this.#current()) throw Error('SPEECH_CANCELLED');
  }
  #send=async(url,options)=>{
    try {
      const response=await speechFetch(this.client.fetcher,url,options,this.#current);
      this.#uncertain=temporarySpeechStatus(response.status);
      return response;
    } catch (error) {
      this.#uncertain=error?.name==='TypeError';
      throw error;
    }
  };
  async deliver() {
    const {body,client,signal,request}=this;
    if (body.verb!=='SPEAK' || body.input?.confirmed!==true || !body.gameId || body!==client.pending) {
      return request(body,client.fetcher,signal);
    }
    const snapshot=JSON.parse(JSON.stringify(body));
    try {
      const result=await request(snapshot,this.#send,signal);
      this.#check();
      if (result.view?.revision!==snapshot.expected+1) throw Error('INVALID_RESPONSE');
      return result;
    } catch (error) {
      this.#check();
      if (!this.#uncertain) throw error;
      // Neither a failed read nor another action at the table can acknowledge these words.
      const {gameId,...checkSpeech}=snapshot;
      reportCampaignEvent('PROBE');
      let read;
      try { read=await request({gameId,checkSpeech},client.fetcher,signal); }
      catch (probeError) {
        this.#check();
        reportCampaignEvent('PROBE_FAILED');
        if (probeError?.message==='INVALID_RESPONSE') throw probeError;
        throw error;
      }
      this.#check();
      if (read.speechReceipt) { reportCampaignEvent('RECEIPT'); return read; }
      if (read.view?.revision!==snapshot.expected || read.view?.seat!==snapshot.seat) {
        return {...read,unconfirmed:true};
      }
      throw error;
    }
  }
}
