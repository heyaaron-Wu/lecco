import {createSignalBarStabilizer,signalBarsState,supportedRsrpSourceUnit} from './signal-bars.js';
import {vendorReferenceRange,vendorReferenceRsrp,projectThermalZones,projectBridgeView} from './cellular-diagnostics.js';
import {radioTechnology} from './cellular-display.js';
import {CELLULAR_HTTP_TTL_MS,createCellularSourceManager,resolveCellularSources} from './cellular-sources.js';

const SCHEMA='LECCO-CELLULAR-1',SOURCE='Communication shell fixed GET',MAX_RECORDS=16,MAX_STRING=64,REQUEST_MS=6000,MIN_SPACING=10000,BASE_POLL=30000,MAX_BACKOFF=120000;
const BRIDGE_POLL=11000;
const object=v=>v!==null&&typeof v==='object'&&!Array.isArray(v),text=v=>typeof v==='string'&&v.length>0&&v.length<=MAX_STRING&&!/[\u0000-\u001f\u007f]/.test(v),integer=v=>Number.isSafeInteger(v)&&v>=0&&v<=1e12,raw=v=>v===null||typeof v==='number'&&Number.isFinite(v)&&Math.abs(v)<=Number.MAX_SAFE_INTEGER||text(v);
const SOFT=new Set(['BUSY','BUSY_LOCK','RATE_LIMIT','TIMEOUT','UNAVAILABLE','TRANSPORT','UPSTREAM']);
const THERMAL_CODES=new Set(['AUTH','PERMISSION','CONFIG','TIMEOUT','LIMIT','SCHEMA','TRANSPORT','UPSTREAM','UNAVAILABLE','STATE','BUSY']);
const SIGNAL_FRESH_MS=CELLULAR_HTTP_TTL_MS;
const signalIsFresh=(at,now)=>Number.isFinite(at)&&at>0&&at<=now&&now-at<=SIGNAL_FRESH_MS;
// Optional opaque key assigned by a trusted projection for a proven primary cell.
const validServingKey=value=>typeof value==='string'&&/^[A-Za-z0-9:_-]{1,64}$/.test(value);
function privateManagementUrl(v){if(typeof v!=='string')return false;const m=/^http:\/\/([^/:]+):9527\/$/.exec(v);if(!m)return false;const a=m[1].split('.');if(a.length!==4||a.some(x=>!/^(?:0|[1-9]\d{0,2})$/.test(x)||Number(x)>255))return false;const[x,y]=a.map(Number);return x===10||x===192&&y===168||x===172&&y>=16&&y<=31;}
function validRecord(v){return object(v)&&Number.isInteger(v.index)&&v.index>=1&&v.index<=MAX_RECORDS&&(v.technologyRaw===null||text(v.technologyRaw))&&(v.technologyField===null||text(v.technologyField))&&['EXPLICIT','UNKNOWN','CONFLICT'].includes(v.attribution)&&(v.attribution==='UNKNOWN'?v.technologyRaw===null&&v.technologyField===null:text(v.technologyRaw)&&text(v.technologyField))&&raw(v.bandRaw)&&(!('arfcnRaw'in v)||raw(v.arfcnRaw))&&(!('pciRaw'in v)||raw(v.pciRaw))&&raw(v.rsrpRaw)&&raw(v.rsrqRaw)&&raw(v.sinrRaw);}
function timing(v){return object(v)&&['startedUptimeMs','uptimeMs','elapsedMs'].every(k=>integer(v[k]))&&v.uptimeMs-v.startedUptimeMs===v.elapsedMs;}
function sample(v){if(!timing(v)||!timing(v.network)||!timing(v.shell)||v.network.startedUptimeMs<v.startedUptimeMs||v.shell.startedUptimeMs<v.network.uptimeMs||v.shell.uptimeMs>v.uptimeMs||('ageMs'in v&&!integer(v.ageMs))||('stale'in v&&typeof v.stale!=='boolean')||('reused'in v&&typeof v.reused!=='boolean'))return null;const copy=x=>({startedUptimeMs:x.startedUptimeMs,uptimeMs:x.uptimeMs,elapsedMs:x.elapsedMs});const thermal=timing(v.thermal)&&v.thermal.startedUptimeMs>=v.shell.uptimeMs&&v.thermal.uptimeMs<=v.uptimeMs?copy(v.thermal):null;return{...copy(v),network:copy(v.network),shell:copy(v.shell),...(thermal?{thermal}:{}),...('ageMs'in v?{ageMs:v.ageMs}:{}),...('stale'in v?{stale:v.stale}:{}),...('reused'in v?{reused:v.reused}:{})};}
export function validateCellularPacket(p){
 if(!object(p)||p.schema!==SCHEMA||p.source!==SOURCE||!privateManagementUrl(p.managementUrl)||!object(p.data)||!object(p.data.network)||!object(p.data.shell)||!object(p.data.units))return null;
 const n=p.data.network,s=p.data.shell,u=p.data.units;
 if(!['available','error'].includes(n.state)||!['available','error'].includes(s.state)||!supportedRsrpSourceUnit(u.rsrp)||u.rsrq!=='UNVERIFIED'||u.sinr!=='UNVERIFIED')return null;
 if(n.state==='available'){if(!Array.isArray(n.records)||n.records.length>MAX_RECORDS||('registration'in n&&!['UNKNOWN','REGISTERED','DISCONNECTED'].includes(n.registration))||!(n.technologyRaw===null||text(n.technologyRaw))||n.records.some((r,i)=>!validRecord(r)||r.index!==i+1||('servingCellKey'in r&&!validServingKey(r.servingCellKey))))return null;}else if(!text(n.code))return null;
 if(s.state==='available'){if(!(s.version===null||text(s.version))||!(s.uptimeSeconds===null||Number.isSafeInteger(s.uptimeSeconds)&&s.uptimeSeconds>=0))return null;}else if(!text(s.code))return null;
 if(s.state==='available'&&s.memoryRaw!=null){const m=s.memoryRaw;if(!object(m)||Object.keys(m).length!==3||!Number.isSafeInteger(m.total)||!Number.isSafeInteger(m.free)||m.total<0||m.free<0||m.free>m.total||m.unit!=='UNVERIFIED')return null;}
 const t=p.sample===undefined?undefined:sample(p.sample);if(p.sample!==undefined&&!t)return null;
 const thermalProfile=s.state==='available'&&s.version?.trim()==='2024-10-24 12:09 [sms only]';
 const thermalCode=thermalProfile?(p.sample?.thermal!=null&&!t?.thermal?'SCHEMA':s.thermalCode!=null?(THERMAL_CODES.has(s.thermalCode)?s.thermalCode:'UNAVAILABLE'):null):null;
 const zones=thermalProfile&&!thermalCode?projectThermalZones(s.thermalZonesMilliC):null;
 const bridge=projectBridgeView(p.data.bridge);
 return{schema:SCHEMA,source:SOURCE,managementUrl:p.managementUrl,...(t?{sample:t}:{}),data:{network:n.state==='available'?{state:'available',technologyRaw:n.technologyRaw,...('registration'in n?{registration:n.registration}:{}),records:n.records.map(r=>({index:r.index,technologyRaw:r.technologyRaw,technologyField:r.technologyField,attribution:r.attribution,bandRaw:r.bandRaw,arfcnRaw:r.arfcnRaw??null,pciRaw:r.pciRaw??null,rsrpRaw:r.rsrpRaw,rsrqRaw:r.rsrqRaw,sinrRaw:r.sinrRaw,...(u.rsrp==='VERIFIED_RSRP_DBM'&&validServingKey(r.servingCellKey)?{servingCellKey:r.servingCellKey}:{})}))}:{state:'error',code:n.code},shell:s.state==='available'?{state:'available',version:s.version,uptimeSeconds:s.uptimeSeconds,...('memoryRaw'in s?{memoryRaw:s.memoryRaw?{total:s.memoryRaw.total,free:s.memoryRaw.free,unit:'UNVERIFIED'}:null}:{}),...(zones?{thermalZonesMilliC:zones}:{}),...(thermalCode?{thermalCode}:{})}:{state:'error',code:s.code},units:{rsrp:u.rsrp,rsrq:u.rsrq,sinr:u.sinr},...(bridge?{bridge}:{})}};
}
// Source availability never implies cellular registration or Internet reachability.
export function cellularViewState(result,now=result.now??result.at??Date.now()){
 const sources={};for(const name of ['network','shell']){const raw=result.data?.data?.[name];sources[name]=result.sources?.[name]??{state:raw?.state==='available'?'current':'error',code:raw?.code??null,value:raw?.state==='available'?raw:null,at:raw?.state==='available'?result.at:0};}
 const values=Object.values(sources);
 const selected=result.sourceSelection?.fields;
 const coverage=selected?[selected.records.state,selected.serviceVersion.state]:values.map(s=>s.state.toUpperCase());
 const current=coverage.filter(state=>state==='CURRENT').length,stale=coverage.includes('STALE');
 const condition=current===2?'connected':current?'degraded':stale?'stale':'disconnected';
 const bridgeCurrent=selected?.technology.source==='OFONO_SYSTEM_BUS'&&selected.technology.state==='CURRENT'||
  selected?.registration.state==='CURRENT';
 const chosenAttachment=selected?.attachment;
 const attachment=chosenAttachment&&(chosenAttachment.expiresAt===null||now<=chosenAttachment.expiresAt)?
  chosenAttachment:resolveCellularSources(result.data,{...result,sources,now}).fields.attachment;
 const registration=attachment.state==='CURRENT'?
  ({registered:'REGISTERED',roaming:'REGISTERED',DISCONNECTED:'DISCONNECTED'})[attachment.value]??'UNKNOWN':'UNKNOWN';
 const availability=!current&&bridgeCurrent?'degraded':condition;
 return{sources,condition:availability,status:current===2?'可读取':current||bridgeCurrent?'部分可用':stale?'数据已过期':'来源不可用',
  freshAt:Math.max(0,...values.map(s=>s.at??0),selected?.technology.receivedAt??0,selected?.registration.receivedAt??0),
  network:sources.network.value,shell:sources.shell.value,registration,attachment,selected};
}
export function cellularManagementUrl(result,now=Date.now()){
 if(!result?.data||result.error||result.data.sample?.stale===true)return null;
 const shell=cellularViewState(result).sources.shell;
 const url=result.data.managementUrl;
 return shell.state==='current'&&signalIsFresh(shell.at,now)&&privateManagementUrl(url)?url:null;
}
export function cellularSignalInput(result, now=Date.now(),view=result?cellularViewState(result,now):null){
 const source=view?.sources.network;
 const packetSample=result?.data?.sample;
 const stale=source?.state==='stale'||source?.state==='current'&&
  (packetSample?.stale===true||now-(source.at??0)>SIGNAL_FRESH_MS);
 const records=view?.network?.records??[];
 const primary=records.filter(r=>validServingKey(r.servingCellKey));
 const record=primary.length===1?primary[0]:null;
 const missing=!records.length?'未取得无线记录':!record?'主服务小区未确认':
  record.attribution!=='EXPLICIT'?'无线记录制式未知':null;
 const disconnected=view?.registration==='DISCONNECTED';
 return{rsrpRaw:record?.rsrpRaw,technology:record?.technologyRaw,unit:result?.data?.data?.units?.rsrp,
  servingCellKey:record?.servingCellKey,stale:!disconnected&&stale,disconnected,missing};
}

