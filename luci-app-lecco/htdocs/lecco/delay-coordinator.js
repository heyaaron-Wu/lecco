// Same-origin cooperation. Only bounded, short-lived delay results may be shared.
// Credentials and raw upstream responses never enter the channel or storage.
export function createDelayCoordinator({locks=globalThis.navigator?.locks,Channel=globalThis.BroadcastChannel,now=Date.now,ttlMs=30000,timeoutMs=9000,spacingMs=2200,authorized=()=>true,onResult=()=>{},storage,crypto=globalThis.crypto,maxEntries=2048}={}){
 try{if(storage===undefined)storage=globalThis.localStorage;}catch{storage=null;}
 const activeKey='lecco-delay-active-v1',gateKey='lecco-delay-start-v1',prefix='lecco-delay-v1:',cache=new Map(),controllers=new Set();let channel=null,closed=false,lastStart=-Infinity;
 const keyOK=k=>typeof k==='string'&&k.length>0&&k.length<=2048;
 const failures=new Set(['DELAY_FAILED','TIMEOUT','RATE_LIMIT','BUSY_LOCK','STATE_CHANGED','READBACK_UNAVAILABLE','TRANSPORT','SCHEMA']);
 const valid=v=>v&&Number.isInteger(v.delayMs)&&v.delayMs>=0&&v.delayMs<=1500;
 const hit=k=>{const r=cache.get(k);if(!r)return null;if(now()<r.at||now()-r.at>=(r.code?Math.min(3000,ttlMs):ttlMs)){cache.delete(k);return null;}return r;};
 const put=(key,row)=>{cache.delete(key);cache.set(key,row);while(cache.size>maxEntries)cache.delete(cache.keys().next().value);};
 const publish=m=>{try{channel?.postMessage(m);}catch{}};
 try{if(Channel)channel=new Channel('lecco-delay-coordination-v1');}catch{}
 const usable=!!locks?.request&&!!channel;
 const diskValid=r=>r&&typeof r==='object'&&!Array.isArray(r)&&Object.keys(r).length===2&&Object.keys(r).every(k=>['at','delayMs','code'].includes(k))&&Number.isFinite(r.at)&&r.at>=0&&r.at<=now()&&now()-r.at<(r.code?Math.min(3000,ttlMs):ttlMs)&&(r.code?failures.has(r.code):valid(r));
 const diskGet=k=>{if(!k)return null;try{const raw=storage.getItem(k);if(!raw)return null;if(raw.length>160)throw Error('LIMIT');const r=JSON.parse(raw);if(diskValid(r))return r;storage.removeItem(k);}catch{}return null;};
 const diskPut=(k,r)=>{if(!k||!diskValid(r))return;try{const owned=[];if(storage.length>4096)return;for(let i=0;i<storage.length;i++){const n=storage.key(i);if(n?.startsWith(prefix)){let v;try{const raw=storage.getItem(n);if(raw?.length<=160)v=JSON.parse(raw);}catch{}owned.push({key:n,at:diskValid(v)?v.at:-Infinity});}}owned.sort((a,b)=>a.at-b.at);for(const v of owned)if(v.at===-Infinity)storage.removeItem(v.key);const live=owned.filter(v=>v.at!==-Infinity&&v.key!==k);while(live.length>=128)storage.removeItem(live.shift().key);storage.setItem(k,JSON.stringify(r));}catch{}};
 const sharedStart=()=>{try{const raw=storage?.getItem(gateKey);if(!raw)return;const at=Number(raw);if(raw.length<=16&&Number.isFinite(at)&&at>=0&&at<=now()&&now()-at<spacingMs)lastStart=Math.max(lastStart,at);else storage.removeItem(gateKey);}catch{}};
 const saveStart=()=>{try{storage?.setItem(gateKey,String(lastStart));}catch{}};
 const storageKey=async key=>{if(!storage||!crypto?.subtle)return null;try{const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(key));return prefix+Array.from(new Uint8Array(bytes),x=>x.toString(16).padStart(2,'0')).join('');}catch{return null;}};
 if(channel)channel.onmessage=({data:m})=>{
  if(closed||!m)return;
  if(m.type==='delay-result'&&keyOK(m.key)&&Number.isFinite(m.at)&&m.at<=now()&&now()-m.at<ttlMs&&valid(m)){const old=hit(m.key);if(old&&old.at>m.at)return;put(m.key,{at:m.at,delayMs:m.delayMs});if(!old||old.at!==m.at||old.delayMs!==m.delayMs)onResult(m.key,{at:m.at,delayMs:m.delayMs});}
  else if(m.type==='delay-error'&&keyOK(m.key)&&Number.isFinite(m.at)&&m.at<=now()&&now()-m.at<Math.min(3000,ttlMs)&&failures.has(m.code)){const old=hit(m.key);if(!old||old.at<=m.at)put(m.key,{at:m.at,code:m.code});}
  else if(m.type==='delay-query'&&keyOK(m.key)){const r=hit(m.key);if(r)publish({type:r.code?'delay-error':'delay-result',key:m.key,...r});publish({type:'delay-start',at:lastStart});}
  else if(m.type==='delay-start'&&Number.isFinite(m.at)&&m.at<=now()&&now()-m.at<spacingMs)lastStart=Math.max(lastStart,m.at);
 };
 const pause=(ms,signal)=>new Promise((resolve,reject)=>{let timer;const stop=()=>{clearTimeout(timer);signal.removeEventListener('abort',stop);reject(Error('CANCELLED'));};if(signal.aborted)return stop();signal.addEventListener('abort',stop,{once:true});timer=setTimeout(()=>{signal.removeEventListener('abort',stop);resolve();},ms);});
 async function run(key,probe,{verified=false,signal}={}){
  if(closed||signal?.aborted)throw Error(closed?'CLOSED':'CANCELLED');if(!keyOK(key))throw Error('SCHEMA');
  if(!authorized())throw Error('PERMISSION');
  const ac=new AbortController(),entry={abort:()=>ac.abort(),dispatched:false};controllers.add(entry);
  let deadline,diskKey=null,rejectSubscriber;const ownerToken=globalThis.crypto?.randomUUID?.()??String(Math.random());
  const lease=()=>{try{const raw=storage?.getItem(activeKey);if(!raw||raw.length>180)return null;const p=JSON.parse(raw);if(p&&Object.keys(p).length===2&&typeof p.token==='string'&&p.token.length<=64&&Number.isFinite(p.until)&&p.until>now()&&p.until-now()<=timeoutMs+500)return p;storage.removeItem(activeKey);}catch{}return null;};
  const claim=()=>{if(diskKey)try{storage.setItem(activeKey,JSON.stringify({token:ownerToken,until:now()+timeoutMs+250}));}catch{}};
  const release=()=>{try{const p=JSON.parse(storage?.getItem(activeKey)??'null');if(p?.token===ownerToken)storage.removeItem(activeKey);}catch{}};
  // Once an authorized probe has reached the device, cancelling its reader
  // must not abort another tab's useful result. It completes under the same
  // Web Lock and hard operation deadline; only the caller stops waiting.
  const cancelled=new Promise((_,reject)=>{rejectSubscriber=reject;});
  entry.cancel=()=>rejectSubscriber(Error('CLOSED'));
  const cancel=()=>{if(!entry.dispatched)ac.abort();rejectSubscriber(Error('CANCELLED'));};
  signal?.addEventListener('abort',cancel,{once:true});if(signal?.aborted)cancel();
  const check=()=>{if(closed||ac.signal.aborted)throw Error(closed?'CLOSED':'CANCELLED');if(!authorized())throw Error('PERMISSION');};
  const shared=r=>{if(r.code)throw Object.assign(Error(r.code),{shared:true});return{value:{delayMs:r.delayMs},at:r.at,shared:true,coordination:'shared'};};
  const work=async()=>{
   check();
   if(verified&&usable){
    const saved=diskGet(diskKey);if(saved){put(key,saved);return shared(saved);}
    publish({type:'delay-query',key});await pause(35,ac.signal);check();const old=hit(key);if(old)return shared(old);
    let orphan=lease();while(orphan){await pause(Math.min(250,Math.max(1,orphan.until-now())),ac.signal);check();orphan=lease();}const completed=diskGet(diskKey);if(completed){put(key,completed);return shared(completed);}
    sharedStart();await pause(Math.max(0,spacingMs-(now()-lastStart)),ac.signal);check();const again=hit(key);if(again)return shared(again);
    lastStart=now();saveStart();publish({type:'delay-start',at:lastStart});
   }
   entry.dispatched=true;clearTimeout(deadline);claim();
   let timer,abortProbe;try{
    const timeout=new Promise((_,reject)=>{timer=setTimeout(()=>{reject(Error('TIMEOUT'));ac.abort();},timeoutMs);});
    const aborted=new Promise((_,reject)=>{abortProbe=()=>reject(Error('CANCELLED'));ac.signal.addEventListener('abort',abortProbe,{once:true});});
    const raw=await Promise.race([Promise.resolve().then(()=>probe(ac.signal)),timeout,aborted]);
    if(!authorized())throw Error('PERMISSION');if(!valid(raw))throw Error('SCHEMA');
    const at=now();if(!(verified&&usable)&&!closed)onResult(key,{at,delayMs:raw.delayMs},{local:true});if(verified&&usable){if(!closed){put(key,{at,delayMs:raw.delayMs});onResult(key,{at,delayMs:raw.delayMs},{local:true});}diskPut(diskKey,{at,delayMs:raw.delayMs});publish({type:'delay-result',key,at,delayMs:raw.delayMs});}
    return{value:{delayMs:raw.delayMs},at,shared:false,coordination:verified&&usable?(diskKey?'shared':'broadcast-best-effort'):'degraded'};
   }catch(error){const code=error?.message;if(verified&&usable&&failures.has(code)){const at=now();if(!closed)put(key,{at,code});diskPut(diskKey,{at,code});publish({type:'delay-error',key,at,code});}throw error;}finally{release();clearTimeout(timer);ac.signal.removeEventListener('abort',abortProbe);}
  };
  const dispatch=async()=>{
   if(verified&&usable){diskKey=await storageKey(key);check();const old=hit(key);if(old)return shared(old);}
   return verified&&usable?locks.request('lecco-delay-scheduler',{mode:'exclusive',signal:ac.signal},work):work();
  };
  let rejectQueue;
  const queuedDeadline=new Promise((_,reject)=>{rejectQueue=reject;});
  deadline=setTimeout(()=>{if(!entry.dispatched){rejectQueue(Error('COORDINATOR_TIMEOUT'));ac.abort();}},timeoutMs+spacingMs+1000);
  const task=Promise.race([dispatch(),queuedDeadline]);
  // Always observe detached completion and release resources, even when its
  // original subscriber leaves. No result is fabricated for that subscriber.
  void task.finally(()=>{clearTimeout(deadline);ac.abort();controllers.delete(entry);}).catch(()=>{});
  try{return await Promise.race([task,cancelled]);}
  catch(error){if(signal?.aborted)throw Error('CANCELLED');if(closed)throw Error('CLOSED');throw error;}
  finally{signal?.removeEventListener('abort',cancel);}
 }
 return{available:usable,run,close(){closed=true;for(const e of controllers){if(!e.dispatched)e.abort();e.cancel?.();}cache.clear();channel?.close();}};
}
