// Making files smaller, and turning sound and video into other formats. Each returns { blob, ext, note }.
import * as MB from './lib/mediabunny.min.mjs';
import { bitmap } from './img.js';
import { shrink } from './shrink.js';
import {registerAacEncoder} from './lib/mediabunny-aac-encoder.min.mjs';
import {unzipSync,zipSync,Zip,ZipDeflate,ZipPassThrough} from './lib/fflate.mjs';

const EXT={video:'mp4 mov m4v avi mkv webm 3gp wmv mts m2ts ts mpg mpeg flv gif',audio:'mp3 m4a aac wav ogg oga opus amr flac wma 3ga caf aif aiff',
 image:'jpg jpeg png webp heic heif bmp avif jfif',pdf:'pdf',office:'docx xlsx pptx docm xlsm pptm odt ods odp epub',
 packed:'zip rar 7z gz xz bz2 zst apk jar aab'};
const MIME={'video/mp4':'mp4','video/quicktime':'mov','video/3gpp':'3gp','video/webm':'webm','video/x-matroska':'mkv','audio/mpeg':'mp3','audio/mp4':'m4a','audio/ogg':'ogg','audio/opus':'opus','audio/amr':'amr','audio/wav':'wav','audio/x-wav':'wav','audio/aac':'aac','image/jpeg':'jpg','image/png':'png','image/webp':'webp','image/heic':'heic','image/heif':'heif','image/gif':'gif','application/pdf':'pdf'};
export const extOf=n=>{const m=/\.([^.\/]+)$/.exec(n);return m?m[1].toLowerCase():''};
export function fixName(n,mime){const m=MIME[mime];return extOf(n)||!m?n:n+'.'+m}
export function kindOf(name){const e=extOf(name);for(const k in EXT)if(EXT[k].split(' ').includes(e))return k;return 'other'}
export const outMime=e=>({mp4:'video/mp4',mp3:'audio/mpeg',m4a:'audio/mp4',jpg:'image/jpeg',png:'image/png',webp:'image/webp',pdf:'application/pdf',zip:'application/zip',
 docx:'application/vnd.openxmlformats-officedocument.wordprocessingml.document',xlsx:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',pptx:'application/vnd.openxmlformats-officedocument.presentationml.presentation'})[e]||'application/octet-stream';
const LEVEL={light:{side:1920,bpp:.07,akbps:96,iq:.86,iside:4000,dpi:200},mid:{side:1280,bpp:.055,akbps:48,iq:.78,iside:2560,dpi:150},strong:{side:854,bpp:.045,akbps:32,iq:.62,iside:1600,dpi:100}};
export const lv=s=>LEVEL[s.level]||LEVEL.mid;
export function targetOf(f,s){return s.mode=='target'?(+s.target_mb||10)*1e6:s.mode=='ratio'?f.size*(+s.ratio||.1):0}

export class Cancelled extends Error{constructor(){super('בוטל')}}
const chk=job=>{if(job.cancelled)throw new Cancelled};

// ---------- workers (הקוד וה-wasm נטענים בדף ונשלחים ל-worker, בלי גישת רשת) ----------
const cache={};
const once=(k,f)=>cache[k]||(cache[k]=f().catch(e=>{delete cache[k];throw e}));
const txt=u=>once(u,async()=>(await fetch(u)).text());
const wasm=u=>once(u,async()=>WebAssembly.compile(await (await fetch(u)).arrayBuffer()));
const INST=`const inst=m=>(imp,cb)=>{WebAssembly.instantiate(m,imp).then(i=>cb(i,m),e=>postMessage({err:'wasm: '+e.message}));return{}};`;
const FF=`let c,log=[],lim=[];
onmessage=async({data:d})=>{try{
 if(d.op=='init'){c=await createFFmpegCore({mainScriptUrlOrBlob:'x#'+btoa(JSON.stringify({wasmURL:d.wasm}))});c.setLogger(({message})=>{log.push(message);if(log.length>400)log.splice(0,200);const t=/time=(\\d+):(\\d+):([\\d.]+)/.exec(message);if(t)postMessage({time:t[1]*3600+t[2]*60+ +t[3]})});
  c.FS.mkdir('/in');c.FS.mount(c.FS.filesystems.WORKERFS,{blobs:[{name:d.name,data:d.file}]},'/in');return postMessage({ok:1})}
 log=[];c.reset();const ret=await c.exec(...d.args);
 let out=null;if(d.out&&ret===0){out=c.FS.readFile(d.out);c.FS.unlink(d.out)}else if(d.out)try{c.FS.unlink(d.out)}catch(e){}
 postMessage({ok:1,ret,log:log.join('\\n'),out},out?[out.buffer]:[]);
}catch(e){postMessage({err:String(e&&e.message||e)+' '+log.slice(-3).join(' ')})}}`;
const GS=INST+`onmessage=async({data:d})=>{const err=[];let total=0,n=0;const line=t=>{let m;if(m=/Processing pages \\d+ through (\\d+)/.exec(t))total=+m[1];else if(/^Page \\d+/.test(t)){n++;postMessage({time:total?n/total:0})}else err.push(t)};
const sink=()=>{let b='';return c=>{if(c===null||c===10){if(b)line(b);b=''}else b+=String.fromCharCode(c&255)}};
try{const c=await Module({noInitialRun:true,instantiateWasm:inst(d.module),stdout:sink(),stderr:sink()});c.FS.mkdir('/in');c.FS.mount(c.WORKERFS,{blobs:[{name:'a.pdf',data:d.file}]},'/in');
 let ret=0;try{ret=await c.callMain(d.args)}catch(e){if(typeof e.status==='number')ret=e.status;else throw e}
 let out=null;if(ret===0)out=c.FS.readFile('/out.pdf');postMessage({ok:1,ret,out,total,n,log:err.join('\\n')},out?[out.buffer]:[]);
}catch(e){postMessage({err:String(e&&e.message||e)+' '+err.slice(-3).join(' ')})}}`;
class Eng{
 static async make(job,js,glue){const e=new Eng;e.job=job;const u=URL.createObjectURL(new Blob([await txt(js),'\n;',glue],{type:'text/javascript'}));e.w=new Worker(u);e.u=u;job.stops.add(e.stopFn=()=>e.kill(new Cancelled));chk(job);return e}
 call(msg,onTime){return new Promise((res,rej)=>{this.rej=rej;this.w.onerror=x=>rej(new Error(x.message||'המנוע נכשל'));this.w.onmessage=({data:d})=>{if('time'in d)onTime&&onTime(d.time);else if(d.err)rej(new Error(d.err));else res(d)};this.w.postMessage(msg)})}
 kill(err){this.w.terminate();URL.revokeObjectURL(this.u);this.job.stops.delete(this.stopFn);if(err&&this.rej)this.rej(err)}
}
async function ffOpen(job,file){const m=await once('ffurl',async()=>URL.createObjectURL(new Blob([await (await fetch('lib/ffmpeg-core.wasm')).arrayBuffer()],{type:'application/wasm'})));const e=await Eng.make(job,'lib/ffmpeg-core.js',FF);const name='i.'+(extOf(job.name)||'bin');
 try{await e.call({op:'init',wasm:m,file,name});e.path='/in/'+name;
  const log=(await e.call({args:['-hide_banner','-i',e.path]})).log;const d=/Duration: (\d+):(\d+):([\d.]+)/.exec(log),v=/Stream #.*Video:.*?(\d{2,5})x(\d{2,5})/.exec(log),vc=/Stream #.*Video: (\w+)/.exec(log),ac=/Stream #.*Audio: (\w+)/.exec(log),a=/Stream #.*Audio:.*?(\d+) Hz/.exec(log),fps=/([\d.]+) fps/.exec(log);
  e.info={dur:d?d[1]*3600+d[2]*60+ +d[3]:0,w:v?+v[1]:0,h:v?+v[2]:0,ar:a?+a[1]:0,video:!!v,audio:/Stream #.*Audio:/.test(log),fps:fps?+fps[1]:30,vc:vc?vc[1]:'',ac:ac?ac[1]:''};return e}catch(x){e.kill();throw x}}
async function ffRun(e,args,out,prog){const r=await e.call({args:['-hide_banner',...args,out],out},t=>e.info.dur&&prog(Math.min(.99,t/e.info.dur)));
 if(r.ret!==0||!r.out||!r.out.length)throw new Error('ffmpeg: '+r.log.split('\n').slice(-3).join(' '));
 const ts=[...r.log.matchAll(/time=(\d+):(\d+):([\d.]+)/g)].pop();const got=ts?ts[1]*3600+ts[2]*60+ +ts[3]:0;
 checkDur(e.info.dur,got);return r.out}
function checkDur(a,b){if(a>2&&b>0&&b<a-Math.max(1.5,a*.02))throw new Error(`הפלט קצר מהמקור (${b.toFixed(1)} מתוך ${a.toFixed(1)} שניות)`)}

// ---------- שמע ----------
export async function audio(job,file,s,prog){
 const e=await ffOpen(job,file);try{
  if(!e.info.audio)throw new Error('לא נמצא פס קול בקובץ');
  const mp3=s.afmt!='m4a',tg=targetOf(file,s);let k=lv(s).akbps,note='';
  if(tg&&e.info.dur){k=Math.floor(tg*8/e.info.dur*.95/1000);if(k<16)note='הגודל שביקשת קטן מדי להקלטה באורך הזה';k=Math.max(16,Math.min(192,k))}
  if(mp3){const T=[16,24,32,40,48,56,64,80,96,112,128,160,192],mx=e.info.ar&&e.info.ar<=12000?64:e.info.ar&&e.info.ar<=24000?160:192;k=T.filter(x=>x<=Math.min(k,mx)).pop()||16}const srcK=e.info.dur?file.size*8/e.info.dur/1000:0;if(!tg&&srcK)k=Math.max(16,Math.min(k,mp3?k:Math.ceil(srcK)));
  const want=k<=24?16000:k<=64?22050:44100;const rates=[8000,11025,12000,16000,22050,24000,32000,44100,48000];const cap=Math.min(want,e.info.ar||want);const ar=rates.filter(r=>r<=cap).pop()||8000;
  if(s.sample)e.info.dur=Math.min(e.info.dur,s.sample);
  const out=await ffRun(e,[...(s.sample?['-t',''+s.sample]:[]),'-i',e.path,'-map','0:a:0','-vn','-c:a',mp3?'libmp3lame':'aac','-b:a',k+'k','-ar',''+ar,...(s.mono?['-ac','1']:[]),...(mp3?[]:['-movflags','+faststart'])],mp3?'/o.mp3':'/o.m4a',prog);
  return{blob:new Blob([out],{type:mp3?'audio/mpeg':'audio/mp4'}),ext:mp3?'mp3':'m4a',note}
 }finally{e.kill()}}

// ---------- וידאו ----------
function plan(w,h,fps,dur,size,s,abps){ // רזולוציה וקצב
 const long=Math.max(w,h),tg=targetOf({size},s),L=lv(s);const f=(+s.fps_max&&fps>+s.fps_max+1)?+s.fps_max:Math.min(fps||30,240);
 const dims=side=>{const r=side&&side<long?side/long:1;const ev=x=>Math.max(16,Math.round(x*r/2)*2);return[ev(w),ev(h)]};
 let vb,d;const src=size*8/dur;
 if(tg&&dur){vb=Math.max(80e3,Math.min(tg*8/dur*.96-abps,src));
  if(s.max_side!='auto')d=dims(+s.max_side);else for(const c of[1920,1280,960,854,640,480]){d=dims(c);if(vb/(d[0]*d[1]*f)>=.035)break}}
 else{d=dims(s.max_side=='auto'?L.side:+s.max_side);const px=d[0]*d[1]*f;vb=px*L.bpp*Math.pow(1280*720*30/px,.25);if(dur)vb=Math.min(vb,Math.max(80e3,src*.85-abps))}
 return{w:d[0],h:d[1],fps:f,cap:f<fps-1,vb:Math.round(vb),tg}}
export async function videoHW(job,file,s,prog){
 const input=new MB.Input({source:new MB.BlobSource(file),formats:MB.ALL_FORMATS});
 try{
  const vt=await input.getPrimaryVideoTrack();if(!vt)throw new Error('no video track');
  const at=s.drop_audio?null:await input.getPrimaryAudioTrack();
  if(!await vt.canDecode())throw new Error('undecodable '+await vt.getCodec());
  const W=await vt.getDisplayWidth(),H=await vt.getDisplayHeight(),dur=await input.computeDuration(),fps=(await vt.computePacketStats(120)).averagePacketRate;
  const abps=at?+s.v_akbps*1000:0,p=plan(W,H,fps,dur,file.size,s,abps);
  let codec=s.vcodec=='hevc'&&await MB.canEncodeVideo('hevc',{width:p.w,height:p.h,bitrate:p.vb})?'hevc':'avc';
  if(!await MB.canEncodeVideo(codec,{width:p.w,height:p.h,bitrate:p.vb}))throw new Error('no encoder');
  let sr,ch;if(at){ch=s.mono?1:Math.min(2,await at.getNumberOfChannels());sr=await at.getSampleRate();if(![44100,48000].includes(sr))sr=48000;
   if(!job.aac){if(!await MB.canEncodeAudio('aac',{numberOfChannels:ch,sampleRate:sr,bitrate:abps}))regAac();job.aac=1}}
  let vb=p.vb,last=null;
  for(let n=0;n<3;n++){chk(job);
   const target=new MB.BufferTarget(),output=new MB.Output({format:new MB.Mp4OutputFormat({fastStart:'in-memory'}),target});
   const c=await MB.Conversion.init({input,output,tracks:'primary',showWarnings:false,...(s.sample&&dur>s.sample?{trim:{start:0,end:s.sample}}:{}),
    video:{width:p.w,height:p.h,fit:'fill',codec,bitrate:Math.round(vb),forceTranscode:true,keyFrameInterval:4,...(p.cap?{frameRate:p.fps}:{})},
    audio:at?{codec:'aac',bitrate:abps,numberOfChannels:ch,sampleRate:sr,forceTranscode:true}:{discard:true}});
   if(!c.isValid||c.discardedTracks.some(d=>!['discarded_by_user','max_track_count_reached'].includes(d.reason)&&(d.track===vt||d.track===at)))throw new Error('track cannot be converted');
   const stop=()=>c.cancel().catch(()=>{});job.stops.add(stop);c.onProgress=x=>prog(Math.min(.99,x),n);
   try{await c.execute()}catch(x){chk(job);throw x}finally{job.stops.delete(stop)}chk(job);
   const blob=new Blob([target.buffer],{type:'video/mp4'});
   const chkIn=new MB.Input({source:new MB.BlobSource(blob),formats:MB.ALL_FORMATS});checkDur(s.sample?Math.min(dur,s.sample):dur,await chkIn.computeDuration());if(at&&!await chkIn.getPrimaryAudioTrack())throw new Error('audio lost');chkIn.dispose();
   if(!last||blob.size<last.size)last=blob;if(!p.tg||blob.size<=p.tg||vb<=80e3)break;
   vb=Math.max(80e3,vb*p.tg/blob.size*.93)}
  return{blob:last,ext:'mp4',note:miss(last,p.tg).slice(2)}
 }finally{input.dispose()}}
let aacDone=false;function regAac(){if(!aacDone){registerAacEncoder();aacDone=true}}
const miss=(b,t)=>t&&b.size>t*1.01?', לא ניתן להגיע לגודל שביקשת':'';
async function videoSW(job,file,s,prog){
 const e=await ffOpen(job,file);try{const i=e.info;if(!i.video)throw new Error('לא נמצא וידאו בקובץ');
  const gif=extOf(job.name)=='gif',au=i.audio&&!s.drop_audio,abps=au?+s.v_akbps*1000:0;const p=plan(i.w,i.h,i.fps,i.dur||1,file.size,s,abps);if(s.sample)i.dur=Math.min(i.dur,s.sample);
  const side=Math.max(p.w,p.h);const vf=`scale='if(gt(iw,ih),min(${side},iw),-2)':'if(gt(iw,ih),-2,min(${side},ih))',scale=trunc(iw/2)*2:trunc(ih/2)*2`+(p.cap?`,fps=${p.fps}`:'');
  let vb=p.vb,out;for(let n=0;n<3;n++){const k=Math.round(vb/1000);
   out=await ffRun(e,[...(s.sample?['-t',''+s.sample]:[]),'-i',e.path,'-map','0:v:0',...(au?['-map','0:a:0','-c:a','aac','-b:a',s.v_akbps+'k',...(s.mono?['-ac','1']:[])]:['-an']),'-vf',vf,'-c:v','libx264','-preset','veryfast','-pix_fmt','yuv420p',
     ...(p.tg||!i.dur?['-b:v',k+'k']:['-crf',s.level=='light'?'22':s.level=='strong'?'29':'25']),'-maxrate',Math.round(k*1.5)+'k','-bufsize',k*2+'k','-movflags','+faststart'],'/o.mp4',x=>prog(x,n));
   if(!p.tg||out.length<=p.tg||vb<=80e3)break;vb=Math.max(80e3,vb*p.tg/out.length*.93)}
  const blob=new Blob([out],{type:'video/mp4'});return{blob,ext:'mp4',note:gif?'GIF הומר לסרטון MP4':miss(blob,p.tg).slice(2)}
 }finally{e.kill()}}
export async function video(job,file,s,prog){
 if(s.engine!='sw'&&'VideoEncoder'in self&&!/^(gif|avi|wmv|flv|mpg|mpeg)$/.test(extOf(job.name))){
  try{return await videoHW(job,file,s,prog)}catch(x){chk(job);console.warn('hw failed:',x);job.say('המקודד המהיר של הטלפון לא מתאים לקובץ, ממשיך בדרך איטית יותר');job.hwErr=String(x)}}
 return videoSW(job,file,s,prog)}

// ---------- תמונות ----------
const decode=file=>bitmap(file);
function draw(bm,scale,bg){let w=bm.width,h=bm.height,src=bm;const tw=Math.max(1,Math.round(w*scale)),th=Math.max(1,Math.round(h*scale));
 for(;;){const nw=Math.max(tw,Math.ceil(w/2)),nh=Math.max(th,Math.ceil(h/2));const c=new OffscreenCanvas(nw,nh),x=c.getContext('2d');if(!x)throw new Error('התמונה גדולה מדי לזיכרון');x.imageSmoothingQuality='high';if(bg){x.fillStyle='#fff';x.fillRect(0,0,nw,nh)}x.drawImage(src,0,0,nw,nh);src=c;w=nw;h=nh;if(w==tw&&h==th)return c}}
function hasAlpha(bm){const c=draw(bm,Math.min(1,256/Math.max(bm.width,bm.height)));const d=c.getContext('2d').getImageData(0,0,c.width,c.height).data;for(let i=3;i<d.length;i+=4)if(d[i]<250)return true;return false}
function exifOf(u){if(u[0]!=255||u[1]!=216)return null;for(let i=2;i+4<u.length&&u[i]==255;){const l=u[i+2]<<8|u[i+3];if(u[i+1]==0xDA)break;
  if(u[i+1]==0xE1&&u[i+4]==69&&u[i+5]==120&&u[i+6]==105&&u[i+7]==102){const x=u.slice(i,i+2+l),t=10,v=new DataView(x.buffer),le=x[t]==73;
   try{const o=t+v.getUint32(t+4,le),n=v.getUint16(o,le);for(let k=0;k<n;k++)if(v.getUint16(o+2+k*12,le)==0x112)v.setUint16(o+2+k*12+8,1,le)}catch(e){return null}return x}i+=2+l}return null}
export async function image(job,file,s,prog,fixed){
 const bm=await decode(file,job.name);chk(job);const long=Math.max(bm.width,bm.height),L=lv(s),tg=fixed?0:targetOf(file,s);
 const src=extOf(job.name),alpha=/^(png|webp|avif)$/.test(src)&&hasAlpha(bm);
 const type=fixed||(s.ifmt=='webp'||(s.ifmt=='auto'&&alpha)?'image/webp':'image/jpeg');const bg=type=='image/jpeg';
 const enc=(c,q)=>c.convertToBlob({type,quality:q});let blob,c;
 if(!tg){c=draw(bm,Math.min(1,L.iside/long),bg);blob=await enc(c,L.iq)}
 else{let sc=Math.min(1,4000/long),n=0;for(;;){chk(job);c=draw(bm,sc,bg);blob=await enc(c,.5);prog(Math.min(.9,++n/8));if(blob.size<=tg||Math.max(c.width,c.height)<400)break;sc*=Math.max(.5,Math.min(.85,Math.sqrt(tg/blob.size)))}
  if(blob.size<=tg){let lo=.5,hi=.92;for(let i=0;i<5;i++){const m=(lo+hi)/2,b=await enc(c,m);if(b.size<=tg){blob=b;lo=m}else hi=m}}}
 bm.close();
 if(type=='image/jpeg'&&s.exif){const x=exifOf(new Uint8Array(await file.slice(0,300000).arrayBuffer()));if(x)blob=new Blob([blob.slice(0,2),x,blob.slice(2)],{type})}
 return{blob,ext:type=='image/webp'?'webp':type=='image/png'?'png':'jpg',note:miss(blob,tg).slice(2)}}

// ---------- PDF ----------
async function contains(file,strs){const te=new TextEncoder,pats=strs.map(x=>te.encode(x));const N=4<<20;for(let o=0;o<file.size;o+=N-32){const t=new TextDecoder('latin1').decode(await file.slice(o,o+N).arrayBuffer());if(strs.some(x=>t.includes(x)))return true}return false}
async function gs(job,file,dpi,gray,prog,keepJpeg){const m=await wasm('lib/gs.wasm'),e=await Eng.make(job,'lib/gs.js',GS);try{
 const args=['-dNOPAUSE','-dBATCH','-dSAFER','-sDEVICE=pdfwrite','-dCompatibilityLevel=1.5','-dPDFSETTINGS=/'+(dpi>=100?'ebook':'screen'),'-dDetectDuplicateImages=true','-dCompressFonts=true','-dAutoRotatePages=/None',
  '-dDownsampleColorImages=true','-dDownsampleGrayImages=true','-dDownsampleMonoImages=true','-dColorImageDownsampleType=/Bicubic','-dGrayImageDownsampleType=/Bicubic',
  '-dColorImageResolution='+dpi,'-dGrayImageResolution='+dpi,'-dMonoImageResolution='+Math.max(200,dpi*2),'-dColorImageDownsampleThreshold=1.0','-dGrayImageDownsampleThreshold=1.0',
  '-dPassThroughJPEGImages='+(keepJpeg?'true':'false'),...(gray?['-sColorConversionStrategy=Gray','-dProcessColorModel=/DeviceGray']:[]),'-sOutputFile=/out.pdf','/in/a.pdf'];
 const r=await e.call({module:m,file,args},prog);
 if(/password|encrypt/i.test(r.log)&&(r.ret||!r.n))throw new Error('ה־PDF מוגן בסיסמה');
 if(r.ret||!r.out||!r.n)throw new Error('עיבוד ה־PDF נכשל: '+r.log.split('\n').slice(-2).join(' '));
 if(r.total&&r.n!=r.total)throw new Error(`עובדו ${r.n} מתוך ${r.total} עמודים, הפלט לא נשמר`);
 return{blob:new Blob([r.out],{type:'application/pdf'}),pages:r.n,dpi}}finally{e.kill()}}
export async function pdf(job,file,s,prog){try{return await pdfGs(job,file,s,prog)}catch(x){chk(job);if(/בסיסמה/.test(x.message))throw new Error('locked');
  // The big engine gave up (memory, mostly): the pictures alone can still be made smaller.
  console.warn('gs failed:',x);const b=new Uint8Array(await file.arrayBuffer()),n=await shrink(b,s.level,prog,()=>!job.cancelled);chk(job);return{blob:new Blob([n],{type:'application/pdf'}),ext:'pdf',note:''}}}
async function pdfGs(job,file,s,prog){
 if(!s.signed&&await contains(file,['/ByteRange']))return{keep:true,note:'מסמך חתום דיגיטלית, נשאר ללא שינוי'};
 const tg=targetOf(file,s);let r;
 if(!tg)r=await gs(job,file,lv(s).dpi,s.gray,prog,s.level=='light');
 else{const L=[200,150,120,100,85,72,60,50];let lo=0,hi=L.length-1,n=0,best=null,small=null;
  while(lo<=hi){const m=(lo+hi)>>1,x=await gs(job,file,L[m],s.gray,p=>prog((n+p)/4));n++;if(!small||x.blob.size<small.blob.size)small=x;if(x.blob.size<=tg){best=x;hi=m-1}else lo=m+1}
  r=best||small}
 return{blob:r.blob,ext:'pdf',note:tg&&r.blob.size>tg?'לא ניתן להגיע לגודל שביקשת':''}}

// ---------- Office ----------
export async function office(job,file,s,prog){
 if(!s.signed&&/(^|\/)_xmlsignatures\//.test(Object.keys(await zipNames(file)).join('\n')))return{keep:true,note:'מסמך חתום דיגיטלית, נשאר ללא שינוי'};
 const files=unzipSync(new Uint8Array(await file.arrayBuffer())),names=Object.keys(files),out={};let i=0,cnt=0;
 const tg=targetOf(file,s),lvls=tg?['light','mid','strong']:[s.level];let blob;
 for(const level of lvls){cnt=0;i=0;for(const n of names){chk(job);let d=files[n];const e=extOf(n);
   if(/^(jpg|jpeg|png)$/.test(e)&&d.length>20000)try{const r=await image({name:n,cancelled:false},new Blob([d]),{...s,mode:'quality',level,ifmt:'jpeg',exif:false},()=>{},e=='png'?'image/png':'image/jpeg');if(r.blob.size<d.length){d=new Uint8Array(await r.blob.arrayBuffer());cnt++}}catch(x){console.warn(n,x)}
   out[n]=[d,{level:n=='mimetype'?0:9}];prog(++i/names.length*.95)}
  blob=new Blob([zipSync(out)],{type:outMime(extOf(job.name))});if(!tg||blob.size<=tg)break}
 return{blob,ext:extOf(job.name),note:tg&&blob.size>tg?'לא ניתן להגיע לגודל שביקשת':cnt?`הוקטנו ${cnt} תמונות במסמך`:''}}
async function zipNames(file){const r={};unzipSync(new Uint8Array(await file.arrayBuffer()),{filter:f=>{r[f.name]=1;return false}});return r}

// ---------- ZIP ----------
export async function zipBlob(items,job,prog,store){const parts=[];let err;const z=new Zip((e,d)=>{if(e)err=e;else parts.push(d)});let done=0;const total=items.reduce((a,x)=>a+x.blob.size,0)||1;const used=new Set;
 for(const it of items){let n=it.name;for(let k=2;used.has(n);k++)n=it.name.replace(/(\.[^.]*)?$/,` (${k})$1`);used.add(n);
  const f=store?new ZipPassThrough(n):new ZipDeflate(n,{level:9});z.add(f);for(let o=0;o<it.blob.size;o+=1<<20){chk(job);if(err)throw err;const u=new Uint8Array(await it.blob.slice(o,o+(1<<20)).arrayBuffer());f.push(u,false);done+=u.length;prog(done/total);await new Promise(r=>setTimeout(r))}f.push(new Uint8Array(0),true)}
 z.end();if(err)throw err;return new Blob(parts,{type:'application/zip'})}
export async function other(job,file,s,prog){return{blob:await zipBlob([{name:job.name,blob:file}],job,prog),ext:'zip',append:true,note:'נארז ל־ZIP, בלי לפגוע בתוכן'}}
export async function packed(){return{keep:true}}
export const RUN={video,audio,image,pdf,office,packed,other};

// ---------- sound and video formats ----------
const A={mp3:['-c:a','libmp3lame','-q:a','2'],m4a:['-c:a','aac','-b:a','192k','-movflags','+faststart'],wav:['-c:a','pcm_s16le'],ogg:['-c:a','libvorbis','-q:a','5'],opus:['-c:a','libopus','-b:a','96k'],flac:['-c:a','flac'],aac:['-c:a','aac','-b:a','192k','-f','adts']};
const TYPE={mp3:'audio/mpeg',m4a:'audio/mp4',wav:'audio/wav',ogg:'audio/ogg',opus:'audio/ogg',flac:'audio/flac',aac:'audio/aac',mp4:'video/mp4',mov:'video/quicktime',mkv:'video/x-matroska',webm:'video/webm',avi:'video/x-msvideo',gif:'image/gif',png:'image/png',bmp:'image/bmp',tiff:'image/tiff'};
export const isSound=e=>e in A;
// The same sound in another wrapping: nothing is encoded again.
const asIs=(to,ac)=>to=='m4a'&&ac=='aac'||to=='mp3'&&ac=='mp3'||to=='flac'&&ac=='flac'||(to=='opus'||to=='ogg')&&ac=='opus'||to=='ogg'&&ac=='vorbis';
const X264=['-c:v','libx264','-preset','veryfast','-crf','20','-pix_fmt','yuv420p','-vf','scale=trunc(iw/2)*2:trunc(ih/2)*2'];
// What each container can hold as it is, without encoding again.
const HOLDS={mp4:[/^(h264|hevc)$/,/^aac$/],mov:[/^(h264|hevc)$/,/^aac$/],mkv:[/./,/./],webm:[/^(vp8|vp9|av1)$/,/^(opus|vorbis)$/]};
async function viaPhone(job,file,to,prog){
 const input=new MB.Input({source:new MB.BlobSource(file),formats:MB.ALL_FORMATS});
 try{
  const vt=await input.getPrimaryVideoTrack();if(!vt)throw new Error('no video');const at=await input.getPrimaryAudioTrack(),dur=await input.computeDuration();
  const F={mp4:()=>new MB.Mp4OutputFormat({fastStart:'in-memory'}),mov:()=>new MB.MovOutputFormat({fastStart:'in-memory'}),mkv:()=>new MB.MkvOutputFormat(),webm:()=>new MB.WebMOutputFormat()}[to](),target=new MB.BufferTarget(),output=new MB.Output({format:F,target});
  if(at&&to!='webm'&&!await MB.canEncodeAudio('aac'))regAac();
  // MP4 and MOV go to phones and to WhatsApp, which open H.264 with AAC and little else.
  const strict=to=='mp4'||to=='mov',vc=await vt.getCodec(),ac=at&&await at.getCodec();
  const c=await MB.Conversion.init({input,output,tracks:'primary',showWarnings:false,...(strict&&!/^(avc|hevc)$/.test(vc)?{video:{codec:'avc'}}:{}),...(strict&&at&&ac!='aac'?{audio:{codec:'aac'}}:{})});
  if(!c.isValid||c.discardedTracks.some(d=>d.track===vt||d.track===at))throw new Error('track cannot be converted');
  const stop=()=>c.cancel().catch(()=>{});job.stops.add(stop);c.onProgress=x=>prog(Math.min(.99,x));
  try{await c.execute()}catch(x){chk(job);throw x}finally{job.stops.delete(stop)}chk(job);
  const blob=new Blob([target.buffer],{type:TYPE[to]}),t=new MB.Input({source:new MB.BlobSource(blob),formats:MB.ALL_FORMATS});
  try{checkDur(dur,await t.computeDuration());if(at&&!await t.getPrimaryAudioTrack())throw new Error('audio lost')}finally{t.dispose()}
  return blob}finally{input.dispose()}}
export async function media(job,file,to,prog){
 if(!isSound(to)&&to in HOLDS&&'VideoEncoder'in self&&!/^(gif|avi|wmv|flv|mpg|mpeg)$/.test(extOf(job.name)))try{return{blob:await viaPhone(job,file,to,prog),ext:to}}catch(x){chk(job);console.warn('phone encoder:',x)}
 const e=await ffOpen(job,file);
 try{const i=e.info,o='/o.'+to,go=(a,p=prog)=>ffRun(e,['-i',e.path,...a],o,p);let out;
  if(isSound(to)){if(!i.audio)throw new Error('no-sound');
   if(asIs(to,i.ac))try{out=await go(['-map','0:a:0','-vn','-c:a','copy'])}catch(x){chk(job);out=null}
   out??=await go(['-map','0:a:0','-vn',...A[to]])}
  else{if(!i.video)throw new Error('no-video');
   if(to=='gif'){const f=`fps=12,scale='min(480,iw)':-2:flags=lanczos,split[a][b];[a]palettegen=stats_mode=diff[p];[b][p]paletteuse=dither=bayer:bayer_scale=4`;out=await go(['-an','-filter_complex',f,'-loop','0'])}
   else{const H=HOLDS[to],fast=to=='mkv'||to=='webm'?[]:['-movflags','+faststart'],maps=['-map','0:v:0',...(i.audio?['-map','0:a:0']:[])];
    if(H&&H[0].test(i.vc)&&(!i.audio||H[1].test(i.ac)))try{out=await go([...maps,'-c','copy',...fast])}catch(x){chk(job);out=null}
    out??=await go([...maps,...(to=='webm'?['-c:v','libvpx','-deadline','realtime','-cpu-used','8','-crf','12','-b:v','3M','-pix_fmt','yuv420p','-c:a','libopus','-b:a','128k']:to=='avi'?['-c:v','mpeg4','-q:v','3','-c:a','libmp3lame','-b:a','192k']:[...X264,'-c:a','aac','-b:a','160k',...fast])])}}
  return{blob:new Blob([out],{type:TYPE[to]}),ext:to}}finally{e.kill()}}
/** A picture (as PNG) in a format that the browser cannot write. */
export async function picture(job,png,to){const e=await ffOpen({name:to=='png'?'a.tiff':'a.png',stops:job.stops,get cancelled(){return job.cancelled}},png);
 try{const r=await e.call({args:['-hide_banner','-i',e.path,...(to=='gif'?['-filter_complex','split[a][b];[a]palettegen[p];[b][p]paletteuse']:to=='tiff'?['-compression_algo','deflate']:to=='bmp'?['-pix_fmt','bgr24']:[]),'-frames:v','1','/o.'+to],out:'/o.'+to});if(r.ret||!r.out)throw new Error('ffmpeg: '+r.log.slice(-200));return new Blob([r.out],{type:TYPE[to]})}finally{e.kill()}}

// ---------- what to expect ----------
/** Length and picture size, without decoding. */
export async function probe(file){const input=new MB.Input({source:new MB.BlobSource(file),formats:MB.ALL_FORMATS});
 try{const v=await input.getPrimaryVideoTrack(),a=await input.getPrimaryAudioTrack();return{dur:await input.computeDuration(),w:v?await v.getDisplayWidth():0,h:v?await v.getDisplayHeight():0,fps:v?(await v.computePacketStats(120)).averagePacketRate:0,sound:!!a,vc:v?await v.getCodec():'',ac:a?await a.getCodec():''}}catch(e){return null}finally{input.dispose()}}
/** How many bytes a second of this sound takes in each format: three short pieces of it are really made. */
export async function soundRates(job,file,dur){const e=await ffOpen(job,file);
 try{const i=e.info,r={};if(!i.audio)return r;const n=dur>16?4:dur,at=dur>16?[.2,.5,.8].map(x=>x*(dur-n)):[0];
  for(const to in A){let sum=0;for(const s of at){const o='/s.'+to,a=t=>e.call({args:['-hide_banner','-ss',s.toFixed(2),'-t',''+n,'-i',e.path,'-map','0:a:0','-vn',...t,o],out:o});
    let x=asIs(to,i.ac)?await a(['-c:a','copy']):null;if(!x||x.ret||!x.out)x=await a(A[to]);if(x.ret||!x.out){sum=0;break}sum+=x.out.length}
   if(sum)r[to]=sum/(n*at.length)}
  return r}finally{e.kill()}}
/** Video that can move to another wrapping as it is keeps its size. */
export const keepsSize=(p,to)=>!!(p&&p.vc&&HOLDS[to]&&HOLDS[to][0].test(p.vc=='avc'?'h264':p.vc)&&(!p.ac||HOLDS[to][1].test(p.ac)));
/** About how big the result will be; 0 when it cannot be told beforehand. */
export function guess(file,kind,s,p){if(!p||!p.dur)return 0;
 if(kind=='video'&&p.w){const ab=p.sound&&!s.drop_audio?+s.v_akbps*1000:0,q=plan(p.w,p.h,p.fps||30,p.dur,file.size,s,ab);return Math.min(file.size,(q.vb+ab)*p.dur/8*1.02)}
 if(kind=='audio')return Math.min(file.size,lv(s).akbps*1000*p.dur/8);
 return 0}
