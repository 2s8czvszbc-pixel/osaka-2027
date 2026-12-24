// The database stores model chunks only. No audio, transcripts or destinations.
function modelCache(name='tabikoe-voice-1'){
 return new Promise((resolve,reject)=>{
  const request=indexedDB.open(name,1);
  request.onupgradeneeded=()=>request.result.createObjectStore('parts');
  request.onerror=()=>reject(request.error);
  request.onblocked=()=>reject(Error('busy'));
  request.onsuccess=()=>{
   const db=request.result;db.onversionchange=()=>db.close();
   function access(mode,action){
    return new Promise((ok,no)=>{
     const tx=db.transaction('parts',mode),r=action(tx.objectStore('parts'));
     tx.oncomplete=()=>ok(r.result);tx.onabort=()=>no(tx.error||Error('storage'));
    });
   }
   resolve({keys:()=>access('readonly',s=>s.getAllKeys()),read:k=>access('readonly',s=>s.get(k)),put:(k,v)=>access('readwrite',s=>s.put(v,k)),clear:()=>access('readwrite',s=>s.clear()),close:()=>db.close()});
  };
 });
}

globalThis.modelCache=modelCache;
