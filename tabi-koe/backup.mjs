// Read only one explicitly named stored ZIP entry. No decompression or path extraction.
// Full model verification still occurs before use, in the pack worker.
export const models=[
 {key:'voice',name:'SenseVoiceSmall.int8.onnx',size:239233841},
 {key:'mt',name:'NLLB-200.yue-ja.bin',size:379550615}
];
export async function modelFile(file){
 if(file.size===622595991)return ['mt',file];
 const raw=models.find(m=>m.size===file.size);
 if(raw)return [raw.key,file];
 if(!models.some(m=>file.size>m.size&&file.size<m.size+65536))throw Error('wrongfile');
 const header=new DataView(await file.slice(0,30).arrayBuffer());
 const u16=n=>header.getUint16(n,true),u32=n=>header.getUint32(n,true);
 if(u32(0)!==0x04034b50||u16(6)!==0||u16(8)!==0||u32(18)!==u32(22)||u16(26)>80||u16(28)!==0)throw Error('wrongfile');
 const begin=30+u16(26);
 const name=await file.slice(30,begin).text();
 const m=models.find(x=>x.name===name&&x.size===u32(18));
 if(!m||begin+m.size>file.size)throw Error('wrongfile');
 return [m.key,file.slice(begin,begin+m.size)];
}
export async function selectModels(files){
 if(!files.length||files.length>2)throw Error('wrongfile');
 const entries=await Promise.all(files.map(modelFile));
 if(new Set(entries.map(e=>e[0])).size!==entries.length)throw Error('duplicate');
 return Object.fromEntries(entries);
}
