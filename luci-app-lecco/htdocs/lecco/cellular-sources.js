import {radioTechnology} from './cellular-display.js';

export const BRIDGE_TTL_MS=15000;
export const CELLULAR_HTTP_TTL_MS=45000;
const PRIMARY='OFONO_SYSTEM_BUS';
const FALLBACK='VENDOR_NETWORK_HTTP';
const PRIMARY_KEYS=['technology','registration','servingNrArfcn'];
const UNAVAILABLE_CELL_STATES=new Set(['NOT_AVAILABLE','TIMEOUT','SCHEMA','UNAVAILABLE']);
const REGISTRATIONS=new Set(['registered','roaming','unregistered','searching','denied']);
const VALID_RAT=new Set(['NR','LTE','UMTS','GSM']);
const REGISTRATION_LABELS={registered:'已注册',roaming:'漫游',unregistered:'未注册',searching:'搜索中',denied:'注册被拒绝'};
export function cellularRegistrationLabel(value){return REGISTRATION_LABELS[value]??'注册状态未知';}
export function cellularAttachmentLabel(field){
 if(field.state==='CURRENT'&&field.value==='DISCONNECTED')return '已断开';
 if(field.state==='CURRENT')return cellularRegistrationLabel(field.value);
 return ({STALE:'注册状态已过期',UNAVAILABLE:'注册状态读取失败',PERMISSION:'注册状态权限不足'})[field.state]??'注册状态未知';
}

function validTime(at,now){return Number.isFinite(at)&&at>0&&at<=now;}
function age(at,now,ttl){return validTime(at,now)&&now-at<=ttl;}
function unavailable(reason,source=null){
 const state=reason==='STALE'?'STALE':reason==='AUTH'||reason==='PERMISSION'?'PERMISSION':
  reason==='NOT_CONFIGURED'||reason==='FIELD_UNKNOWN'?'UNKNOWN':'UNAVAILABLE';
 return {state,value:null,source,receivedAt:null,expiresAt:null,reason};
}
function candidate(value,source,receivedAt,ttl,reason=null){
 return {state:'CURRENT',value,source,receivedAt,expiresAt:receivedAt+ttl,reason};
}
function bridgeTime(packet,at){
 const b=packet?.data?.bridge;
 return b?.state==='available'&&Number.isInteger(b.ageMs)&&b.ageMs>=0&&b.ageMs<=BRIDGE_TTL_MS?at-b.ageMs:null;
}
function bridgeField(packet,key){
 const b=packet?.data?.bridge;
 if(b?.state!=='available')return null;
 if(key==='technology')return VALID_RAT.has(b.technology)?b.technology:null;
 if(key==='registration')return REGISTRATIONS.has(b.registration)?b.registration:null;
 const arfcn=b.servingCell?.nrArfcn;
 return b.cellState==='CURRENT'&&b.technology==='NR'&&(b.registration==='registered'||b.registration==='roaming')&&
  Number.isInteger(arfcn)&&arfcn>=0&&arfcn<=3279165?arfcn:null;
}
function fieldReason(packet,key){
 const state=packet.data.bridge?.cellState;
 return key==='servingNrArfcn'&&UNAVAILABLE_CELL_STATES.has(state)?state:'FIELD_UNKNOWN';
}
function httpCandidate(packet,context,name,readName=name){
 const scoped=context.sources?.[name];
 const data=scoped?scoped.value:packet?.data?.[name];
 const sample=packet?.sample;
 const startAt=scoped?.at??context.at;
 const timing=scoped?.sample&&readName===name?scoped.sample:sample?.[readName];
 const lag=timing&&sample?Math.max(0,sample.uptimeMs-timing.uptimeMs):0;
 const measuredAt=startAt-lag;
 const reason=scoped?.code??data?.code;
 const current=scoped?scoped.state==='current':data?.state==='available';
 const error=scoped?.state==='stale'||sample?.stale?'STALE':
  !current?reason??'UNAVAILABLE':!validTime(measuredAt,context.now)?'TIMING':
  !age(measuredAt,context.now,CELLULAR_HTTP_TTL_MS)?'STALE':null;
 return {data,measuredAt,error};
}
function httpField(candidateState,key,source,code=null){
 const value=candidateState.data?.[key]??null;
 const reason=candidateState.error??code??(value===null?'FIELD_UNKNOWN':null);
 return reason===null?candidate(value,source,candidateState.measuredAt,CELLULAR_HTTP_TTL_MS):unavailable(reason,source);
}

