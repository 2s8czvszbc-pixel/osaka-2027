// Stream mono 16 kHz PCM in 32 ms frames. Outputs stay silent.
class TabiMic extends AudioWorkletProcessor {
 constructor(){
  super();this.turn=null;this.ratio=sampleRate/16000;
  this.port.onmessage=({data})=>{this.turn=data.turn;this.clear()};
  this.clear();
 }
 clear(){this.partial=0;this.filled=0;this.used=0;this.block=new Float32Array(512)}
 process(inputs){
  const src=inputs[0]?.[0];if(this.turn===null||!src)return true;
  for(let i=0;i<src.length;i++){
   let left=1;
   while(left>1e-8){
    const weight=Math.min(left,this.ratio-this.filled);
    this.partial+=src[i]*weight;this.filled+=weight;left-=weight;
    if(this.filled>=this.ratio-1e-8){
     this.block[this.used++]=this.partial/this.ratio;this.filled=0;this.partial=0;
     if(this.used===512){
      this.port.postMessage({type:'chunk',turn:this.turn,samples:this.block},[this.block.buffer]);
      this.block=new Float32Array(512);this.used=0;
     }
    }
   }
  }
  return true;
 }
}
registerProcessor('tabi-mic',TabiMic);
