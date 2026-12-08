// Native adapter IDs: historical Mihomo99e68e9 uses UUIDv6; current Meta also uses UUIDv4. No name/history-derived identity.
// Overview cache payload stays <=262144 bytes on the server; reserve 64
// ASCII characters on the wire for fixed cache-hit ageMs/reused metadata.
const MIHOMO_SCHEMA='LECCO-MIHOMO-1',TRAFFIC_SCHEMA='LECCO-TRAFFIC-1',MAX_POINTS=600,REQUEST_MS=4000,MAX_BACKOFF_MS=60000,DISPATCH_MS=5000;
const isObject=v=>v!==null&&typeof v==='object'&&!Array.isArray(v),nonNegativeInt=v=>Number.isSafeInteger(v)&&v>=0,cleanText=(v,max)=>typeof v==='string'&&v.length<=max&&!/[\u0000-\u001f\u007f]/.test(v);
export function validateMihomoPacket(p){
 if(!isObject(p)||p.schema!==MIHOMO_SCHEMA||p.source!=='Mihomo loopback API'||!isObject(p.data))return null;
 const d=p.data;if(!cleanText(d.version,128)||typeof d.meta!=='boolean'||!['rule','global','direct'].includes(d.mode)||!nonNegativeInt(d.connections)||d.connections>4096||!Array.isArray(d.groups)||d.groups.length>64)return null;
 const delay=v=>(v.delayMs===null||nonNegativeInt(v.delayMs)&&v.delayMs<=3600000)&&(v.delayAt===null||cleanText(v.delayAt,64));let total=0;
 const groups=d.groups.map(g=>{if(!isObject(g)||!cleanText(g.name,128)||!cleanText(g.type,64)||!(g.selected===null||cleanText(g.selected,128))||!delay(g))return null;
 const members=g.members===undefined?null:g.members;if(members!==null&&(!Array.isArray(members)||members.length>2048||members.some(n=>!cleanText(n,128))))return null;total+=members?.length??0;
 return{name:g.name,type:g.type,selected:g.selected,delayMs:g.delayMs,delayAt:g.delayAt,...(members!==null?{members:members.slice()}:{})};});if(total>8192||groups.some(g=>g===null))return null;
 let nodes;if(d.nodes!==undefined){if(!Array.isArray(d.nodes)||d.nodes.length>2048||d.nodes.some(n=>!isObject(n)||!cleanText(n.name,128)||!cleanText(n.type,64)||!delay(n)||!(n.providerName===undefined||n.providerName===null||cleanText(n.providerName,128))||!(n.proxyId===undefined||n.proxyId===null||/^[0-9a-f]{8}-[0-9a-f]{4}-[46][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(n.proxyId))))return null;nodes=d.nodes.map(n=>({name:n.name,type:n.type,delayMs:n.delayMs,delayAt:n.delayAt,...(n.providerName!==undefined?{providerName:n.providerName}:{}),...(n.proxyId!==undefined?{proxyId:n.proxyId}:{})}));const names=new Set(nodes.map(n=>n.name));if(names.size!==nodes.length||groups.some(g=>g.members?.some(n=>!names.has(n))))return null;}
 return{version:d.version,meta:d.meta,mode:d.mode,connections:d.connections,groups,...(nodes?{nodes}:{})};
}
export const UPLINK_TRAFFIC_SOURCE='KERNEL_MAIN_IPV4_DEVICE';
export function validateTrafficPacket(p,expectedSource=null){
 if(!isObject(p)||p.schema!==TRAFFIC_SCHEMA||(expectedSource!==null&&p.source!==expectedSource)||
    !['Mihomo /traffic',UPLINK_TRAFFIC_SOURCE].includes(p.source)||!isObject(p.data))return null;
 const {up,down}=p.data,{history,sample}=p;
 if(!nonNegativeInt(up)||!nonNegativeInt(down)||up>1e12||down>1e12)return null;
 if(history!==undefined&&(!validateTrafficHistory(history,sample)||p.historyLeaseMs!==600000||
    !(p.historyAfter==null||nonNegativeInt(p.historyAfter)&&p.historyAfter<=1e12)))return null;
 if(p.source===UPLINK_TRAFFIC_SOURCE&&
   (typeof p.device!=='string'||!(/^[a-zA-Z0-9_.-]{1,15}$/).test(p.device)||
    !nonNegativeInt(sample?.uptimeMs)||!nonNegativeInt(sample?.streamStartedUptimeMs)||
    sample.streamStartedUptimeMs>sample.uptimeMs||!Array.isArray(history)||
    (history.length>0&&history[0][1]<sample.streamStartedUptimeMs)))return null;
 return {up,down};
}
export function validateTrafficHistory(rows,sample){if(!Array.isArray(rows)||rows.length>600||!nonNegativeInt(sample?.uptimeMs))return false;let seq=-1,at=-1;for(const row of rows){if(!Array.isArray(row)||row.length!==4||row.some(v=>!nonNegativeInt(v)||v>1e12)||row[0]<=seq||row[1]<at||row[1]>sample.uptimeMs||nonNegativeInt(sample.sequence)&&row[0]>sample.sequence||sample.uptimeMs-row[1]>300000)return false;[seq,at]=row;}return true;}
export class RingBuffer{constructor(limit=MAX_POINTS){this.limit=Math.min(MAX_POINTS,Math.max(1,limit));this.points=[];}push(p){if(!isObject(p)||!Number.isFinite(p.at)||!nonNegativeInt(p.up)||!nonNegativeInt(p.down))return false;this.points.push({...p});this.points=this.points.filter(v=>v.at>=p.at-300000);if(this.points.length>this.limit)this.points.splice(0,this.points.length-this.limit);return true;}since(c){return this.points.filter(p=>p.at>=c);}clear(){this.points.length=0;}get length(){return this.points.length;}}
export function windowedPoints(points,nowAt,seconds){const end=Number.isFinite(nowAt)?nowAt:Date.now(),start=end-Math.max(1,seconds)*1000;return points.filter(p=>p.at>=start&&p.at<=end);}
export function linePath(points,key,start,end,width=1000,height=170,gapMs=2500,peak=null){if(!points.length||end<=start)return'';const max=Math.max(1,peak??Math.max(...points.map(p=>p[key])));let path='';points.forEach((p,i)=>{const prev=points[i-1],move=!prev||p.at-prev.at>gapMs,x=Math.max(0,Math.min(width,((p.at-start)/(end-start))*width)),y=height-(p[key]/max)*(height-15);path+=`${move?'M':'L'} ${x} ${y} `;});return path.trim();}
export function backoffDelay(f,base=1000){const n=Math.max(0,Number.isFinite(f)?Math.floor(f):0);return Math.min(MAX_BACKOFF_MS,Math.max(0,base)*(2**Math.min(n,16)));}
export function formatRate(v){if(!nonNegativeInt(v)||v>1e12)return'—';if(v<1000)return`${v} B/s`;const u=['kB/s','MB/s','GB/s'];let n=v/1000,i=0;while(n>=1000&&i<u.length-1){n/=1000;i++;}return`${n>=100?n.toFixed(0):n>=10?n.toFixed(1):n.toFixed(2)} ${u[i]}`;}

export const SOFT_TELEMETRY=new Set(['BUSY','BUSY_LOCK','RATE_LIMIT','TIMEOUT','TRANSPORT','UPSTREAM','CORE_UNAVAILABLE','UNAVAILABLE','BRIDGE_UNAVAILABLE','BASELINE','NO_UPLINK','COUNTER_RESET_OR_WRAP','SAMPLE_DELAY']);
const FIXED_ROUTES=Object.freeze({overview:'/cgi-bin/lecco-mihomo',traffic:'/cgi-bin/lecco-uplink-traffic',board:'/cgi-bin/lecco-data',cellular:'/cgi-bin/lecco-cellular'});
const BOARD_PROFILES=Object.freeze(new Set(['uplink-v1','legacy']));
// Only validated, projected snapshots live in this page's memory. Broadcasts
// contain no credential, SID or upstream raw response; nothing is persisted.
export function createSharedRequester({locks=globalThis.navigator?.locks,Channel=globalThis.BroadcastChannel,now=()=>Date.now(),fetcher=globalThis.fetch?.bind(globalThis),setTimer=setTimeout,clearTimer=clearTimeout,validators={},boardProfile='uplink-v1'}={}){
 if(!BOARD_PROFILES.has(boardProfile))throw new TypeError('BOARD_PROFILE');
 const cache=new Map(),pending=new Map();let closed=false,channel=null;
 const profileFor=kind=>kind==='board'?boardProfile:kind==='traffic'?'uplink-v1':null;
 const cacheKey=kind=>`${kind}:${profileFor(kind)??'default'}`;
 const messageProfile=kind=>profileFor(kind)??null;
 if(typeof window!=='undefined'&&Channel)try{channel=new Channel('lecco-readonly-snapshots-v10');}catch{}
 async function clean(kind,packet){if(kind==='board'||kind==='cellular'){try{if(kind==='board'){const hasUplink=Object.prototype.hasOwnProperty.call(packet??{},'uplink');if((boardProfile==='uplink-v1'&&!hasUplink)||(boardProfile==='legacy'&&hasUplink))return null;}return typeof validators[kind]==='function'?await validators[kind](packet):null;}catch{return null;}}const data=kind==='traffic'?validateTrafficPacket(packet,UPLINK_TRAFFIC_SOURCE):validateMihomoPacket(packet);if(!data||!isObject(packet.sample)||!nonNegativeInt(packet.sample.uptimeMs)||packet.sample.uptimeMs>1e12||!nonNegativeInt(packet.sample.elapsedMs)||packet.sample.elapsedMs>1e12||('ageMs'in packet.sample&&(!nonNegativeInt(packet.sample.ageMs)||packet.sample.ageMs>1e12))||('sequence'in packet.sample&&(!nonNegativeInt(packet.sample.sequence)||packet.sample.sequence>1e12))||('stale'in packet.sample&&typeof packet.sample.stale!=='boolean'))return null;const p={schema:kind==='traffic'?TRAFFIC_SCHEMA:MIHOMO_SCHEMA,source:kind==='traffic'?UPLINK_TRAFFIC_SOURCE:'Mihomo loopback API',data,...(kind==='traffic'?{device:packet.device}:{}),...(kind==='overview'&&packet.openclashLuci===true?{openclashLuci:true}:{})};if(isObject(packet.sample)&&nonNegativeInt(packet.sample.uptimeMs)&&nonNegativeInt(packet.sample.elapsedMs))p.sample={uptimeMs:packet.sample.uptimeMs,elapsedMs:packet.sample.elapsedMs,...(kind==='traffic'?{streamStartedUptimeMs:packet.sample.streamStartedUptimeMs}:{}),...(nonNegativeInt(packet.sample.ageMs)?{ageMs:packet.sample.ageMs}:{}),reused:packet.sample.reused===true,stale:packet.sample.stale===true,...(nonNegativeInt(packet.sample.sequence)?{sequence:packet.sample.sequence}:{}),...(packet.producerError&&SOFT_TELEMETRY.has(packet.producerError)?{producerError:packet.producerError}:{})};if(kind==='traffic'&&packet.history!==undefined){p.history=packet.history.map(row=>row.slice());p.historyLeaseMs=packet.historyLeaseMs;p.historyAfter=packet.historyAfter??null;}return p;}
 async function accept(kind,value,profile){const key=cacheKey(kind);if(closed||!FIXED_ROUTES[kind]||!isObject(value)||profile!==messageProfile(kind)||!Number.isFinite(value.receivedAt)||value.receivedAt>now()+100||now()-value.receivedAt>15000)return;const packet=await clean(kind,value.packet);if(!closed&&packet&&(!cache.has(key)||cache.get(key).receivedAt<value.receivedAt))cache.set(key,{packet,receivedAt:value.receivedAt,completedAt:now(),dispatchable:true, ...(kind==='board'?{profile:boardProfile}:{})});}
 if(channel)channel.onmessage=e=>{const m=e.data;const profile=messageProfile(m?.kind);if(m?.type==='snapshot')void accept(m.kind,m.value,m.profile).catch(()=>{});else if(m?.type==='invalidate'&&FIXED_ROUTES[m.kind]&&m.profile===profile&&['AUTH','PERMISSION','DISABLED','STATE','SCHEMA','CLEANUP_FAILED'].includes(m.code))cache.delete(cacheKey(m.kind));else if(m?.type==='probe'&&FIXED_ROUTES[m.kind]&&m.profile===profile&&cache.has(cacheKey(m.kind)))channel.postMessage({type:'snapshot',kind:m.kind,profile,value:cache.get(cacheKey(m.kind))});};
 const recent=(kind,previous)=>{const c=cache.get(cacheKey(kind)),sample=c?.packet.sample?.uptimeMs??c?.receivedAt;if(kind==='traffic'&&c?.packet.history&&c.packet.historyAfter!=null&&(previous==null||c.packet.historyAfter>previous))return null;const completedAt=c?.completedAt??c?.receivedAt;const ttl=kind==='traffic'?(c?.dispatchable?DISPATCH_MS:900):kind==='cellular'?9500:4500;if(!c||sample===previous||now()-completedAt>=ttl)return null;const out=structuredClone(c),age=Math.max(0,now()-c.receivedAt);if(out.packet?.sample){out.packet.sample.ageMs=age;out.packet.sample.stale=out.packet.sample.stale===true||age>(kind==='cellular'?60000:2500);}return{...out,reused:true};};
 async function perform(kind,signal,previous){
  if(closed||signal?.aborted)throw Error('CANCELLED');let hit=recent(kind,previous);if(hit)return hit;
  if(channel){channel.postMessage({type:'probe',kind,profile:messageProfile(kind)});await new Promise(r=>setTimer(r,25));if(signal?.aborted)throw Error('CANCELLED');hit=recent(kind,previous);if(hit)return hit;}
  const key=cacheKey(kind);let cancel;const interrupted=new Promise((_,reject)=>{cancel=()=>reject(Error('CANCELLED'));signal?.addEventListener('abort',cancel,{once:true});if(signal?.aborted)cancel();});let response,text;
  try{const boardQuery=kind==='board'?(boardProfile==='uplink-v1'?'?features=uplink-v1':''):'';response=await Promise.race([fetcher(FIXED_ROUTES[kind]+(boardQuery||(['overview','traffic'].includes(kind)&&nonNegativeInt(previous)&&previous<=1e12?'?after_sample='+String(previous):'')),{method:'GET',credentials:'omit',cache:'no-store',redirect:'error',signal}),interrupted]);text=await Promise.race([response.text(),interrupted]);}catch(error){if(kind==='board'&&error?.message!=='CANCELLED')cache.delete(key);throw error;}finally{signal?.removeEventListener('abort',cancel);}if(signal?.aborted)throw Error('CANCELLED');
  const clearBoard=()=>{if(kind==='board')cache.delete(key);};if(text.length>(kind==='cellular'?32768:kind==='board'?8192:kind==='overview'?262208:65536)) {clearBoard();throw Error('SCHEMA');}let packet;try{packet=JSON.parse(text);}catch{clearBoard();throw Error('SCHEMA');}if(!response.ok||packet?.error){const code=packet?.error?.code||'UNAVAILABLE';clearBoard();if(['AUTH','PERMISSION','DISABLED','STATE','SCHEMA','CLEANUP_FAILED'].includes(code)){cache.delete(key);channel?.postMessage({type:'invalidate',kind,profile:messageProfile(kind),code});}throw Error(code);}packet=await clean(kind,packet);if(!packet){clearBoard();throw Error('SCHEMA');}
  if(closed||signal?.aborted)throw Error('CANCELLED');
  // Browser receipt estimate, adjusted only for the device cache's reported age.
  // It is not an upstream emission timestamp or a newly collected point on reuse.
  const value={packet,receivedAt:now()-(packet.sample?.ageMs??0),completedAt:now(),dispatchable:false, ...(kind==='board'?{profile:boardProfile}:{})};cache.set(key,value);channel?.postMessage({type:'snapshot',kind,profile:messageProfile(kind),value});return {...structuredClone(value),reused:packet.sample?.reused===true};
 }
 function subscribe(work,signal){if(!signal)return work;if(signal.aborted)return Promise.reject(Error('CANCELLED'));return new Promise((resolve,reject)=>{const abort=()=>{signal.removeEventListener('abort',abort);reject(Error('CANCELLED'));};signal.addEventListener('abort',abort,{once:true});work.then(value=>{signal.removeEventListener('abort',abort);if(signal.aborted)reject(Error('CANCELLED'));else resolve(value);},error=>{signal.removeEventListener('abort',abort);reject(error);});});}
 return {read(kind,signal,previous){if(closed||signal?.aborted)return Promise.reject(Error('CANCELLED'));if(!FIXED_ROUTES[kind])return Promise.reject(Error('PERMISSION'));const key=cacheKey(kind),lockKey=`lecco-readonly:${kind}`;const prior=pending.get(key);if(prior&&!prior.signal?.aborted)return subscribe(prior.work,signal);const work=locks?.request?locks.request(lockKey,{mode:'exclusive',...(signal?{signal}:{})},()=>perform(kind,signal,previous)):perform(kind,signal,previous);const record={work,signal};pending.set(key,record);void work.finally(()=>{if(pending.get(key)===record)pending.delete(key);}).catch(()=>{});return subscribe(work,signal);},close(){closed=true;cache.clear();channel?.close();},get coordinated(){return !!locks?.request&&!!channel;}};
}
export function createTelemetryController({onMihomo,onTraffic,readMihomo=true,now=()=>Date.now(),setTimer=setTimeout,clearTimer=clearTimeout,requester}={}){
 const ring=new RingBuffer();let stopped=true,hidden=false,trafficPaused=false,heartbeatError=null,heartbeatTimer=null,heartbeatRequest=null,heartbeatCursor=null;const reader=requester??createSharedRequester({now,setTimer,clearTimer});
 const state={overview:{period:5000,min:5000,callback:onMihomo},traffic:{period:1000,min:1000,callback:onTraffic}};
 for(const s of Object.values(state))Object.assign(s,{timer:null,request:null,failures:0,lastStart:-Infinity,last:null,blocked:false,lastSample:null,lastSequence:null,sourceEpoch:null});
 const clear=s=>{if(s.timer!==null)clearTimer(s.timer);s.timer=null;};
 function schedule(kind,delay){const s=state[kind];clear(s);if((kind!=='overview'||readMihomo)&&!stopped&&!hidden&&!(kind==='traffic'&&trafficPaused)&&!s.blocked)s.timer=setTimer(()=>{s.timer=null;void run(kind);},Math.max(0,delay));}
 async function run(kind){
  const s=state[kind];if(kind==='overview'&&!readMihomo||stopped||hidden||(kind==='traffic'&&trafficPaused)||s.blocked||s.request)return;const controller=new AbortController(),r={controller};s.request=r;s.lastStart=now();let timedOut=false;
  const timeout=setTimer(()=>{timedOut=true;controller.abort();},REQUEST_MS);
  try{const value=await reader.read(kind,controller.signal,s.lastSample),data=kind==='traffic'?validateTrafficPacket(value.packet,UPLINK_TRAFFIC_SOURCE):validateMihomoPacket(value.packet);if(!data)throw Error('SCHEMA');if(value.packet.sample?.stale)throw Error(value.packet.sample.producerError||'TIMEOUT');if(stopped||hidden||(kind==='traffic'&&trafficPaused)||s.request!==r||controller.signal.aborted)return;
   s.failures=0;s.lastError=null;s.last={data,at:value.receivedAt,...(kind==='overview'?{openclashLuci:value.packet.openclashLuci===true}:{device:value.packet.device,source:value.packet.source})};const sample=value.packet.sample?.uptimeMs??value.receivedAt;const sequence=value.packet.sample?.sequence??null;const fresh=sample!==s.lastSample||sequence!==null&&sequence!==s.lastSequence;s.lastSample=sample;s.lastSequence=sequence;
   if(kind==='traffic'){
    const epoch=value.packet.sample.streamStartedUptimeMs;
    if(s.sourceEpoch!==null&&epoch!==s.sourceEpoch)ring.clear();
    s.sourceEpoch=epoch;
   }
   if(kind==='traffic'&&value.packet.history){const rows=value.packet.history,anchor=value.receivedAt-value.packet.sample.uptimeMs;const merged=new Map();const reset=ring.points.length&&(value.packet.sample.uptimeMs<(ring.points.at(-1).uptimeMs??0)||value.packet.sample.sequence<(ring.points.at(-1).sequence??0));if(!reset)for(const p of ring.points)if(p.sequence!=null)merged.set(p.sequence,p);for(const [sequence,uptimeMs,up,down]of rows){const existing=merged.get(sequence);if(existing&&(existing.uptimeMs!==uptimeMs||existing.up!==up||existing.down!==down))throw Error('SCHEMA');merged.set(sequence,existing??{sequence,uptimeMs,at:anchor+uptimeMs,up,down});}ring.points=[...merged.values()].sort((a,b)=>a.sequence-b.sequence).filter(p=>p.at>=now()-300000&&p.at<=now()).slice(-600);}
   else if(kind==='traffic'&&fresh)ring.push({at:value.receivedAt,...data});s.callback?.({...s.last,observedAt:now(),reused:!fresh,cached:value.reused===true,sourceSample:value.packet.sample??null,...(kind==='traffic'?{points:ring.points.slice()}:{})});
   // Device acquisition starts before a streaming read completes. Cache and
   // multi-tab delivery must not add a second full period after completion.
   const acquiredAgo=(value.packet.sample?.elapsedMs??0)+Math.max(0,now()-value.receivedAt);
   schedule(kind,Math.max(0,s.period-(now()-s.lastStart),value.packet.sample?s.period-acquiredAgo:0));
  }catch(error){if(stopped||hidden||(kind==='traffic'&&trafficPaused)||s.request!==r||controller.signal.aborted&&!timedOut)return;const code=timedOut?'TIMEOUT':String(error?.message??'UNAVAILABLE');s.failures++;s.lastError=code;s.blocked=!SOFT_TELEMETRY.has(code);
   const retryMs=s.blocked?null:Math.min(60000,Math.max(kind==='traffic'?1000:5000,backoffDelay(s.failures-1)));
   if(s.blocked){s.last=null;if(kind==='traffic')ring.clear();}
   if(kind==='traffic'&&['BASELINE','NO_UPLINK','COUNTER_RESET_OR_WRAP','SAMPLE_DELAY'].includes(code))s.last=null;
   s.callback?.({error:Error(code),at:now(),last:s.last,stale:!!s.last,retryMs,...(kind==='traffic'?{points:ring.points.slice()}:{})});if(retryMs!==null)schedule(kind,retryMs);
  }finally{clearTimer(timeout);if(s.request===r)s.request=null;}
 }
 function stopHeartbeat(){if(heartbeatTimer!==null)clearTimer(heartbeatTimer);heartbeatTimer=null;heartbeatRequest?.abort();heartbeatRequest=null;}
 // A page pause suppresses display reads; a bounded lease heartbeat is not a UI sample.
 function heartbeat(){
  if(stopped||!(hidden||trafficPaused)||state.traffic.blocked||heartbeatTimer!==null||heartbeatRequest)return;
  heartbeatTimer=setTimer(async()=>{
   heartbeatTimer=null;if(stopped||!(hidden||trafficPaused))return;
   const ac=new AbortController();heartbeatRequest=ac;const timeout=setTimer(()=>ac.abort(),REQUEST_MS);
   try{const value=await reader.read('traffic',ac.signal,heartbeatCursor??state.traffic.lastSample);if(!ac.signal.aborted)heartbeatCursor=value.packet.sample?.uptimeMs??heartbeatCursor;}
   catch(error){const code=String(error?.message??'UNAVAILABLE');if(!ac.signal.aborted&&!SOFT_TELEMETRY.has(code)&&code!=='CANCELLED'){state.traffic.blocked=true;heartbeatError=code;}}
   finally{clearTimer(timeout);if(heartbeatRequest===ac)heartbeatRequest=null;heartbeat();}
  },60000);
 }
 function cancelKind(s){clear(s);const r=s.request;s.request=null;r?.controller.abort();}
 function cancel(){for(const s of Object.values(state))cancelKind(s);}
 function reportHeartbeatError(){if(hidden||trafficPaused)return;const code=heartbeatError??(state.traffic.blocked?state.traffic.lastError:null);if(!code)return;heartbeatError=null;state.traffic.last=null;ring.clear();state.traffic.callback?.({error:Error(code),at:now(),last:null,stale:false,retryMs:null,points:[]});}
 return {ring,
  start(){if(!stopped)return;stopped=false;for(const s of Object.values(state)){s.blocked=false;s.failures=0;}heartbeatError=null;if(!hidden){void run('overview');void run('traffic');}heartbeat();},
  refresh(){if(stopped||hidden)return false;let started=false;for(const[k,s]of Object.entries(state)){if(s.request||k==='traffic'&&trafficPaused)continue;s.blocked=false;s.failures=0;const delay=Math.max(0,s.min-(now()-s.lastStart));schedule(k,delay);started=true;}return started;},
  pauseTraffic(){if(trafficPaused)return;trafficPaused=true;cancelKind(state.traffic);heartbeat();},
  resumeTraffic(){if(!trafficPaused)return;trafficPaused=false;if(!hidden)stopHeartbeat();reportHeartbeatError();const s=state.traffic;if(!hidden&&!s.request&&!s.blocked)schedule('traffic',Math.max(0,s.min-(now()-s.lastStart)));},
  pause(){if(hidden)return;hidden=true;cancel();heartbeat();},
  resume(){if(stopped)return;hidden=false;if(!trafficPaused)stopHeartbeat();else heartbeat();reportHeartbeatError();for(const[k,s]of Object.entries(state))if(!s.request&&!s.blocked)schedule(k,Math.max(0,s.min-(now()-s.lastStart)));},
  stop(){stopped=true;cancel();stopHeartbeat();if(!requester)reader.close();},
  get lifecycle(){return{stopped,hidden,trafficPaused,heartbeatActive:heartbeatTimer!==null||!!heartbeatRequest};},
  get state(){return Object.fromEntries(Object.entries(state).map(([k,s])=>[k,{blocked:s.blocked,inFlight:!!s.request,lastStart:s.lastStart}]));}
 };
}
export function describeDelay(group,nowAt=Date.now()){if(group.delayMs===null)return{state:'missing',value:'无已有延迟记录',time:'未提供'};const at=Date.parse(group.delayAt),value=`${group.delayMs} ms`;if(!Number.isFinite(at)||at-nowAt>30000)return{state:'unknown',value:value+' · 时效未知（仅历史记录）',time:group.delayAt??'未提供'};const old=nowAt-at>300000;return{state:old?'stale':'recorded',value:value+(old?' · 过期（超过5分钟，仅历史记录）':' · 已有记录（5分钟内，非实时测速）'),time:new Date(at).toLocaleString('zh-CN',{hour12:false})};}