export function createCellularSignalPresenter(){
 const stabilize=createSignalBarStabilizer();
 let lastResult,lastNetworkFresh=false,lastShellFresh=false,attachmentExpiresAt,lastComputedAt,expiresAt=-Infinity,model;
 return (result,now=Date.now())=>{
  const network=result?.sources?.network,shellSource=result?.sources?.shell;
  const networkAt=network?network.at:result?.at;
  const shellAt=shellSource?shellSource.at:result?.at;
  const networkFresh=signalIsFresh(networkAt,now),shellFresh=signalIsFresh(shellAt,now);
  if(model&&result===lastResult&&networkFresh===lastNetworkFresh&&shellFresh===lastShellFresh&&
     now>=lastComputedAt&&(attachmentExpiresAt==null||now<=attachmentExpiresAt))return model;
  const view=result?cellularViewState(result,now):null;
  const disconnected=view?.registration==='DISCONNECTED';
  if(now>expiresAt)stabilize({});
  lastResult=result;lastNetworkFresh=networkFresh;lastShellFresh=shellFresh;
  lastComputedAt=now;attachmentExpiresAt=view?.attachment.expiresAt;
  expiresAt=networkFresh?networkAt+SIGNAL_FRESH_MS:-Infinity;
  const input=cellularSignalInput(result,now,view);
  if(!disconnected&&view?.sources.network.state==='current'&&!networkFresh)input.stale=true;
  const packet=result?.data,sample=packet?.sample;
  const sourceKey=input.servingCellKey?JSON.stringify([packet?.managementUrl,input.unit,radioTechnology(input.technology)?.identity,input.servingCellKey]):null;
  model=stabilize(input,{sourceKey,sampledAt:view?.sources.network.sample?.uptimeMs??sample?.network?.uptimeMs,
   reused:result?.reused===true||sample?.reused===true});
  const shell=view?.sources.shell;
  if(model.state!=='unknown'||!networkFresh||!shellFresh||view?.sources.network.state!=='current'||shell?.state!=='current')return model;
  const reference=vendorReferenceRange(view.network.records,{managementUrl:packet?.managementUrl,shellVersion:shell.value?.version,sourceUnit:input.unit});
  if(reference){
   const scope=reference.count===reference.total?`${reference.count} 条记录`:`${reference.count}/${reference.total} 条记录可分级`;
   model={...model,source:'VENDOR_REFERENCE',reference,label:`厂商参考：${reference.range}`,
    ariaLabel:`厂商参考：${reference.range}（${scope}）。主服务小区信号强度未知`};
  }
  return model;
 };
}

