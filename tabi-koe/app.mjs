import {selectModels} from './backup.mjs';
const launchedOffline=navigator.onLine===false;
let trial=null,trialResult='';
import {DevicePack} from './offline.mjs';
const pack=new DevicePack();
const online=()=>net&&navigator.onLine!==false;
import {HandsFree} from './handsfree.mjs';
import {groups,book,norm,offline,remote,translateLink} from './language.mjs';
import {icon} from './icons.mjs';
const $=id=>document.getElementById(id);
const bind=(id,fn)=>$(id).addEventListener('click',fn);
const text=(id,value)=>{$(id).textContent=value};
const show=(id,visible)=>{$(id).hidden=!visible};
const label=(el,name,str)=>el.replaceChildren(icon(name),document.createTextNode(str));
const lang={hk:'zh-HK',ja:'ja-JP'},names={hk:'廣東話',ja:'日本語'};
const other=side=>side==='hk'?'ja':'hk';
const Japanese='日本語で話す';
const read=(key,def)=>{try{return JSON.parse(localStorage.getItem('tabikoe.'+key))??def}catch{return def}};
function write(key,val){try{localStorage.setItem('tabikoe.'+key,JSON.stringify(val))}catch{}}
let auto=read('auto',true),net=read('onlineOptIn',false)===true,check=read('check',false),speed=read('speed',.94);
let favorites=new Set([].concat(read('fav',[])).filter(n=>Number.isInteger(n)));
let group=0,logs=[],draft='hk',session=null,flight=null,op=0,failed=null,feedbackTimer;
let result={side:'hk',source:book[0].hk,translation:book[0].ja,kind:'開場白',via:''};
let utterance=null,startTimeout,endTimeout;
const sr=window.SpeechRecognition||window.webkitSpeechRecognition;
const synth=window.speechSynthesis;
const speechOK=synth&&window.SpeechSynthesisUtterance;
const issues={
 offline:'離線語音檔案唔完整。請打開「離線準備」重新檢查。',
 unsupported:'呢個瀏覽器未支援連續收音。請用最新版 Safari 或用文字輸入。',
 denied:'未獲咪高峰權限，請喺 Safari 網站設定允許使用咪高峰。',
 nomic:'搵唔到咪高峰，請檢查輸入裝置。',
 download:'模型下載未完成。請用穩定 Wi-Fi 再試，或者先用單句翻譯。',
 runtime:'裝置未能執行語音模型。可以關閉其他分頁再試，或者用文字輸入。',
 loading:'準備時間過長，請檢查網絡同可用空間再試。',
 stalled:'辨識暫停咗，請再撳一次開始，或改用文字輸入。',
 lost:'收音中斷。請確認咪高峰可用，再開始連續對話。',
 hidden:'已離開頁面，連續收音已停止。',
};
let modelCached=read('modelCached',null);
function modelHint(){
 const info=online()&&!pack.voice?'網上模式 · 首次辨識下載約 245 MB':'講完一句停一停，讀完會自動再聽';
 text('liveText',info);
}
function displayLive(phase,info){
 const active=phase!=='idle';
 $('live').dataset.phase=phase;
 $('live').setAttribute('aria-pressed',String(active));
 $('live').setAttribute('aria-label',active?'結束對話':'開始連續對話');
 $('liveAction').replaceChildren(icon(active?'stop':'mic'));
 document.querySelector('.translator').classList.toggle('inlive',active);
 show('manual',!active&&online());show('bigStop',active);
 show('download',['fetch','cache'].includes(phase));
 if(typeof info==='number')$('download').value=info;
 const messages={
  permission:'請允許使用咪高峰',starting:'準備語音辨識…',fetch:'下載語音模型 · '+info+'%',cache:'讀取裝置上嘅模型 · '+info+'%',
  init:'正在啟動語音模型…',listening:'可以講嘢　お話しください',hearing:'聆聽緊　聞いています',
  decoding:'辨識語言中…',translating:info==='hk'?'聽到廣東話，翻譯成日文…':'聽到日文，翻譯成廣東話…',
  playing:'朗讀緊，請稍等　お待ちください',pause:'準備接聽下一句…'
 };
 text('liveName',active?'結束對話':'開始連續對話');
 text('liveHint',active?'連續模式 · 自動辨識':'自動分辨廣東話同日文');
 if(active)text('liveText',messages[phase]||'準備中…');else modelHint();
 if($('big').open)text('bigMsg',messages[phase]||'');
 const locked=active&&!['listening','playing','pause'].includes(phase);
 $('play').disabled=locked;$('slow').disabled=locked;$('bigPlay').disabled=locked;
 $('expand').disabled=locked;
 if(phase==='listening'&&modelCached===false)text('liveHint',pack.files.voice?'本機檔案 · 自動辨識':'模型只供今次使用');
}
const hands=new HandsFree({
 state:displayLive,
 models:()=>({file:pack.files.voice,local:!online()}),
 cache:saved=>{modelCached=saved;if(saved)pack.saved.voice=true;updatePack()},
 speaking:()=>!!utterance,
 skipped:long=>feedback(long?'句子太長，請分開幾句再講。':'未能分辨，請再講一次。もう一度お願いします。',4800),
 sentence:(side,value)=>translate(side,value,'連續對話',true),
 stopped:reason=>{
  if(trial){
   trialResult=trial.seen.size===2?(trial.offline?'離線雙向已播完':'雙向已播完'):trial.seen.size?'已試一個方向':'未完成';
   trial=null;show('trial',false);updatePack();
  }
  op++;flight?.abort();flight=null;quiet();displayLive('idle');
  if(!failed)render();
  if($('big').open)$('big').close();
  if(reason==='offline'){pack.saved.voice=false;delete pack.files.voice;updatePack()}
  if(reason)feedback(issues[reason]||issues.runtime);
 }
});
function startStop(){
 if(hands.active){hands.stop();return}
 if(!online()&&!pack.ready){openPack();return}
 reset();home();hands.start();
 if(auto&&hands.active&&result.kind==='開場白')speak(result.translation,'ja');
}
bind('live',startStop);bind('bigStop',()=>hands.stop());
modelHint();
function feedback(msg='',duration=0){
 clearTimeout(feedbackTimer);text('feedback',msg);show('feedback',!!msg);
 if(duration)feedbackTimer=setTimeout(()=>feedback(),duration);
}
function speechNote(msg){
 if($('packDialog').open)text('packSpeech',msg);
 else if($('options').open)text('testmsg',msg);
 else if($('big').open)text('bigMsg',msg);
 else feedback(msg);
}
function controls(playing=false){
 for(const id of ['play','bigPlay'])label($(id),playing?'stop':'volume',playing?'停止':result.kind==='開場白'&&id==='play'?'朗讀':'重播');
}
function quiet(){
 clearTimeout(startTimeout);clearTimeout(endTimeout);
 const active=utterance;utterance=null;
 if(active&&synth)try{synth.cancel()}catch{}
 controls();
 if(active&&hands.phase==='playing')hands.next();
}
function voicesFor(side){
 const available=Array.from(synth?.getVoices?.()||[]);
 const matches=available.filter(v=>{
  const name=v.lang.replaceAll('_','-');
  return side==='ja'?/^ja(?:-|$)/i.test(name):/^(?:yue(?:-|$)|zh-(?:Hant-)?HK(?:-|$))/i.test(name);
 });
 return {available,matches:matches.sort((a,b)=>Number(!!b.localService)-Number(!!a.localService))};
}
function speak(value,side,rate=speed,done=null){
 quiet();speechNote('');hands.playback();
 if(!speechOK){if(hands.phase==='playing')hands.next();speechNote('呢個瀏覽器未提供朗讀功能。請試用 iPhone Safari，或者放大譯文。');return}
 try{
  const list=voicesFor(side);
  const localOnly=!online()||$('packDialog').open;
  const matches=list.matches.filter(v=>!localOnly||v.localService===true);
  if((localOnly||list.available.length)&&!matches.length){
   if(hands.phase==='playing')hands.next();
   speechNote('搵唔到'+(side==='hk'?'香港廣東話':'日文')+'聲線。可以喺 iPhone「設定」嘅輔助使用下載相應語音，或直接展示譯文。');return;
  }
  const u=new SpeechSynthesisUtterance(value);utterance=u;
  u.lang=lang[side];if(matches.length)u.voice=matches[0];u.rate=Number(rate);u.pitch=1;u.volume=1;
  let began=false;
  const finish=message=>{
   if(utterance!==u)return;
   clearTimeout(startTimeout);clearTimeout(endTimeout);utterance=null;controls();
   if(message)speechNote(message);
   else if(began&&localOnly)done?.();
   if(hands.phase==='playing')hands.next();
  };
  u.onstart=()=>{if(utterance===u){began=true;clearTimeout(startTimeout);controls(true)}};
  u.onend=()=>finish('');
  u.onerror=e=>finish(e.error==='not-allowed'?'手機暫停咗自動朗讀，請撳「重播」。':'朗讀未成功，請檢查語音設定、音量同藍牙輸出，再試一次。');
  startTimeout=setTimeout(()=>{
   if(utterance!==u||synth.speaking)return;
   quiet();speechNote('未能開始朗讀，請再撳朗讀掣，或檢查手機語音設定。');
  },4600);
  endTimeout=setTimeout(()=>{if(utterance===u)quiet()},Math.max(18000,value.length*900+8000));
  controls(true);if(synth.paused)synth.resume();synth.speak(u);
 }catch{quiet();if(hands.phase==='playing')hands.next();speechNote('未能開始朗讀。請檢查手機語音設定。')}
}
function replay(){if(utterance){quiet();return}if(result.translation)speak(result.translation,other(result.side))}
function setTags(side,kind,via=''){
 for(const [id,s] of [['from',side],['to',other(side)]]){
  text(id,names[s]);$(id).className='tag'+(s==='ja'?' ja':'');
 }
 $('original').lang=lang[side];$('target').lang=lang[other(side)];
 text('kind',kind);text('via',via);
}
function translatedText(id,str){
 if(str!==book[0].ja){text(id,str);return}
 const lead='翻訳アプリを';
 $(id).replaceChildren(elem('span','',lead),elem('span','',str.slice(lead.length)));
}
function displayTarget(str){
 translatedText('target',str);$('target').className=str.length>68?'long':str.length>27?'medium':'';$('target').scrollTop=0;
}
function home(){if($('stage').getBoundingClientRect().top<0)$('stage').scrollIntoView({block:'start'})}
function panel(mode){
 show('resulttools',mode==='done');show('busy',mode==='busy');show('recover',mode==='error');
 show('edit',mode!=='busy');
}
function render(){
 setTags(result.side,result.kind,result.via);text('original',result.source);$('original').scrollTop=0;
 displayTarget(result.translation);panel(result.translation?'done':'none');controls();feedback();failed=null;
}
function resetTalk(){
 for(const s of ['hk','ja']){
  const btn=$(s);btn.classList.remove('recording');btn.disabled=false;
  btn.querySelector('.mic').replaceChildren(icon('mic'));
  btn.querySelector('strong').textContent=s==='hk'?'講廣東話':Japanese;
  btn.querySelector('small').textContent=s==='hk'?'譯做日文':'譯做廣東話';
  btn.setAttribute('aria-label',s==='hk'?'講廣東話，譯做日文':Japanese+'，譯做廣東話');
 }
}
function detach(token,abort){
 if(!token)return;
 for(const t of token.timers)clearTimeout(t);
 clearTimeout(token.pauseTimer);
 token.engine.onresult=token.engine.onerror=token.engine.onend=token.engine.onstart=null;
 if(abort)try{token.engine.abort()}catch{}
 session=null;resetTalk();
}
function reset(){
 hands.stop();op++;if(flight){flight.abort();flight=null}
 detach(session,true);quiet();render();
}
function finish(data,add=true){
 result=data;render();
 if(add){logs.unshift(result);logs=logs.slice(0,30)}
 if($('big').open){
  translatedText('bigText',data.translation);$('bigText').lang=lang[other(data.side)];
  $('bigText').className=data.translation.length>45?'long':'';
  $('bigbody').scrollTop=0;
 }
 const check=trial&&hands.active&&data.kind==='連續對話'&&!online()?trial:null;
 if(auto||check)speak(data.translation,other(data.side),speed,check?()=>{
  if(check!==trial||!hands.active)return;
  check.seen.add(data.side);renderTrial();
 }:null);else if(hands.active)hands.next(200);
}
function drawPending(side,kind,source,target){
 feedback();panel('busy');setTags(side,kind);text('original',source);displayTarget(target);
}
async function translate(side,source,kind,live=false){
 source=source.trim();if(!source)return;
 if(live){
  if(!hands.active)return;
  op++;if(flight)flight.abort();flight=null;failed=null;
 }else reset();
 home();
 const local=offline(side,source);
 if(local){finish({side,source,translation:local,kind,via:'內置翻譯'});return}
 const fail=msg=>{
  failed={side,source,kind};
  setTags(side,kind);text('original',source);displayTarget(msg);panel('error');
  show('web',online());if(online())$('web').href=translateLink(side,source,true);else $('web').removeAttribute('href');
  text('retry',online()?'再試一次':'離線準備');
  if(live&&hands.active){if($('big').open)$('big').close();hands.next(500)}
 };
 if(!online()){
  if(!pack.mt){fail('請先喺「離線準備」下載翻譯模型。旅行常用句可以直接用。');return}
  const turn=op;
  drawPending(side,kind,source,'本機翻譯緊…');
  try{
   const output=await pack.request('translate',{side,source});
   if(turn!==op)return;
   const translation=side==='ja'?output.replace(/([0-9０-９一二三四五六七八九十百千萬億兩]+)円/g,'$1 日圓'):output.replaceAll('便利店','コンビニ');
   const numbers=v=>v.normalize('NFKC').replace(/(\d),(?=\d{3}(?:\D|$))/g,'$1').match(/\d+/g)?.map(Number).join('|')||'';
   const changed=numbers(source)!==numbers(translation);
   finish({side,source,translation,kind,via:changed?'本機翻譯 · 請核對數字':'本機翻譯'});
   if(changed)speechNote('原文同譯文嘅數字寫法有出入，請畀對方睇原文再確認。');
  }catch(e){
   if(turn!==op)return;
   const why=e.message;
   if(['missing','corrupt','wrongfile'].includes(why)){pack.saved.mt=false;delete pack.files.mt;updatePack()}
   fail(['length','unknown','repeat'].includes(why)?'呢句未能可靠翻譯，請試吓用短句再講一次。':packError(why));
  }
  return;
 }
 const id=op;const controller=new AbortController();flight=controller;
 drawPending(side,kind,source,'翻譯緊…');
 const t=setTimeout(()=>controller.abort(),8500);
 try{
  const translated=await remote(side,source,controller.signal);
  const {standard}=translated;
  const translation=side==='ja'?translated.translation.replace(/([0-9０-９一二三四五六七八九十百千萬億兩]+)円/g,'$1 日圓'):translated.translation;
  if(id!==op)return;
  finish({side,source,translation,kind,via:standard?(side==='hk'?'經繁體中文翻譯':'繁中譯文 · 粵語朗讀'):'Google 翻譯'});
 }catch{
  if(id===op)fail('暫時譯唔到。請再試，或用 Google 翻譯開啟原文。');
 }finally{clearTimeout(t);if(flight===controller)flight=null}
}
function openDialog(id){
 reset();$(id).showModal();$(id).scrollTop=0;
}
function choose(side){
 draft=side;
 for(const s of ['hk','ja'])$('type'+s).setAttribute('aria-pressed',String(s===side));
 $('input').lang=lang[side];$('input').placeholder=side==='hk'?'輸入廣東話，或者用鍵盤聽寫':'日本語を入力してください';
}
function typing(side,source='',hint='',title='文字輸入'){
 openDialog('editor');choose(side);text('editTitle',title);$('input').value=source;
 text('editHint',hint||(online()?'未收錄嘅句子會傳送到 Google 翻譯。':pack.mt?'本機翻譯，請用短句。':'請先下載離線包，或使用內置常用句。'));
 $('send').disabled=!source.trim();$('input').focus();
}
const defaultHint='請用 iPhone Safari，確保已開啟 Siri，或撳鍵盤咪高峰聽寫。';
const errors={
 'not-allowed':'未獲收音許可。請檢查 Safari 嘅咪高峰同語音辨識權限，或用鍵盤聽寫。',
 'audio-capture':'咪高峰暫時用唔到。請關閉其他收音程式，或試用鍵盤聽寫。',
 'language-not-supported':'瀏覽器未支援呢種語言。請轉到相應語言嘅鍵盤聽寫。',
 'service-not-allowed':defaultHint,network:'語音辨識連線失敗。請檢查網絡或試用鍵盤聽寫。'
};
function record(side){
 if(!online()){openPack();return}
 if(session){if(side===session.side)session.stop();return}
 reset();home();
 if(!sr){typing(side,'','呢個瀏覽器未能收音。'+defaultHint,'鍵盤聽寫');return}
 let engine;
 try{engine=new sr()}catch{typing(side,'',defaultHint);return}
 const s={engine,side,timers:[],transcript:'',stopped:false,started:false};session=s;
 const later=(fn,time)=>s.timers.push(setTimeout(()=>{if(session===s)fn()},time));
 const finishInput=(abort=false)=>{
  if(session!==s)return;
  detach(s,abort);
  const value=s.transcript.trim();
  if(!value){render();feedback(side==='hk'?'聽唔清楚，請再撳一下講廣東話，或用文字輸入。':'聞き取れませんでした。もう一度お願いします。',6500);return}
  if(check||value.length>500){typing(side,value,value.length>500?'請縮短至 500 個字以內。':'請確認地名、數字同時間，再撳翻譯。','確認原文');$('send').disabled=value.length>500;return}
  translate(side,value,'語音');
 };
 s.stop=()=>{
  if(session!==s||s.stopped)return;
  s.stopped=true;clearTimeout(s.pauseTimer);
  $(side).querySelector('small').textContent=side==='hk'?'辨識緊…':'認識中…';
  try{engine.stop()}catch{finishInput(true);return}
  later(()=>finishInput(true),1800);
 };
 drawPending(side,'收音',side==='hk'?'準備收音…':'マイクを準備中…',side==='hk'?'請講廣東話':'日本語でどうぞ');
 $(other(side)).disabled=true;
 const btn=$(side);btn.classList.add('recording');btn.setAttribute('aria-label','停止收音');
 btn.querySelector('.mic').replaceChildren(icon('stop'));
 btn.querySelector('strong').textContent=side==='hk'?'撳一下停止':'停止する';
 btn.querySelector('small').textContent=side==='hk'?'講完就翻譯':'話したら翻訳';
 engine.lang=lang[side];engine.continuous=false;engine.interimResults=true;engine.maxAlternatives=1;
 engine.onstart=()=>{
  if(session!==s)return;
  s.started=true;
  if(!s.transcript)text('original',side==='hk'?'聆聽緊…':'聞いています…');
  later(s.stop,32000);
 };
 engine.onresult=e=>{
  if(session!==s)return;
  const parts=Array.from(e.results);
  const heard=parts.map(item=>item[0]?.transcript||'').join('').trim();
  if(heard){s.transcript=heard;text('original',heard);$('original').scrollTop=$('original').scrollHeight;displayTarget(side==='hk'?'停頓後自動翻譯':'話し終わると翻訳します')}
  clearTimeout(s.pauseTimer);
  if(parts.length&&parts.every(p=>p.isFinal)){s.stop();return}
  if(heard&&!s.stopped)s.pauseTimer=setTimeout(s.stop,2100);
 };
 engine.onerror=e=>{
  if(session!==s)return;
  if(s.stopped&&s.transcript&&['aborted','no-speech'].includes(e.error)){finishInput();return}
  const message=errors[e.error];
  detach(s,true);render();
  if(s.transcript||message)typing(side,s.transcript,message||'請確認聽到嘅內容，或者重新輸入。','鍵盤聽寫');
  else feedback('聽唔到完整句子。請再試，或者撳「文字輸入」用鍵盤聽寫。',7000);
 };
 engine.onend=()=>finishInput();
 try{
  engine.start();
  later(()=>{if(!s.started&&!s.transcript){detach(s,true);typing(side,'',defaultHint,'鍵盤聽寫')}},22000);
 }catch{detach(s,true);typing(side,'',defaultHint,'鍵盤聽寫')}
}
function elem(tag,cls='',value=''){
 const el=document.createElement(tag);if(cls)el.className=cls;if(value)el.textContent=value;return el;
}
function phraseLine(title,sub,side,group){
 const btn=elem('button','phrase-text'),words=elem('span'),main=elem('strong','',title),second=elem('small','',sub);
 main.lang=lang[side];second.lang=lang[other(side)];
 if(group)btn.append(icon(group,'iconbox g'+groups.indexOf(group)));
 words.append(main,second);btn.append(words);
 return btn;
}
function chooseGroup(idx){
 group=idx;$('query').value='';$('list').scrollTop=0;
 for(const [i,b] of Array.from($('filters').children).entries())b.setAttribute('aria-pressed',String(i===idx));
 $('favorites').setAttribute('aria-pressed',String(idx===7));
 show('finder',false);$('find').setAttribute('aria-expanded','false');renderList();
}
function renderList(){
 const list=$('list');list.replaceChildren();
 const q=norm($('query').value);
 const subset=book.filter(b=>q?norm(b.hk+b.ja+b.alt+b.altJP+b.group).includes(q):group===0?b.id<=8:group===7?favorites.has(b.id):b.group===groups[group]);
 if(!subset.length)list.append(elem('p','empty',q?'搵唔到呢句。可以用文字輸入翻譯。':'撳常用句旁邊嘅星號，就可以喺呢度搵返。'));
 for(const p of subset){
  const row=elem('div','phrase'),btn=phraseLine(p.hk,p.ja,'hk',p.group),fav=elem('button','fav');
  btn.addEventListener('click',()=>{
   reset();finish({side:'hk',source:p.hk,translation:p.ja,kind:'常用句',via:p.group});home();
  });
  fav.setAttribute('aria-label','收藏「'+p.hk+'」');fav.setAttribute('aria-pressed',String(favorites.has(p.id)));fav.append(icon('star'));
  fav.addEventListener('click',()=>{
   if(favorites.has(p.id))favorites.delete(p.id);else favorites.add(p.id);
   write('fav',[...favorites]);fav.setAttribute('aria-pressed',String(favorites.has(p.id)));
   if(group===7&&!q)renderList();
  });
  row.append(btn,fav);list.append(row);
 }
}
groups.slice(0,-1).forEach((title,i)=>{
 const b=elem('button','',title);
 b.addEventListener('click',()=>{chooseGroup(i);const rect=b.getBoundingClientRect(),outer=$('filters').getBoundingClientRect();if(rect.right>outer.right)$('filters').scrollLeft+=rect.right-outer.right+10;else if(rect.left<outer.left)$('filters').scrollLeft-=outer.left-rect.left+10});
 $('filters').append(b);
});
bind('favorites',()=>chooseGroup(group===7?0:7));
bind('find',()=>{
 const showing=$('finder').hidden;show('finder',showing);$('find').setAttribute('aria-expanded',String(showing));
 if(showing)$('query').focus();else{$('query').value='';chooseGroup(group)}
});
$('query').addEventListener('input',()=>{
 const search=!!norm($('query').value);
 Array.from($('filters').children).forEach((el,i)=>el.setAttribute('aria-pressed',String(!search&&i===group)));
 $('favorites').setAttribute('aria-pressed',String(!search&&group===7));
 $('list').scrollTop=0;renderList();
});
function historyList(){
 const rows=$('rows');rows.replaceChildren();$('clear').disabled=logs.length===0;
 if(!logs.length)rows.append(elem('p','empty','暫時未有對話。'));
 for(const item of logs){
  const b=phraseLine(item.translation,item.source,other(item.side));
  b.addEventListener('click',()=>{$('journal').close();reset();finish(item,false);home()});rows.append(b);
 }
}
bind('recent',()=>{historyList();openDialog('journal')});
bind('clear',()=>{
 logs=[];result={side:'hk',source:book[0].hk,translation:book[0].ja,kind:'開場白',via:''};
 $('input').value='';text('bigText','');$('web').removeAttribute('href');historyList();reset();
});
function prefs(){
 $('auto').setAttribute('aria-checked',String(auto));
 $('checkFirst').setAttribute('aria-checked',String(check));
 $('allowNet').setAttribute('aria-checked',String(net));
 $('rate').value=String(speed);
 const msg=$('notice').querySelector('span');
 msg.firstChild.nodeValue=online()?'網上模式開啟。未收錄嘅文字會傳送到 Google 翻譯。':'本機模式 · 語音同翻譯留喺裝置。時間同金額請再確認。';
 show('manual',!hands.active&&online());show('checkFirst',net);
 if(!hands.active)modelHint();

}
bind('auto',()=>{auto=!auto;if(!auto)quiet();write('auto',auto);prefs()});
bind('checkFirst',()=>{check=!check;write('check',check);prefs()});
bind('allowNet',()=>{net=!net;write('onlineOptIn',net);prefs();updatePack()});
$('rate').addEventListener('change',e=>{speed=Number(e.target.value);write('speed',speed)});
for(const id of ['settings','privacy'])bind(id,()=>{text('testmsg','');openDialog('options')});
bind('testHK',()=>speak('你好，我想去天橋立。','hk'));
bind('testJP',()=>speak('こんにちは。天橋立に行きたいです。','ja'));
bind('hk',()=>record('hk'));bind('ja',()=>record('ja'));
bind('typing',()=>typing('hk'));bind('edit',()=>{const d=failed||result;typing(d.side,d.source,'可以修改聽錯嘅字，再撳翻譯。','編輯原文')});
for(const side of ['hk','ja'])bind('type'+side,()=>{choose(side);$('input').focus()});
$('input').addEventListener('input',()=>{$('send').disabled=!$('input').value.trim()||$('input').value.length>500});
bind('empty',()=>{$('input').value='';$('send').disabled=true;$('input').focus()});
bind('send',()=>{const source=$('input').value.trim();if(!source||source.length>500)return;$('editor').close();translate(draft,source,'文字')});
bind('retry',()=>{if(!online()){openPack();return}if(failed){const f=failed;if(hands.active){hands.hold();hands.update(hands.job,'translating',f.side)}translate(f.side,f.source,f.kind,hands.active)}});
bind('cancel',reset);
bind('play',replay);bind('bigPlay',replay);
bind('slow',()=>speak(result.translation,other(result.side),.67));
bind('copy',async()=>{
 const saved=result;
 try{await navigator.clipboard.writeText(saved.translation);if(saved===result)feedback('已複製譯文。',1900)}
 catch{feedback('未能自動複製，請長按上面嘅譯文複製。',4600)}
});
bind('expand',()=>{
 translatedText('bigText',result.translation);text('bigMsg','');
 $('bigText').lang=lang[other(result.side)];$('bigText').className=result.translation.length>45?'long':'';
 $('bigbody').classList.remove('flip');$('big').showModal();$('bigbody').scrollTop=0;if(hands.active)text('bigMsg',$('liveText').textContent);
});
bind('rotate',()=>{$('bigbody').classList.toggle('flip');$('bigbody').scrollTop=0});
document.querySelectorAll('dialog').forEach(d=>{
 d.querySelector('.close').addEventListener('click',()=>d.close());
 d.addEventListener('click',e=>{
  if(e.target!==d)return;const r=d.getBoundingClientRect();
  if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)d.close();
 });
 d.addEventListener('close',()=>{if(d.id==='options'||(d.id==='packDialog'||d.id==='big')&&!hands.active)quiet();if(d.id==='editor')$('input').value=''});
});
for(const event of ['online','offline'])window.addEventListener(event,prefs);
window.addEventListener('pagehide',()=>{reset();hands.discard();cancelPreparation();pack.release();logs=[];text('rows','');text('bigText','');$('input').value='';$('web').removeAttribute('href');document.querySelectorAll('dialog[open]').forEach(d=>d.close());result={side:'hk',source:book[0].hk,translation:book[0].ja,kind:'開場白',via:''};render()});
document.addEventListener('visibilitychange',()=>{if(document.hidden){hands.discard();if(!preparing){if(!$('busy').hidden)reset();pack.release()}if(hands.active)hands.stop('hidden');else if(flight||session)reset();else quiet()}});
for(let i=0;i<16;i++){const bar=elem('b');bar.style.animationDelay=(-.11*i+Math.sin(i))+'s';document.querySelector('.waves').append(bar)}
try{synth?.getVoices()}catch{}
let preparing=null,inspection=0,checked=false,repair=false;
const standalone=window.navigator.standalone||window.matchMedia('(display-mode:standalone)').matches;
show('homeNote',!standalone);if($('oldShell'))show('oldShell',false);
function packError(code){
 return ({
  storage:'儲存空間不足。請關閉私密瀏覽、騰出空間，或用下面「檔案」方式載入。',
  missing:'搵唔到完整離線包。請下載缺少嘅模型，或者揀返已存嘅檔案。',
  corrupt:'模型內容核對唔到。請用穩定 Wi-Fi 重新下載。',
  wrongfile:'請揀 TabiKoe-Voice.zip、TabiKoe-Translate.zip，或者解壓後嘅模型。',duplicate:'同一類模型只需要揀一個檔案。',
  timeout:'等候時間過長，請關閉其他分頁再試。',
  runtime:'裝置未能啟動本機模型。請關閉其他分頁再試，或先用常用句。',
  speech:'語音同翻譯未能一齊啟動。請關閉其他分頁再試。',
  busy:'請關閉其他翻譯分頁，再試一次。'
 })[code]||'未能讀取模型。請檢查網絡，或用下面「檔案」方式載入。';
}
function packMessage(msg,error=false){
 text('packMessage',msg);$('packMessage').dataset.error=String(error);
}
function updatePack(){
 const state=(id,ok,label)=>{text(id,label);$(id).dataset.ok=String(ok)};
 state('shellStatus',pack.shell,pack.shell?'已儲存':'未儲存');
 state('trialState',trialResult.includes('雙向'),trialResult||'未試講');
 text('packMode',standalone?'主畫面 App':'瀏覽器模式');
 text('netNow',navigator.onLine===false?(launchedOffline?'離線開啟':'目前離線'):'目前有網絡');
 for(const [key,label] of [['voice','239 MB'],['mt','623 MB']]){
  state(key+'Status',pack[key],pack.files[key]?(checked?'今次使用':'已揀檔案'):pack.saved[key]?(checked?'已儲存及核對':'已儲存'):label+' 待下載');
 }
 let voices=[];
 try{voices=['hk','ja'].filter(s=>voicesFor(s).matches.some(v=>v.localService===true))}catch{}
 state('voiceList',voices.length===2,voices.length===2?'粵語及日文 · 請試聽':voices.length===0?'未偵測到':voices[0]==='hk'?'欠日文':'欠廣東話');
 let summary=pack.ready?(pack.shell?(pack.selected?'本機檔案 · 重開要再揀':'已儲存 · 撳入去檢查'):'模型齊全 · 未能離線重開'):pack.voice?'下載翻譯模型 · 約 623 MB':pack.mt?'下載語音模型 · 約 239 MB':'下載語音同翻譯模型 · 約 870 MB';
 if(pack.ready&&pack.shell&&checked&&!pack.selected)summary=voices.length<2?'模型已核對 · 請檢查聲線':'模型已核對 · 請用飛行模式試講';
 text('packSummary',summary);
 $('packOpen').dataset.ok=String(pack.shell&&pack.ready&&checked&&voices.length===2);
 $('packOpen').firstElementChild.replaceWith(icon(pack.ready&&pack.shell?'shield':'save'));
 text('packStart',preparing?'取消準備':pack.ready?'檢查離線包':pack.selected?'下載其餘模型':'下載離線包');
 show('packRepair',repair&&!preparing&&pack.ready);
 $('chooseFile').disabled=!!preparing;
 show('restoreFiles',pack.selected&&pack.ready&&!preparing);
 show('trialStart',pack.ready&&!preparing);
 $('trialStart').setAttribute('aria-description','會開啟咪高峰，用本機模式自動朗讀。');
 show('backupHelp',!preparing&&!pack.ready);
 $('packStart').classList.toggle('secondary',pack.ready&&!preparing);
 $('packDialog').classList.toggle('canTest',pack.ready&&!preparing);
 text('packSize',pack.ready?'「檢查離線包」唔會開咪。「試連續對話」會開咪，用本機模式自動朗讀。':'首次下載約 870 MB，儲存約 625 MB。請連接 Wi-Fi，預留至少 1 GB 空間，保持畫面開啟。');
}
async function refreshPack(){
 if(preparing)return;
 const id=++inspection;
 await Promise.allSettled([pack.inspect(),pack.shellCheck()]);
 if(id===inspection)updatePack();
}
function openPack(){
 openDialog('packDialog');hands.discard();quiet();
 text('packSpeech','');updatePack();
 if(!preparing)refreshPack();
}
const stages={'store-voice':'儲存語音模型','store-mt':'儲存翻譯模型',voice:'下載語音模型',mt:'下載並精簡翻譯模型','check-voice':'核對語音模型','check-mt':'核對翻譯模型',run:'試行粵日雙向翻譯'};
function cancelPreparation(){
 if(!preparing)return;
 const task=preparing;preparing=null;
 task.abort();pack.release();show('packBar',false);
 packMessage('已取消。重新準備時會保留完整嘅模型。');updatePack();
}
function probeSpeech(signal){
 return new Promise((resolve,reject)=>{
  const w=new Worker('./voice/asr-worker.js');
  const done=ok=>{clearTimeout(timer);w.terminate();if(ok)resolve();else reject(Error('speech'))};
  const timer=setTimeout(()=>done(false),80000);
  signal.addEventListener('abort',()=>done(false),{once:true});
  w.onmessage=({data})=>{if(data.type==='ready')done(true);else if(data.type==='failure')done(false)};
  w.onerror=()=>done(false);
  w.postMessage({type:'load',local:true,file:pack.files.voice});
 });
}
async function preparePack(reinstall=false,restore=false){
 if(preparing){cancelPreparation();return}
 const task=preparing=new AbortController();inspection++;
 quiet();hands.discard();pack.release();checked=false;repair=false;
 const action=pack.ready&&!reinstall?'verify':'install';
 updatePack();show('packBar',true);$('packBar').removeAttribute('value');
 packMessage('檢查離線頁面…');
 let lock;
 try{
  navigator.storage?.persist?.().catch(()=>{});
  navigator.wakeLock?.request('screen').then(l=>{if(task!==preparing)l.release().catch(()=>{});else lock=l}).catch(()=>{});
  const stored=await pack.shellCheck();
  if(!stored&&navigator.onLine!==false)await pack.shellCheck(true);
  if(task!==preparing)return;
  updatePack();
  if(action==='install'&&navigator.onLine===false)throw Error('missing');
  let testing=false;
  const progress=d=>{
   if(d.part==='run')testing=true;
   if(testing){$('packBar').removeAttribute('value');packMessage(stages.run+'…');return}
   $('packBar').value=d.progress;
   packMessage(stages[d.part]+' · '+d.progress+'%');
   if(d.progress===100&&d.part.startsWith('check-')){
    const key=d.part.slice(6);if(!restore&&!pack.files[key])pack.saved[key]=true;
    updatePack();
   }
  };
  if(restore&&pack.selected){
   const saved=await pack.request('restore',{},progress);
   if(task!==preparing)return;
   for(const key of ['voice','mt']){
    if(saved[key]){pack.saved[key]=true;delete pack.files[key]}
   }
   updatePack();
   if(!await pack.shellCheck()&&navigator.onLine!==false)await pack.shellCheck(true);
   if(task!==preparing)return;
  }
  await pack.request(action,{},progress);
  if(task!==preparing)return;
  packMessage('測試語音同翻譯可唔可以一齊啟動…');
  await probeSpeech(task.signal);
  if(task!==preparing)return;
  await pack.shellCheck();if(task!==preparing)return;
  checked=true;net=false;write('onlineOptIn',false);prefs();
  packMessage(!pack.shell?'模型已核對，但未能儲存離線頁面。請保持此頁開啟，連線後再檢查。':pack.selected?'模型通過測試，今次由檔案讀取。重開後要再揀標示「今次使用」嘅檔案。':'兩個模型已儲存及核對。請試聽兩把聲，再開飛行模式重開試講。',!pack.shell);
 }catch(e){
  if(task!==preparing)return;
  repair=true;packMessage(packError(e.message),true);
  if(['wrongfile','corrupt'].includes(e.message)&&pack.selected)pack.files={};
  if(['missing','storage','network','wrongfile'].includes(e.message))$('backup').open=true;
  if(e.message==='storage'&&pack.shell&&navigator.onLine!==false&&!await pack.shellCheck())await pack.shellCheck(true);
 }finally{
  lock?.release().catch(()=>{});
  if(task===preparing){
   preparing=null;pack.release();show('packBar',false);updatePack();refreshPack();
  }
 }
}
bind('packOpen',openPack);
bind('packStart',()=>preparePack());
bind('packRepair',()=>preparePack(true));
bind('restoreFiles',()=>preparePack(false,true));
bind('chooseFile',()=>$('modelFiles').click());
$('modelFiles').addEventListener('change',async e=>{
 if(preparing)return;
 const files=Array.from(e.target.files);e.target.value='';if(!files.length)return;
 try{
  const parts=await selectModels(files);
  if(preparing||!$('packDialog').open)return;
  pack.files={...pack.files,...parts};trialResult='';checked=false;updatePack();$('packDialog').scrollTop=0;
  if(pack.ready)preparePack(false,true);
  else packMessage(pack.voice?'請再揀 TabiKoe-Translate.zip。':'請再揀 TabiKoe-Voice.zip。');
 }catch(e){packMessage(packError(e.message),true);$('packDialog').scrollTop=0}
});
$('packDialog').addEventListener('close',()=>{if(preparing){cancelPreparation();refreshPack()}});
bind('packHK',()=>speak('你好，我想去天橋立。','hk'));
bind('packJP',()=>speak('こんにちは。天橋立に行きたいです。','ja'));
synth?.addEventListener?.('voiceschanged',updatePack);
bind('deleteModel',async()=>{
 if(!window.confirm('移除手機瀏覽器儲存嘅語音同翻譯模型？「檔案」入面嘅副本會保留。'))return;
 hands.discard();pack.release();pack.files={};checked=false;repair=false;trialResult='';
 try{
  pack.saved=await pack.request('remove');modelCached=null;
  text('cacheMsg','已移除。下次用本機翻譯前請重新準備。');packMessage('');
 }catch{text('cacheMsg','未能移除，請關閉其他翻譯分頁再試。')}
 updatePack();modelHint();
});
window.addEventListener('pageshow',e=>{if(e.persisted)refreshPack()});

