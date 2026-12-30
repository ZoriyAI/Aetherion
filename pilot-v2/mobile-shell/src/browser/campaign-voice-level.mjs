// Speech-only playback policy. Offline lookahead keeps attacks intact without
// a hard clipper or a live processor whose timing differs between browsers.
const levelPolicy = Object.freeze({targetRmsDb:-12, silenceDb:-55, maxBoostDb:12,
  peakDb:-1.5, attackSeconds:0.003, releaseSeconds:0.015, blockSeconds:0.02});
const amplitude = db=>10**(db/20);

function speechRms(channels, sampleRate) {
  const width=Math.max(1,Math.round(sampleRate*levelPolicy.blockSeconds));
  const energies=[];
  for (let start=0;start<channels[0].length;start+=width) {
    let sum=0;
    const end=Math.min(start+width,channels[0].length);
    for (const channel of channels) for (let i=start;i<end;i++) sum+=channel[i]**2;
    energies.push({energy:sum/((end-start)*channels.length),count:end-start});
  }
  const loudest=energies.reduce((peak,x)=>Math.max(peak,x.energy),0);
  const gate=Math.max(amplitude(levelPolicy.silenceDb)**2,loudest/100);
  let sum=0,count=0;
  for (const block of energies) if (block.energy>gate) {
    sum+=block.energy*block.count;count+=block.count;
  }
  return count ? Math.sqrt(sum/count) : 0;
}

function limit(channels, sampleRate, boost) {
  const ceiling=amplitude(levelPolicy.peakDb),length=channels[0].length;
  const gain=new Float32Array(length);
  // A reverse attack anticipates each peak; a forward release never exceeds
  // that safe gain. Stereo channels share the same envelope and retain balance.
  const attack=Math.exp(-1/(sampleRate*levelPolicy.attackSeconds));
  const release=Math.exp(-1/(sampleRate*levelPolicy.releaseSeconds));
  let next=1;
  for (let i=length-1;i>=0;i--) {
    let peak=0;
    for (const channel of channels) peak=Math.max(peak,Math.abs(channel[i])*boost);
    next=Math.min(1,peak ? ceiling/peak : 1,1-(1-next)*attack);
    gain[i]=next;
  }
  let previous=gain[0]??1;
  for (let i=0;i<length;i++) {
    previous=Math.min(gain[i],1-(1-previous)*release);
    for (const channel of channels) channel[i]*=boost*previous;
  }
}

// Four-phase windowed-sinc reconstruction checks inter-sample peaks as well as
// stored sample peaks. Extra 0.4 dB headroom covers reconstruction differences.
function reconstructedPeak(channels) {
  let peak=0;
  for (const channel of channels) {
    for (let i=0;i<channel.length;i++) peak=Math.max(peak,Math.abs(channel[i]));
    for (const phase of [0.25,0.5,0.75]) {
      const taps=[];
      for (let j=-7;j<=8;j++) {
        const x=phase-j;
        taps.push(Math.sin(Math.PI*x)/(Math.PI*x)*Math.sin(Math.PI*x/8)/(Math.PI*x/8));
      }
      const total=taps.reduce((sum,x)=>sum+x,0);
      for (let i=0;i<channel.length;i++) {
        let value=0;
        for (let j=0;j<taps.length;j++) value+=(channel[i+j-7]??0)*taps[j]/total;
        peak=Math.max(peak,Math.abs(value));
      }
    }
  }
  return peak;
}

export function levelSpeechBuffer(buffer) {
  if (!buffer || !Number.isInteger(buffer.numberOfChannels) || buffer.numberOfChannels<1 ||
    !Number.isFinite(buffer.sampleRate) || buffer.sampleRate<=0) throw Error('VOICE_INVALID_AUDIO');
  const channels=Array.from({length:buffer.numberOfChannels},(_,i)=>buffer.getChannelData(i));
  for (const channel of channels) for (const value of channel) {
    if (!Number.isFinite(value)) throw Error('VOICE_INVALID_AUDIO');
  }
  const rms=speechRms(channels,buffer.sampleRate);
  if (!rms) return buffer; // Silence and a noise-only floor must never be amplified.
  const original=channels.map(channel=>channel.slice());
  let spent=1,measured=rms;
  // Re-measure after compression: a single near-full-scale consonant must not
  // force the entire sentence to stay quiet. Bound total makeup gain to 12 dB.
  for (let pass=0;pass<4;pass++) {
    const boost=Math.min(amplitude(levelPolicy.maxBoostDb)/spent,amplitude(levelPolicy.targetRmsDb)/measured);
    spent*=boost;
    // Re-render from the original PCM: limiting the previous pass compounds
    // attenuation and spends the makeup budget recovering earlier envelopes.
    channels.forEach((channel,index)=>channel.set(original[index]));
    limit(channels,buffer.sampleRate,spent);
    measured=speechRms(channels,buffer.sampleRate);
  }
  const peak=reconstructedPeak(channels),ceiling=amplitude(levelPolicy.peakDb);
  if (peak>ceiling) for (const channel of channels) {
    for (let i=0;i<channel.length;i++) channel[i]*=ceiling/peak;
  }
  return buffer;
}
