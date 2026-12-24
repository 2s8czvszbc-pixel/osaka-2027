// The pack worker is separate from the UI so a long sentence never blocks Stop.
export class DevicePack{
 constructor(){this.seq=0;this.tasks=new Map();this.files={};this.saved={};this.shell=false}
 get voice(){return !!(this.files.voice||this.saved.voice)}
 get mt(){return !!(this.files.mt||this.saved.mt)}
 get ready(){return this.voice&&this.mt}
 get selected(){return !!(this.files.voice||this.files.mt)}
 release(reason='cancelled'){
  this.worker?.terminate();this.worker=null;
  for(const t of this.tasks.values()){clearTimeout(t.timer);t.reject(Error(reason))}
  this.tasks.clear();
 }
 request(action,options={},progress=()=>{}){
  if(!this.worker){
   const w=this.worker=new Worker('./mt/pack.mjs',{type:'module'});
   w.onerror=()=>{if(w===this.worker)this.release('runtime')};
   w.onmessage=({data})=>{
    const task=this.tasks.get(data.id);if(!task)return;
    if(data.type==='progress'){task.watch();task.progress(data);return}
    this.tasks.delete(data.id);clearTimeout(task.timer);
    if(data.type==='ok')task.resolve(data.value);else task.reject(Error(data.reason));
   };
  }
  return new Promise((resolve,reject)=>{
   const id=++this.seq,task={resolve,reject,progress};
   task.watch=()=>{clearTimeout(task.timer);task.timer=setTimeout(()=>this.release('timeout'),action==='inspect'?16000:90000)};
   this.tasks.set(id,task);task.watch();
   try{this.worker.postMessage({id,action,files:this.files,...options})}
   catch(e){this.release('runtime')}
  });
 }
 async inspect(){
  this.saved=await this.request('inspect');
 }
 async shellCheck(install=false){
  if(!('serviceWorker' in navigator))return false;
  const api=navigator.serviceWorker;
  const check=async()=>{
   if(install){
    const r=await api.register('./sw.js',{scope:'./',updateViaCache:'none'});
    const sw=r.installing||r.waiting;
    if(sw&&sw.state!=='activated')await new Promise((resolve,reject)=>{
     const check=()=>{if(sw.state==='activated')resolve();else if(sw.state==='redundant')reject(Error('shell'))};
     sw.addEventListener('statechange',check);check();
    });
   }
   const active=(await api.getRegistration())?.active;
   if(!active||active.scriptURL!==new URL('./sw.js',location.href).href)return false;
   return new Promise(resolve=>{
    const c=new MessageChannel();
    c.port1.onmessage=e=>{c.port1.close();resolve(e.data===true)};
    active.postMessage('check-shell',[c.port2]);
   });
  };
  let t;
  try{return this.shell=await Promise.race([check(),new Promise(resolve=>{t=setTimeout(()=>resolve(false),install?35000:4000)})])}
  catch{return this.shell=false}finally{clearTimeout(t)}
 }
}
