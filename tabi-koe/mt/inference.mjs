export const partSize=(s,i)=>Math.min(s.full-s.step*i,s.step);
export async function digest(part){
 const buffer=await crypto.subtle.digest('SHA-256',part);
 return Array.from(new Uint8Array(buffer),b=>b.toString(16).padStart(2,'0')).join('');
}
export function compact(s,i,raw){
 const base=i*s.step,end=base+raw.length;
 if(base>=s.post)return raw;
 const out=new Uint8Array(s.packed[i][0]);
 let p=0;
 function add(a,b){
  const bytes=raw.subarray(Math.max(a-base,0),Math.min(b-base,raw.length));
  out.set(bytes,p);p+=bytes.length;
 }
 if(!i)add(0,s.offset);
 for(const id of s.ids){
  const a=s.offset+1024*id;
  if(a>=end)break;
  if(a+1024>base)add(a,a+1024);
 }
 if(end>s.post)add(s.post,end);
 if(p!==out.length)throw Error('layout');
 return out;
}
export function createTranslator(spec,binary){
 const wasm=new WebAssembly.Instance(new WebAssembly.Module(binary),{env:{expf:Math.exp}}).exports;
 const weights=new Uint8Array(wasm.memory.buffer,wasm.weights(),spec.size);
 const input=new Int32Array(wasm.memory.buffer,wasm.tokens(),112);
 const logits=new Float32Array(wasm.memory.buffer,wasm.logits(),spec.ids.length);
 const vocab=spec.vocab,ids=new Map(vocab.map((w,i)=>[w,i]));
 function split(str){
  const a=Array.from('▁'+str.normalize('NFKC').trim().replace(/\s+/g,'▁'));
  while(a.length>1){
   let best=Infinity,k=-1;
   for(let j=0;j<a.length-1;j++){
    const id=ids.get(a[j]+a[j+1]);
    if(id>3&&id<best){k=j;best=id}
   }
   if(k<0)break;
   a.splice(k,2,a[k]+a[k+1]);
  }
  return a;
 }
 function translate(side,source){
  const lang=side==='hk'?['yue_Hant','jpn_Jpan']:['jpn_Jpan','yue_Hant'];
  const parts=split(source),pieces=parts.map(p=>ids.get(p)??3);
  if(pieces.length>108)throw Error('length');
  if(pieces.filter(p=>p===3).length>Math.max(1,pieces.length*.12))throw Error('unknown');
  const src=[ids.get(lang[0]),...pieces,2];input.set(src);
  wasm.encode(src.length);wasm.step(2,0);
  const tokens=[];
  let id=ids.get(lang[1]),limit=Math.min(104,Math.max(22,Math.ceil(parts.length*2.1+10))),ended=false;
  for(let i=1;i<=limit;i++){
   id=wasm.step(id,i);
   if(id===2){ended=true;break}
   if(id<4||id>=vocab.length)throw Error('unknown');
   tokens.push(id);
   const n=tokens.length;
   if(n>=9&&tokens.slice(-3).every((v,j)=>v===tokens[n-6+j]&&v===tokens[n-9+j]))throw Error('repeat');
  }
  const text=tokens.map(t=>vocab[t]).join('').replaceAll('▁',' ').trim();
  if(!ended||!text||text===source||!/[\p{L}\p{N}]/u.test(text))throw Error('unknown');
  return text;
 }
 return {weights,split,translate};
}