const referenceBars={'极差':1,'较差':1,'一般':2,'较好':3,'好':4};

export function createHomeCellularSignalPresenter(){
 let lastResult,lastSignal,display;
 let profileKey=null,lastStamp=null,level=0,pending=null;
 const reset=()=>{profileKey=null;lastStamp=null;level=0;pending=null;};

 return (result,signal,now=Date.now())=>{
  if(display&&result===lastResult&&signal===lastSignal)return display;
  lastResult=result;lastSignal=signal;
  const save=value=>(display=value);
  if(signal.state!=='unknown'||!result?.data){reset();return save(signal);}

  const view=cellularViewState(result);
  const shell=view.sources.shell,network=view.sources.network;
  const context={managementUrl:result.data.managementUrl,shellVersion:shell.value?.version,sourceUnit:result.data.data.units.rsrp};
  const records=view.network?.records??[];
  if(signal.source!=='VENDOR_REFERENCE'){
   reset();
   const shellExpired=shell.state==='stale'||(shell.state==='current'&&now-shell.at>SIGNAL_FRESH_MS);
   if(network.state==='current'&&shellExpired&&vendorReferenceRange(records,context)){
    return save({...signalBarsState({stale:true}),ariaLabel:'厂商参考已过期，主服务小区信号强度未知'});
   }
   return save(signal);
  }

  const grades=records.map(record=>vendorReferenceRsrp(record.rsrpRaw,context)).filter(Boolean).sort((a,b)=>a.percent-b.percent);
  if(!grades.length){reset();return save(signalBarsState());}
  // A lower median represents the available records without choosing a cell.
  const candidate=referenceBars[grades[Math.floor((grades.length-1)/2)].label];
  const rawRat=view.network.technologyRaw;
  const key=JSON.stringify([context.managementUrl,context.shellVersion,context.sourceUnit,radioTechnology(rawRat)?.identity??rawRat?.trim().toUpperCase()]);
  const sample=result.data.sample;
  const stamp=network.sample?.uptimeMs??sample?.network?.uptimeMs??null;
  const reused=result.reused===true||sample?.reused===true;
  if(profileKey!==key){reset();profileKey=key;level=candidate;lastStamp=stamp;}
  else if(stamp!==null){
   if(lastStamp!==null&&stamp<lastStamp){
    reset();return save(signalBarsState({missing:'采样时间回退，等待新样本'}));
   }
   if(stamp!==lastStamp){
    lastStamp=stamp;
    if(reused||candidate===level)pending=null;
    else if(pending===candidate){level=candidate;pending=null;}
    else pending=candidate;
   }
  }else pending=null;
  return save({...signal,level,state:level===1?'weak':'available',
   ariaLabel:`厂商参考 ${level} / 4 格，按 ${grades.length} 条有效记录的较低中位数汇总。主服务小区信号强度未知`});
 };
}
async function getJson(signal){const r=await fetch('/cgi-bin/lecco-cellular',{method:'GET',credentials:'omit',cache:'no-store',redirect:'error',signal}),t=await r.text();if(t.length>32768)throw Error('SCHEMA');let p;try{p=JSON.parse(t);}catch{throw Error('SCHEMA');}if(!r.ok||p?.error)throw Error(p?.error?.code||'UNAVAILABLE');return p;}
export function cellularBackoff(n){return Math.min(MAX_BACKOFF,1000*2**Math.min(17,Math.max(0,Math.floor(n)||0)));}
export function createCellularController({onResult,now=()=>Date.now(),setTimer=setTimeout,clearTimer=clearTimeout,requester}={}){
 let stopped=true,hidden=false,timer=null,request=null,failures=0,lastStart=-Infinity,last=null,blocked=false,lastSample=null,nextAt=0;const lastGood={network:null,shell:null};
 const sourceManager=createCellularSourceManager();
 function schedule(d){if(timer!==null)clearTimer(timer);timer=null;if(!stopped&&!hidden&&!blocked){nextAt=now()+Math.max(0,d);timer=setTimer(()=>{timer=null;nextAt=0;void run();},Math.max(0,d));}}
 async function run(){
  if(stopped||hidden||blocked||request)return;
  const c=new AbortController(),r={controller:c,timedOut:false};request=r;lastStart=now();
  let rejectDeadline;const expired=new Promise((_,reject)=>rejectDeadline=reject);r.cancel=()=>rejectDeadline(Error('CANCELLED'));
  const deadline=setTimer(()=>{r.timedOut=true;rejectDeadline(Error('TIMEOUT'));c.abort();},REQUEST_MS);
  try{
   const read=requester?requester.read('cellular',c.signal,lastSample):getJson(c.signal).then(packet=>({packet,receivedAt:now()}));
   const value=await Promise.race([read.catch(error=>{
    if(error instanceof TypeError)throw Error('TRANSPORT');
    throw error;
   }),expired]);
   const data=validateCellularPacket(value.packet);if(!data)throw Error('SCHEMA');if(data.sample?.stale)throw Error('TIMEOUT');
   if(stopped||hidden||request!==r||c.signal.aborted)return;
   // The shared requester already subtracts cache age from receivedAt.
   // The standalone requester stamps it on receipt, so adjust only that path.
   const receivedAt=requester?value.receivedAt:value.receivedAt-(data.sample?.ageMs??0);
   lastSample=data.sample?.uptimeMs??receivedAt;
   const reused=value.reused===true||data.sample?.reused===true;
   const bridgeReady=sourceManager.observe(data,{at:receivedAt,now:now(),reused});
   const sources={},errors=[];let current=0;
   for(const name of ['network','shell']){
    const part=data.data[name];if(part.state==='available'){current++;lastGood[name]={value:part,at:receivedAt,sample:data.sample?.[name]??null};sources[name]={...lastGood[name],state:'current',code:null};}
    else{errors.push(part.code);if(!SOFT.has(part.code))lastGood[name]=null;sources[name]=lastGood[name]?{...lastGood[name],state:'stale',code:part.code}:{state:'error',value:null,at:0,code:part.code,sample:data.sample?.[name]??null};}
   }
   const bridgeConfigured=data.data.bridge!==undefined;
   const hardStockError=errors.some(code=>!SOFT.has(code));
   blocked=hardStockError&&!bridgeConfigured;failures=errors.length?failures+1:0;
   const poll=bridgeConfigured?BRIDGE_POLL:BASE_POLL;
   const retryMs=blocked?null:errors.length&&!hardStockError?Math.max(MIN_SPACING,cellularBackoff(failures-1)):Math.max(0,poll-(now()-lastStart));
   const result={data,at:receivedAt,sources,bridgeReady,partial:errors.length>0,retryMs,blocked,
    sourceTimingKnown:!!data.sample,reused};
   if(current||bridgeConfigured||Object.values(lastGood).some(Boolean))last=result;else last=null;
   onResult?.(result);if(retryMs!==null)schedule(retryMs);
  }catch(e){
   if(stopped||hidden||request!==r||(!r.timedOut&&c.signal.aborted))return;
   sourceManager.lost();
   const code=r.timedOut?'TIMEOUT':String(e?.message||'UNAVAILABLE');failures++;blocked=!SOFT.has(code);if(blocked){last=null;lastGood.network=null;lastGood.shell=null;}
   const retryMs=blocked?null:Math.max(MIN_SPACING,cellularBackoff(failures-1));onResult?.({error:Error(code),at:now(),last,stale:!!last,retryMs,blocked});if(retryMs!==null)schedule(retryMs);
  }finally{clearTimer(deadline);if(request===r)request=null;}
 }
 function cancel(){if(timer!==null)clearTimer(timer);timer=null;const old=request;request=null;old?.cancel();old?.controller.abort();}
 return{start(){if(!stopped)return;stopped=false;failures=0;blocked=false;void run();},pause(){hidden=true;cancel();},resume(){if(stopped)return;hidden=false;if(!request&&!blocked)schedule(Math.max(0,MIN_SPACING-(now()-lastStart),nextAt-now()));},stop(){stopped=true;cancel();},refresh(){if(stopped||hidden||request)return false;blocked=false;nextAt=0;const elapsed=now()-lastStart;if(elapsed<MIN_SPACING){schedule(MIN_SPACING-elapsed);return false;}void run();return true;},get state(){return{stopped,hidden,blocked,inFlight:request!==null};}};
}
