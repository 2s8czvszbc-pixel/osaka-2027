import '../voice/cache.js';
import '../voice/model.js';
import {compact,createTranslator,digest,partSize} from './inference.mjs';
let spec,text,models;
const a=globalThis.SpeechMeta;
const speech={db:'tabikoe-voice-1',name:'voice',full:a.size,step:a.step,hashes:a.hashes,keys:a.hashes,url:'https://huggingface.co/csukuangfj/sherpa-onnx-sense-voice-zh-en-ja-ko-yue-2024-07-17/resolve/2365baeacb507f821a0c8120fcee3d484dba7a07/model.int8.onnx'};
const init=fetch('./spec.json').then(r=>r.json()).then(data=>{
 spec=data;
 text={...spec,db:'tabikoe-translator-1',name:'mt',keys:spec.packed.map(x=>x[1]),url:'https://huggingface.co/JustFrederik/nllb-200-distilled-600M-ct2-int8/resolve/'+spec.revision+'/model.bin'};
 models=[speech,text];
});
const dispatch=(id,type,details={})=>postMessage({id,type,...details});
let mt=null;
async function withCache(m,cb){
 const db=await globalThis.modelCache(m.db);
 try{return await cb(db)}finally{db.close()}
}
async function inspect(){
 const state={};
 for(const m of models){
  state[m.name]=await withCache(m,async db=>{const keys=new Set(await db.keys());return m.keys.every(hash=>keys.has(hash))}).catch(()=>false);
 }
 return state;
}
async function *fromSource(m,file){
 if(file){
  if(file.size!==m.full)throw Error('wrongfile');
  for(let i=0;i<m.hashes.length;i++)yield new Uint8Array(await file.slice(i*m.step,(i+1)*m.step).arrayBuffer());
  return;
 }
 const controller=new AbortController();let timer;
 const tick=()=>{clearTimeout(timer);timer=setTimeout(()=>controller.abort(),60000)};
 tick();
 try{
  const r=await fetch(m.url,{credentials:'omit',referrerPolicy:'no-referrer',signal:controller.signal});
  if(!r.ok||!r.body)throw Error('network');
  const reader=r.body.getReader();
  let i=0,buf=new Uint8Array(partSize(m,0)),pos=0;
  while(i<m.hashes.length){
   const {value,done}=await reader.read();if(done)break;tick();
   let begin=0;
   while(begin<value.length){
    if(i>=m.hashes.length)throw Error('corrupt');
    const n=Math.min(buf.length-pos,value.length-begin);buf.set(value.subarray(begin,begin+n),pos);
    begin+=n;pos+=n;
    if(pos===buf.length){
     yield buf;pos=0;i++;
     if(i<m.hashes.length)buf=new Uint8Array(partSize(m,i));
    }
   }
  }
  if(i!==m.hashes.length)throw Error('network');
 }finally{clearTimeout(timer);controller.abort()}
}
async function unpack(m,i,bytes){
 if(await digest(bytes)!==m.hashes[i])throw Error('corrupt');
 const data=m===text?compact(m,i,bytes):bytes;
 if(m===text&&await digest(data)!==m.keys[i])throw Error('corrupt');
 return data;
}
async function install(id,m,db){
 let i=0;
 for await(const bytes of fromSource(m)){
  const data=await unpack(m,i,bytes);
  try{await db.put(m.keys[i],data.buffer)}catch{try{await db.clear()}catch{}throw Error('storage')}
  dispatch(id,'progress',{part:m.name,progress:Math.round((i+1)*100/m.hashes.length)});
  i++;
 }
}
async function* checkedFile(m,file){
 if(m===text&&file.size===spec.size){
  let pos=0;
  for(const [size,key] of spec.packed){
   const data=new Uint8Array(await file.slice(pos,pos+size).arrayBuffer());
   if(await digest(data)!==key)throw Error('corrupt');
   pos+=size;yield data;
  }
  return;
 }
 let i=0;
 for await(const raw of fromSource(m,file))yield await unpack(m,i++,raw);
}
// Only restore from a file after verifying it fully. An incomplete write is never
// treated as installed. Existing valid chunks remain available even on failure.
async function restore(id,files){
 const restored={};
 for(const m of models){
  const f=files?.[m.name];if(!f)continue;
  await read(id,m,null,f);
  try{
   await withCache(m,async db=>{
    let i=0;
    for await(const data of checkedFile(m,f)){
     await db.put(m.keys[i++],data.buffer);
     dispatch(id,'progress',{part:'store-'+m.name,progress:Math.round(i*100/m.keys.length)});
    }
    await read(id,m,db);
   });
   restored[m.name]=true;
  }catch(e){
   if(['corrupt','wrongfile'].includes(e.message))throw e;
   restored[m.name]=false;
  }
 }
 return restored;
}
async function read(id,m,db,file,target){
 let i=0,pos=0;
 const add=data=>{
  if(target)target.set(data,pos);
  pos+=data.length;
  i++;if(!target||i===m.keys.length)dispatch(id,'progress',{part:'check-'+m.name,progress:Math.round(i*100/m.keys.length)});
 };
 if(file){
  for await(const data of checkedFile(m,file))add(data);
 }else{
  for(const key of m.keys){
   const data=await db.read(key);
   if(!data||await digest(data)!==key)throw Error('missing');
   add(new Uint8Array(data));
  }
 }
 if(pos!==(m===speech?speech.full:spec.size))throw Error('missing');
}
async function load(id,file){
 if(mt)return;
 const raw=await fetch('./core.wasm').then(r=>r.arrayBuffer());
 const engine=createTranslator(spec,raw);
 if(file)await read(id,text,null,file,engine.weights);
 else await withCache(text,db=>read(id,text,db,null,engine.weights));
 mt=engine;
}
async function prepare(id,action,files){
 const have=await inspect();
 for(const m of models){
  if(files?.[m.name]){await read(id,m,null,files[m.name]);continue}
  await withCache(m,async db=>{
   if(have[m.name]){
    try{await read(id,m,db);return}catch(e){if(action!=='install')throw e}
   }
   if(action!=='install')throw Error('missing');
   dispatch(id,'progress',{part:m.name,progress:0});
   await install(id,m,db);
   await read(id,m,db);
  });
 }
 dispatch(id,'progress',{part:'run',progress:100});
 await load(id,files?.mt);
 const ja=mt.translate('hk','我唔食牛肉。'),hk=mt.translate('ja','駅を出て右に曲がってください。');
 if(!/[ぁ-ヺ]/.test(ja)||!/[\u3400-\u9fff]/.test(hk))throw Error('runtime');
 return {voice:true,mt:true};
}
self.onmessage=async({data})=>{
 const {id,action,files}=data;
 try{
  await init;
  let value;
  if(action==='inspect')value=await inspect();
  else if(action==='restore')value=await restore(id,files);
  else if(action==='remove'){for(const m of models)await withCache(m,db=>db.clear());mt=null;value=await inspect()}
  else if(action==='translate'){
   await load(id,files?.mt);
   value=mt.translate(data.side,data.source);
  }else if(['install','verify'].includes(action))value=await prepare(id,action,files);
  else throw Error('invalid');
  dispatch(id,'ok',{value});
 }catch(e){dispatch(id,'error',{reason:e.name==='QuotaExceededError'?'storage':e.message})}
};
