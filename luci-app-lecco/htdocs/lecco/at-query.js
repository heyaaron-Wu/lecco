import {sourceSnapshot} from './cellular-diagnostics.js';
// Platform-neutral isolated adapter core. No fetch, socket, shell or public endpoint.
// A deployed transport requires a separately verified device-bound server contract.
export const QUERY_DEFINITIONS=Object.freeze({
 manufacturer:Object.freeze({command:'AT+CGMI',label:'制造商',kind:'text'}),
 model:Object.freeze({command:'AT+CGMM',label:'模块型号',kind:'text'}),
 revision:Object.freeze({command:'AT+CGMR',label:'固件修订',kind:'text'}),
 signal:Object.freeze({command:'AT+CSQ',label:'标准信号原值',kind:'csq'})
});
export const SHIPPED_CAPABILITY=Object.freeze({schema:'LECCO-AT-CAPABILITY-1',verified:false,deviceBinding:null,firmwareBinding:null,approvedQueries:Object.freeze([]),reason:'DEVICE_AUTH_RESPONSE_AND_QUERY_CONTRACT_UNVERIFIED'});
const CODES=new Set(['PERMISSION','UNVERIFIED','SCHEMA','BUSY','TIMEOUT','CANCELLED','DISCONNECTED','TRANSPORT','HTTP_ERROR','AUTH','AT_ERROR','RESPONSE_LIMIT','DEVICE_CHANGED']);
const failure=code=>({schema:'LECCO-AT-QUERY-1',state:'error',error:{code:CODES.has(code)?code:'TRANSPORT'}});
export function parseAtResponse(query,httpStatus,body){
 const def=QUERY_DEFINITIONS[query];if(!def)throw Error('PERMISSION');
 if(httpStatus===401||httpStatus===403)throw Error('AUTH');
 if(httpStatus===429)throw Error('BUSY');if(httpStatus!==200)throw Error('HTTP_ERROR');
 if(typeof body!=='string'||body.length>4096)throw Error('RESPONSE_LIMIT');
 if(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/u.test(body))throw Error('SCHEMA');
 const lines=body.split(/\r?\n/).map(s=>s.trim()).filter(Boolean);
 if(lines[0]===def.command)lines.shift();
 if(lines.some(l=>/^(?:ERROR|\+CME ERROR:|\+CMS ERROR:|Error:)/i.test(l)))throw Error('AT_ERROR');
 if(lines.pop()!=='OK'||lines.length!==1)throw Error('SCHEMA');
 if(def.kind==='csq'){
  const m=/^\+CSQ: (\d{1,2}),\s*(\d{1,2})$/.exec(lines[0]);if(!m)throw Error('SCHEMA');const rssi=+m[1],ber=+m[2];
  if(!(rssi<=31||rssi===99)||!(ber<=7||ber===99))throw Error('SCHEMA');
  return {query,raw:{rssi,ber},unknown:rssi===99||ber===99,unit:'STANDARD_RAW_NO_5G_RATING'};
 }
 if(lines[0].length<1||lines[0].length>128||/[<>]/.test(lines[0])||/^\+/.test(lines[0]))throw Error('SCHEMA');
 return {query,value:lines[0],deviceReported:true};
}
export function createAtQueryAdapter({capability=SHIPPED_CAPABILITY,authorize=async()=>false,transport,currentBinding,now=()=>performance.now(),timeoutMs=3000,cooldownMs=5000}={}){
 if(!Number.isInteger(timeoutMs)||timeoutMs<1||timeoutMs>4000||!Number.isInteger(cooldownMs)||cooldownMs<5000)throw Error('SCHEMA');
 let active=false,nextAt=0;
 return {async query(request,{signal}={}){
  if(!request||Object.keys(request).length!==1||!Object.hasOwn(QUERY_DEFINITIONS,request.query))return failure('PERMISSION');
  if(capability.schema!=='LECCO-AT-CAPABILITY-1'||capability.verified!==true||!capability.deviceBinding||!capability.firmwareBinding||!Array.isArray(capability.approvedQueries)||!capability.approvedQueries.includes(request.query)||typeof transport!=='function'||typeof currentBinding!=='function')return failure('UNVERIFIED');
  if(active||now()<nextAt)return failure('BUSY');active=true;
  const controller=new AbortController();let timer,abort,settled=false;
  try{
   if(signal?.aborted)throw Error('CANCELLED');
   const work=(async()=>{
    if(await authorize()!==true)throw Error('PERMISSION');if(controller.signal.aborted)throw Error('CANCELLED');
    const before=await currentBinding();if(before?.device!==capability.deviceBinding||before?.firmware!==capability.firmwareBinding)throw Error('DEVICE_CHANGED');
    if(controller.signal.aborted)throw Error('CANCELLED');nextAt=now()+cooldownMs;
    const response=await transport({query:request.query,command:QUERY_DEFINITIONS[request.query].command,signal:controller.signal,timeoutMs});
    if(controller.signal.aborted)throw Error('CANCELLED');
    const after=await currentBinding();if(after?.device!==before.device||after?.firmware!==before.firmware)throw Error('DEVICE_CHANGED');
    return {schema:'LECCO-AT-QUERY-1',state:'success',result:parseAtResponse(request.query,response?.status,response?.body)};
   })().finally(()=>{settled=true;active=false;});
   const limit=new Promise((_,reject)=>{timer=setTimeout(()=>{controller.abort();reject(Error('TIMEOUT'));},timeoutMs);});
   const cancelled=new Promise((_,reject)=>{abort=()=>{controller.abort();reject(Error('CANCELLED'));};signal?.addEventListener('abort',abort,{once:true});if(signal?.aborted)abort();});
   return await Promise.race([work,limit,cancelled]);
  }catch(e){return failure(e?.message);}finally{clearTimeout(timer);signal?.removeEventListener('abort',abort);controller.abort();if(settled)active=false;}
 },get busy(){return active;}};
}
// Contract-only encoder for future server integration. No global fetch/default
// implementation exists; injected I/O is used by isolated tests only in12.24.
export function createOriginalAtTransport(io,contract){
 if(typeof io?.request!=='function'||contract?.verified!==true||contract.path!=='/api/at'||contract.port!==9527||!contract.deviceBinding||!contract.firmwareBinding)throw Error('UNVERIFIED');
 return async({query,command,signal,timeoutMs})=>{
  if(!Object.hasOwn(QUERY_DEFINITIONS,query)||command!==QUERY_DEFINITIONS[query].command)throw Error('PERMISSION');
  const r=await io.request({method:'POST',port:9527,path:'/api/at',headers:{'Content-Type':'application/json'},body:JSON.stringify({cmd:command}),signal,timeoutMs,maxResponseBytes:4096,redirect:'error'});
  if(signal?.aborted)throw Error('CANCELLED');if(r?.complete!==true)throw Error('DISCONNECTED');
  if(r?.redirected===true)throw Error('HTTP_ERROR');if(typeof r.body!=='string'||new TextEncoder().encode(r.body).length>4096)throw Error('RESPONSE_LIMIT');
  return {status:r.status,body:r.body};
 };
}
export function basebandReadOnlyReport(packet,context={}){
 const ns=sourceSnapshot(packet,context,'network'),ss=sourceSnapshot(packet,context,'shell'),network=ns.value,shell=ss.value;
 const part=(name)=>({CURRENT:'available',STALE:'stale',UNAVAILABLE:'error',PERMISSION:'error',UNKNOWN:'unknown'}[name==='network'?ns.state:ss.state]);
 return {schema:'LECCO-BASEBAND-READONLY-1',source:'Existing fixed cellular GET projections only',networkState:part('network',network),shellState:part('shell',shell),shellVersion:part('shell',shell)==='available'?shell.version??null:null,shellUptimeSeconds:part('shell',shell)==='available'?shell.uptimeSeconds??null:null,shellMemoryRaw:part('shell',shell)==='available'?shell.memoryRaw??null:null,technologyReported:part('network',network)==='available'?network.technologyRaw??null:null,recordCount:part('network',network)==='available'&&Array.isArray(network.records)?network.records.length:null,model:null,basebandFirmware:null,registration:'UNKNOWN',saNsa:'UNKNOWN',atChannel:'UNVERIFIED',controlOperations:false};
}
