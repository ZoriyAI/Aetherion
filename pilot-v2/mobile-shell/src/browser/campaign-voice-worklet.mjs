// The output stays silent. Never monitor the microphone through the phone speaker.
class TableInput extends AudioWorkletProcessor {
  constructor() {
    super();
    this.buffer=new Float32Array(4096);
    this.used=0;
    this.done=false;
    this.port.onmessage=()=>{
      this.done=true;
      if (this.used) this.port.postMessage(this.buffer.slice(0,this.used));
      this.port.postMessage(null);
    };
  }
  process(inputs) {
    if (this.done) return false;
    const mono=inputs[0]?.[0];
    if (mono) for (const sample of mono) {
      this.buffer[this.used++]=sample;
      if (this.used===this.buffer.length) {
        this.port.postMessage(this.buffer);
        this.used=0;
      }
    }
    return true;
  }
}
registerProcessor('table-input',TableInput);