// Recovery is per field. A later read of the same modem snapshot cannot
// count twice. The bridge's response age includes the bounded router read
// and response assembly, giving a conservative lower bound for the new
// measurement. The previous response boundary is an upper bound.
export function createCellularSourceManager(){
 let target=null,lastEnd=null,lastAt=null;
 const primary={};
 function reset(){for(const key of PRIMARY_KEYS)primary[key]={ready:false,confirming:false,firstEnd:null};lastEnd=null;lastAt=null;}
 reset();
 return {
  lost(){for(const key of PRIMARY_KEYS)primary[key]={ready:false,confirming:true,firstEnd:null};},
  observe(packet,{at,now,reused=false}){
   if(target!==packet.managementUrl){target=packet.managementUrl;reset();}
   const end=packet.sample?.uptimeMs;
   if(lastAt!==null&&at<lastAt&&(reused||!Number.isFinite(end)||end<=lastEnd)){
    return Object.fromEntries(PRIMARY_KEYS.map(key=>[key,false]));
   }
   if(!reused&&Number.isFinite(end)&&lastEnd!==null&&end<lastEnd){
    // Cannot establish a new epoch from a single read. Confirm again.
    for(const key of PRIMARY_KEYS)primary[key]={ready:false,confirming:true,firstEnd:null};
    lastEnd=null;
   }
   if(!reused&&end!==lastEnd){
    const bridge=packet.data.bridge;
    const current=!packet.sample?.stale&&age(bridgeTime(packet,at),now,BRIDGE_TTL_MS);
    for(const key of PRIMARY_KEYS){
     const field=primary[key];
     if(!current||bridgeField(packet,key)===null){primary[key]={ready:false,confirming:!!bridge||field.ready||field.confirming,firstEnd:null};continue;}
     if(field.ready)continue;
     if(!field.confirming){field.ready=true;continue;}
     // No router timing means independence cannot be established.
     if(!Number.isSafeInteger(end))continue;
     if(field.firstEnd===null){field.firstEnd=end;continue;}
     if(end-bridge.ageMs>field.firstEnd){field.ready=true;field.firstEnd=null;}
    }
    if(Number.isFinite(end))lastEnd=end;
    lastAt=at;
   }
   return Object.fromEntries(PRIMARY_KEYS.map(key=>[key,primary[key].ready||
    (reused&&!primary[key].confirming&&bridgeField(packet,key)!==null)]));
  },
 };
}

export function resolveCellularSources(packet,{at,now=Date.now(),sources,bridgeReady,bridgeStale=false}={}){
 const b=packet?.data?.bridge,context={at,now,sources};
 const network=httpCandidate(packet,context,'network');
 const shell=httpCandidate(packet,context,'shell');
 const thermal=httpCandidate(packet,context,'shell','thermal');
 const rat=network.error===null&&radioTechnology(network.data?.technologyRaw)?network.data.technologyRaw:null;
 const measuredAt=bridgeTime(packet,at);
 const primaryReason=!b?'NOT_CONFIGURED':bridgeStale||packet?.sample?.stale?'STALE':
  b.state!=='available'?b.code??'UNAVAILABLE':
  !validTime(measuredAt,now)?'TIMING':!age(measuredAt,now,BRIDGE_TTL_MS)?'STALE':null;
 const fields={};
 for(const key of PRIMARY_KEYS){
  const value=bridgeField(packet,key);
  const reason=primaryReason??(value===null?fieldReason(packet,key):bridgeReady?.[key]===false?'RECOVERY_CONFIRMING':null);
  if(reason===null)fields[key]=candidate(value,PRIMARY,measuredAt,BRIDGE_TTL_MS);
  else if(key==='technology'&&rat!==null)fields[key]=candidate(rat,FALLBACK,network.measuredAt,CELLULAR_HTTP_TTL_MS,reason);
  else if(key==='technology'&&!b)fields[key]=unavailable(network.error??'FIELD_UNKNOWN',FALLBACK);
  else fields[key]=unavailable(reason,b?PRIMARY:null);
 }
 const registration=fields.registration;
 if(registration.state==='CURRENT'){
  fields.attachment={...registration,value:['unregistered','denied'].includes(registration.value)?'DISCONNECTED':registration.value};
 }else if(network.data?.registration==='DISCONNECTED'&&[null,'STALE'].includes(network.error)){
  fields.attachment=network.error?
   unavailable('STALE',FALLBACK):candidate('DISCONNECTED',FALLBACK,network.measuredAt,CELLULAR_HTTP_TTL_MS);
 }else{
  fields.attachment=b?registration:unavailable(network.error??'FIELD_UNKNOWN',FALLBACK);
 }
 fields.records=httpField(network,'records',FALLBACK);
 for(const [key,member] of [['serviceVersion','version'],['serviceUptime','uptimeSeconds'],['memoryRaw','memoryRaw']]){
  fields[key]=httpField(shell,member,'VENDOR_SHELL_HTTP');
 }
 fields.temperature=httpField(thermal,'thermalZonesMilliC','VENDOR_THERMAL_HTTP',thermal.data?.thermalCode);
 const nextExpiryAt=Math.min(...Object.values(fields).map(f=>f.expiresAt??Infinity));
 return {fields,nextExpiryAt:Number.isFinite(nextExpiryAt)?nextExpiryAt:null};
}

const selectionSourceLabel={OFONO_SYSTEM_BUS:'Bridge · oFono',VENDOR_NETWORK_HTTP:'原厂网络 HTTP',
 VENDOR_SHELL_HTTP:'原厂通信壳 HTTP',VENDOR_THERMAL_HTTP:'原厂温区 HTTP'};
const selectionReasonLabel={
 NOT_CONFIGURED:'Bridge 未启用',STALE:'数据过期',TIMEOUT:'读取超时',
 TRANSPORT:'连接失败',BUSY:'读取繁忙',AUTH:'权限不足',PERMISSION:'权限不足',
 CONFIG:'Bridge 配置不可用',SCHEMA:'响应格式无效',SOURCE_CHANGED:'数据来源变化',
 FIELD_UNKNOWN:'来源未提供有效值',RECOVERY_CONFIRMING:'等待第二个有效样本',
 TIMING:'采样时间不可验证',NOT_AVAILABLE:'未取得有效值',
};
export function cellularSourceDescription(field){
 const reason=field.reason?(selectionReasonLabel[field.reason]??'来源不可用'):'';
 if(field.state==='CURRENT')return [selectionSourceLabel[field.source],reason].filter(Boolean).join(' · ');
 const status=field.state==='UNKNOWN'?'未知':field.state==='PERMISSION'?'权限不足':
  field.state==='STALE'?'数据过期':'不可用';
 return reason&&reason!==status?status+' · '+reason:status;
}