function renderTrial(){
 if(!trial)return;
 const got=trial.seen;
 text('trialSteps',got.size+' / 2');
 text('trialName',got.size===2?'兩個方向都已朗讀':'試講 · 本機模式');
 text('promptLine',got.size===2?'兩把聲都聽到嗎？':got.has('hk')?'明日は休みです。':'我聽日想去大阪。');
 text('trialNote',got.size===2?'請核對畫面同聲音。可以繼續傾，或者撳「結束對話」。':got.has('hk')?'等「可以講嘢」再講日文。讀音係 ashita wa yasumi desu。':'等畫面顯示「可以講嘢」，再講上面呢句。試講期間會自動朗讀。');
 show('trial',true);
}
bind('trialStart',()=>{
 if(preparing||!pack.ready)return;
 $('packDialog').close();reset();home();
 net=false;write('onlineOptIn',false);prefs();
 trial={offline:launchedOffline&&navigator.onLine===false,seen:new Set()};
 trialResult='';renderTrial();hands.start();
 if(hands.active)speak('翻訳を始めます。','ja');
});
for(const evt of ['online','offline'])window.addEventListener(evt,()=>{
 if(trial&&navigator.onLine!==false)trial.offline=false;
 updatePack();
});
prefs();chooseGroup(0);render();refreshPack();
