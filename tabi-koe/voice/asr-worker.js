// Local speech processing. Audio never enters any fetch request.
importScripts('cache.js','model.js','hant.js','sherpa-onnx-asr.js','sherpa-onnx-vad.js');
const ORIGIN='https://huggingface.co/';
const SOURCES=[
 [ORIGIN+'csukuangfj/sherpa-onnx-sense-voice-zh-en-ja-ko-yue-2024-07-17/resolve/2365baeacb507f821a0c8120fcee3d484dba7a07/model.int8.onnx',0],
 [ORIGIN+'cormort/sherpa-sensevoice/resolve/3b7569e74597c49830c6d7c657d2d5d5ef035627/sherpa-onnx-wasm-main-vad-asr.data',315894]
];
const send=(type,extra={})=>self.postMessage({type,...extra});
const keyFor=n=>HASHES[n];
let engine,detector,turn=null,detected=false,started=false,errored=false;
function fail(reason){
 if(errored)return;
 errored=true;turn=null;send('failure',{reason});
}
async function correct(bytes,i){
 if(bytes.length!==Math.min(PART_SIZE,MODEL_BYTES-i*PART_SIZE))return false;
 const raw=await crypto.subtle.digest('SHA-256',bytes);
 return Array.from(new Uint8Array(raw),n=>n.toString(16).padStart(2,'0')).join('')===HASHES[i];
}
async function readCache(cache,output){
 if(!cache)return false;
 for(let i=0;i<HASHES.length;i++){
  const r=await cache.read(keyFor(i));if(!r)return false;
  const part=new Uint8Array(r);
  if(!await correct(part,i)){await cache.clear();return false}
  output.set(part,i*PART_SIZE);
  send('loading',{phase:'cache',progress:Math.floor(100*(i+1)/HASHES.length)});
 }
 return true;
}
async function download(url,skip,output,cache){
 let t,controller=new AbortController(),pos=0,part=0,boundary=PART_SIZE,last=-1;
 function resetWatch(){clearTimeout(t);t=setTimeout(()=>controller.abort(),50000)}
 resetWatch();
 try{
  const response=await fetch(url,{credentials:'omit',referrerPolicy:'no-referrer',signal:controller.signal});
  if(!response.ok||!response.body)throw Error('fetch');
  const reader=response.body.getReader();
  while(pos<MODEL_BYTES){
   const {value,done}=await reader.read();
   if(done)break;
   resetWatch();
   const offset=Math.min(skip,value.length);skip-=offset;
   if(pos+value.length-offset>MODEL_BYTES)throw Error('size');
   output.set(value.subarray(offset),pos);pos+=value.length-offset;
   const percent=Math.floor(100*pos/MODEL_BYTES);
   if(percent!==last){send('loading',{phase:'fetch',progress:percent});last=percent}
   while(pos>=boundary&&part<HASHES.length){
    const view=output.subarray(part*PART_SIZE,boundary);
    if(!await correct(view,part))throw Error('integrity');
    if(cache)try{await cache.put(keyFor(part),view.slice().buffer)}catch{try{await cache.clear()}catch{}cache=null}
    part++;boundary=Math.min(MODEL_BYTES,(part+1)*PART_SIZE);
   }
  }
  if(pos!==MODEL_BYTES||part!==HASHES.length)throw Error('size');
  try{await reader.cancel()}catch{}
  return !!cache;
 }finally{clearTimeout(t);controller.abort()}
}
async function acquire(options){
 let cache=null;
 try{cache=await modelCache()}catch{}
 try{
 const buffer=new Uint8Array(MODEL_BYTES);
 if(options.file){
  for(let i=0;i<HASHES.length;i++){
   const part=new Uint8Array(await options.file.slice(PART_SIZE*i,PART_SIZE*(i+1)).arrayBuffer());
   if(!await correct(part,i))throw Error('offline');
   buffer.set(part,PART_SIZE*i);send('loading',{phase:'cache',progress:Math.floor((i+1)*100/HASHES.length)});
  }
  return {buffer,cached:false};
 }
 try{if(await readCache(cache,buffer))return {buffer,cached:true}}catch{}
 if(options.local)throw Error('offline');
 send('loading',{phase:'fetch',progress:0});
 for(const [url,skip] of SOURCES){
  try{return {buffer,cached:await download(url,skip,buffer,cache)}}catch(e){
   if(e.message==='integrity')break;
  }
 }
 throw Error('download');
 }finally{cache?.close()}
}
async function asset(path,zip=false){
 const r=await fetch(path);
 if(!r.ok||!r.body)throw Error('asset');
 if(!zip)return new Uint8Array(await r.arrayBuffer());
 const bytes=await new Response(r.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
 return new Uint8Array(bytes);
}
async function boot(options){
 if(!self.DecompressionStream||!self.WebAssembly||!self.crypto?.subtle)throw Error('unsupported');
 const [runtime,vad,tokens]=await Promise.all([asset('runtime.bin',true),asset('vad.bin',true),asset('tokens.txt')]);
 await new Promise((resolve,reject)=>{
  self.Module={wasmBinary:runtime,onRuntimeInitialized:resolve,onAbort:()=>{fail('runtime');reject(Error('runtime'))},print:()=>{},printErr:()=>{}};
  importScripts('runtime.js');
 });
 Module.FS_createDataFile('/','vad.onnx',vad,true,false,true);
 detector=createVad(Module,{sileroVad:{model:'/vad.onnx',threshold:.52,minSilenceDuration:.73,minSpeechDuration:.19,windowSize:512,maxSpeechDuration:17},numThreads:1,debug:0,bufferSizeInSeconds:35,sampleRate:16000,provider:'cpu'});
 Module.FS_unlink('/vad.onnx');
 if(!detector.handle)throw Error('runtime');
 let weights=await acquire(options);
 const cached=weights.cached;
 send('loading',{phase:'init',progress:100,cached});
 Module.FS_createDataFile('/','tokens.txt',tokens,true,false,true);
 Module.FS_createDataFile('/','sense-voice.onnx',weights.buffer,true,false,true);
 weights=null;
 engine=new OfflineRecognizer({modelConfig:{tokens:'/tokens.txt',senseVoice:{model:'/sense-voice.onnx',language:'auto',useInverseTextNormalization:1},debug:0,numThreads:1,provider:'cpu'}},Module);
 Module.FS_unlink('/tokens.txt');Module.FS_unlink('/sense-voice.onnx');
 if(!engine.handle)throw Error('runtime');
 send('ready',{cached});
}
function interpret(output){
 const raw=String(output.text||'').replace(/<\|[^|]*\|>/g,'').trim();
 const code=String(output.lang||'').replace(/[<>|]/g,'').toLowerCase();
 if(!raw||!/[\p{L}\p{N}]/u.test(raw)||raw.length>490||output.event&& !/Speech|Event_UNK/i.test(output.event))return {};
 let side;
 if(code==='ja'||code==='jp')side='ja';
 else if(code==='yue'||code==='zh')side='hk';
 else return {};
 // Kana is a strong indication even if a short Japanese phrase is tagged Chinese.
 if(/[ぁ-ゖァ-ヺ]/.test(raw))side='ja';
 if(side==='hk'&&!/[\u3400-\u9fff]/.test(raw))return {};
 const source=side==='ja'?raw:Array.from(raw,ch=>HANT[ch]||ch).join('');
 return {side,source,language:code};
}
function handleChunk(data){
 if(!detector||turn===null||data.turn!==turn)return;
 detector.acceptWaveform(data.samples);
 if(!detected&&detector.isDetected()){detected=true;send('hearing',{turn})}
 if(detector.isEmpty())return;
 const id=turn;turn=null;
 const seg=detector.front();detector.pop();detector.clear();detector.reset();
 send('decoding',{turn:id});
 if(seg.samples.length>16.95*16000){send('sentence',{turn:id,tooLong:true});return}
 const stream=engine.createStream();
 try{
  stream.acceptWaveform(16000,seg.samples);engine.decode(stream);
  const answer=interpret(engine.getResult(stream));
  send('sentence',{turn:id,...answer});
 }finally{stream.free();seg.samples.fill(0)}
}
self.onmessage=({data})=>{
 if(errored)return;
 try{
  if(data.type==='load'&&!started){started=true;boot(data).catch(e=>fail(e.message));return}
  if(data.type==='arm'&&engine){detector.clear();detector.reset();detected=false;turn=data.turn;return}
  if(data.type==='hold'){turn=null;detector?.clear();detector?.reset();return}
  if(data.type==='chunk')handleChunk(data);
 }catch{fail('runtime')}
};
