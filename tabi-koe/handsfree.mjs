// One active mic. Replies are half-duplex so the recognizer cannot hear playback.
const supported=()=>window.isSecureContext&&navigator.mediaDevices?.getUserMedia&&
 (window.AudioContext||window.webkitAudioContext)&&window.AudioWorkletNode&&window.Worker&&window.DecompressionStream;
const release=media=>media?.getTracks().forEach(t=>t.stop());
export class HandsFree {
 constructor(hooks){this.h=hooks;this.job=null;this.idle=null;this.lastTurn=0}
 get active(){return !!this.job}
 get phase(){return this.job?.phase||'idle'}
 update(s,phase,info){
  if(s!==this.job)return;
  s.phase=phase;this.h.state(phase,info);
 }
 discard(){
  if(this.idle){
   clearTimeout(this.idle.expiry);this.idle.worker.terminate();this.idle=null;
  }
 }
 stop(reason=''){
  const s=this.job;if(!s)return;
  this.job=null;
  clearTimeout(s.timer);clearTimeout(s.watch);clearTimeout(s.resumeTimer);
  s.mic?.disconnect();s.src?.disconnect();
  if(s.mic)s.mic.port.onmessage=null;
  if(s.context){s.context.onstatechange=null;s.context.close().catch(()=>{})}
  release(s.media);s.lock?.release().catch(()=>{});
  if(!reason&&s.ready&&!s.cached&&!document.hidden&&s.phase!=='decoding'){
   this.discard();
   const worker=s.worker;worker.onmessage=null;worker.onerror=()=>this.discard();
   worker.postMessage({type:'hold'});
   this.idle={worker,expiry:setTimeout(()=>this.discard(),180000)};
  }else s.worker?.terminate();
  this.h.stopped(reason);
 }
 watch(s,ms,reason){
  clearTimeout(s.watch);s.watch=setTimeout(()=>{if(this.job===s)this.stop(reason)},ms);
 }
 async start(){
  if(this.active)return;
  if(!supported()){this.h.stopped('unsupported');return}
  const s=this.job={turn:0,accept:false};this.update(s,'permission');
  try{
   const Audio=window.AudioContext||window.webkitAudioContext;
   s.context=new Audio({latencyHint:'interactive'});
   const resume=s.context.resume();resume.catch(()=>{});
   const media=await navigator.mediaDevices.getUserMedia({audio:{channelCount:1,echoCancellation:true,noiseSuppression:true,autoGainControl:true},video:false});
   if(s!==this.job){release(media);return}
   s.media=media;s.track=media.getAudioTracks()[0];s.track.enabled=false;
   s.track.onended=()=>{if(s===this.job)this.stop('lost')};
   this.update(s,'starting');this.watch(s,90000,'loading');
   await resume;
   if(this.job!==s)return;
   if(!s.context.audioWorklet)throw Error('worklet');
   await s.context.audioWorklet.addModule('./voice/mic.js');
   if(s!==this.job)return;
   s.src=s.context.createMediaStreamSource(s.media);
   s.mic=new AudioWorkletNode(s.context,'tabi-mic',{numberOfInputs:1,numberOfOutputs:1,outputChannelCount:[1]});
   s.src.connect(s.mic);s.mic.connect(s.context.destination);
   s.mic.onprocessorerror=()=>{if(s===this.job)this.stop('lost')};
   s.mic.port.onmessage=({data})=>{
    if(!s.accept||this.job!==s||s.turn!==data.turn)return;
    if(s.awaiting){clearTimeout(s.watch);s.awaiting=false}
    s.worker.postMessage(data,[data.samples.buffer]);
   };
   const warm=this.idle;this.idle=null;
   if(warm)clearTimeout(warm.expiry);
   s.worker=warm?.worker||new Worker('./voice/asr-worker.js');
   s.worker.onmessage=({data})=>{if(s===this.job)this.message(s,data)};
   s.worker.onerror=()=>{if(s===this.job)this.stop('runtime')};
   if(warm)this.message(s,{type:'ready',cached:false});
   else s.worker.postMessage({type:'load',...this.h.models?.()});
   if(navigator.wakeLock?.request)navigator.wakeLock.request('screen').then(lock=>{
    if(this.job===s)s.lock=lock;else lock.release().catch(()=>{});
   }).catch(()=>{});
   s.context.onstatechange=()=>{
    if(s!==this.job||!s.accept||s.context.state==='running')return;
    clearTimeout(s.resumeTimer);
    s.resumeTimer=setTimeout(()=>{
     if(s===this.job&&s.accept&&s.context.state!=='running')this.stop('lost');
    },1800);
   };
  }catch(e){
   if(this.job===s)this.stop(['NotAllowedError','SecurityError'].includes(e.name)?'denied':e.name==='NotFoundError'?'nomic':'lost');
  }
 }
 message(s,d){
  if(d.type==='failure'){this.stop(d.reason);return}
  if(d.type==='loading'){
   this.watch(s,d.phase==='init'?60000:120000,'loading');
   this.update(s,d.phase,d.progress);return;
  }
  if(d.type==='ready'){
   clearTimeout(s.watch);s.ready=true;s.cached=d.cached;this.h.cache(d.cached);this.arm(s);return;
  }
  if(d.turn!==s.turn)return;
  if(d.type==='hearing'&&s.accept){this.watch(s,24000,'stalled');this.update(s,'hearing');return}
  if(d.type==='decoding'&&s.accept){
   this.hold();this.watch(s,35000,'stalled');this.update(s,'decoding');return;
  }
  if(d.type==='sentence'&&s.phase==='decoding'){
   clearTimeout(s.watch);
   if(!d.side||!d.source){this.h.skipped(d.tooLong);this.next(250);return}
   this.update(s,'translating',d.side);this.h.sentence(d.side,d.source);
  }
 }
 hold(){
  const s=this.job;if(!s)return;
  clearTimeout(s.timer);clearTimeout(s.watch);s.accept=false;
  if(s.track)s.track.enabled=false;
  s.mic?.port.postMessage({turn:null});s.worker?.postMessage({type:'hold'});
 }
 async arm(s){
  if(s!==this.job||!s.ready)return;
  if(document.hidden||s.track.readyState!=='live'){this.stop('lost');return}
  if(this.h.speaking()){this.next(200);return}
  try{
   this.watch(s,8500,'lost');
   if(s.context.state!=='running')await s.context.resume();
   if(s!==this.job)return;
   s.turn=++this.lastTurn;s.track.enabled=true;s.awaiting=true;s.accept=true;
   s.worker.postMessage({type:'arm',turn:s.turn});
   s.mic.port.postMessage({turn:s.turn});
   this.update(s,'listening');
  }catch{if(this.job===s)this.stop('lost')}
 }
 next(delay=550){
  const s=this.job;if(!s||!s.ready)return;
  this.hold();this.update(s,'pause');
  s.timer=setTimeout(()=>this.arm(s),delay);
 }
 playback(){
  const s=this.job;if(!s?.ready)return;
  this.hold();this.update(s,'playing');
 }
}
