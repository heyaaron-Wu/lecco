// Browser-only validated public-domain HTTPS HEAD targets. No router URL proxy, credentials, automatic polling or response-body parsing.
export const REACHABILITY_CONTRACT='LECCO-BROWSER-REACHABILITY-1';
const DIRECTORY=[
 {id:'baidu',name:'百度',region:'国内服务',url:'https://www.baidu.com/favicon.ico',mode:'cors'},
 {id:'bilibili',name:'哔哩哔哩',region:'国内服务',url:'https://s1.hdslb.com/bfs/static/jinkela/long/images/favicon.ico',mode:'cors'},
 {id:'github',name:'GitHub',region:'国际服务',url:'https://github.githubassets.com/favicons/favicon.svg',mode:'cors'},
 {id:'jsdelivr',name:'jsDelivr',region:'国际服务',url:'https://cdn.jsdelivr.net/npm/jquery@3.7.1/dist/jquery.min.js',mode:'cors'}
].map(Object.freeze);
const BY_ID=new Map(DIRECTORY.map(t=>[t.id,t]));
const LEGACY_TENCENT_URL='https://mat1.gtimg.com/www/icon/favicon2.ico';
export const REACHABILITY_TARGETS=Object.freeze(['bilibili','baidu','github','jsdelivr'].map(id=>({...BY_ID.get(id),hidden:false})).map(Object.freeze));
const cloneTarget=t=>({...t});
// Public-domain HTTPS HEAD targets only. DNS destination cannot be resolved or
// pinned by browser JavaScript: do not claim protection against DNS rebinding.
export function validateProbeURL(input){
 if(typeof input!=='string'||!input.trim()||input.length>1024||/[\u0000-\u0020\u007f\\]/.test(input))return{ok:false,error:'请输入不含空格的公开HTTPS网址（最长1024字符）。'};
 let u;try{u=new URL(input);}catch{return{ok:false,error:'检测网址格式无效。'};}
 if(u.protocol!=='https:'||u.username||u.password||u.port||u.hash||u.search)return{ok:false,error:'仅支持443端口HTTPS，不允许凭据、查询参数或片段。'};
 const h=u.hostname.toLowerCase();
 if(h.length>253||!h.includes('.')||h.endsWith('.')||h.includes(':')||h.includes('[')||/^\d+(?:\.\d+)*$/.test(h)||!h.split('.').every(x=>/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(x))||/\.(?:local|localhost|lan|home|internal|intranet|localdomain|test|invalid|onion|arpa)$/.test(h)||h.endsWith('.home.arpa'))return{ok:false,error:'仅接受公开域名；不允许IP地址、单段主机名或本地/保留域名。'};
 return{ok:true,url:u.href,hostname:h};
}
export function validateReachabilityTargets(input=REACHABILITY_TARGETS){
 const source=Array.isArray(input)?input:input?.targets;
 if(!Array.isArray(source)||source.length!==4)return{ok:false,error:'互联网可达性必须配置恰好4个目标。'};
 const seen=new Set(),urls=new Set(),targets=[];
 for(let i=0;i<source.length;i++){
  const value=source[i];if(!value||typeof value!=='object')return{ok:false,error:`第${i+1}个目标配置无效。`};
  const legacy=value.id==='tencent',id=legacy?'baidu':value.id,fixed=BY_ID.get(id);
  if(!fixed||seen.has(id))return{ok:false,error:`第${i+1}个目标槽位无效或重复。`};
  let url=legacy&&value.url===LEGACY_TENCENT_URL?fixed.url:value.url;
  const checked=validateProbeURL(url);if(!checked.ok)return checked;
  const matched=DIRECTORY.find(t=>t.url===checked.url),preset=matched?.id??'custom';
  if(value.preset!==undefined&&value.preset!==preset)return{ok:false,error:'目标预设与实际检测URL不一致，请重新选择或保存。'};
  if(urls.has(checked.url))return{ok:false,error:'实际检测URL重复，无需重复请求同一资源。'};
  if(value.name!==undefined&&(typeof value.name!=='string'||!value.name.trim()||value.name.length>40||/[\u0000-\u001F\u007F]/.test(value.name)))return{ok:false,error:`第${i+1}个目标显示名无效。`};
  if(value.hidden!==undefined&&typeof value.hidden!=='boolean')return{ok:false,error:`第${i+1}个目标隐藏设置无效。`};
  seen.add(id);urls.add(checked.url);targets.push(Object.freeze({id,preset,name:value.name?.trim()||matched?.name||fixed.name,region:matched?.region??'自定义目标',url:checked.url,mode:'cors',hidden:value.hidden===true}));
 }
 return{ok:true,targets:Object.freeze(targets)};
}
const blank=targets=>targets.map(t=>({id:t.id,hidden:t.hidden,state:'unverified',code:null,at:null,elapsedMs:null,httpStatus:null,verifiedHTTP:false}));
export function reachabilitySummary(rows,running=false){
 const visible=rows.filter(r=>!r.hidden);
 if(running)return{label:'检测中',condition:'loading'};
 if(!visible.length)return{label:'未检测',condition:'unknown'};
 const good=visible.filter(r=>r.state==='success').length,attempted=visible.filter(r=>r.at!==null).length;
 if(!attempted)return{label:'未检测',condition:'unknown'};
 if(good===visible.length)return{label:'目标可达',condition:'connected'};
 if(good)return{label:'部分目标可达',condition:'degraded'};
 const allVerifiedHTTPFailure=visible.every(r=>r.at!==null&&r.state==='failure'&&r.verifiedHTTP===true&&r.code==='HTTP_ERROR');
 return allVerifiedHTTPFailure?{label:'全部检测失败',condition:'degraded'}:{label:'结果未知',condition:'unknown'};
}
// Browser fetch intentionally cannot distinguish DNS, TLS and CORS failures
// after a cross-origin rejection. Keep that limitation explicit instead of
// presenting a rejected fetch as proof that the target is down.
export function classifyProbeResponse(response){
 if(!response||typeof response!=='object')return{state:'unverified',code:'RESPONSE_UNVERIFIED',httpStatus:null,verifiedHTTP:false,errorClass:'NO_RESPONSE'};
 // Manual redirects mask status and Location. Record the observed redirect without following it.
 if(response.type==='opaqueredirect')return{state:'unverified',code:'REDIRECT_UNVERIFIED',httpStatus:null,verifiedHTTP:false,errorClass:'REDIRECT'};
 if(response.type==='opaque')return{state:'unverified',code:'OPAQUE_RESPONSE',httpStatus:null,verifiedHTTP:false,errorClass:'OPAQUE'};
 const status=Number.isInteger(response.status)?response.status:null;
 if(status!==null&&status>=200&&status<300)return{state:'success',code:'HTTP_VERIFIED',httpStatus:status,verifiedHTTP:true,errorClass:null};
 if(status===405||status===501)return{state:'unverified',code:'HEAD_UNSUPPORTED',httpStatus:status,verifiedHTTP:true,errorClass:'METHOD'};
 if([301,302,303,307,308].includes(status))return{state:'unverified',code:'REDIRECT_UNVERIFIED',httpStatus:status,verifiedHTTP:true,errorClass:'REDIRECT'};
 if(status!==null&&status>=300&&status<=599)return{state:'failure',code:'HTTP_ERROR',httpStatus:status,verifiedHTTP:true,errorClass:'HTTP'};
 return{state:'unverified',code:'RESPONSE_UNVERIFIED',httpStatus:status,verifiedHTTP:false,errorClass:'UNSUPPORTED_RESPONSE'};
}
export function classifyProbeError(error){
 const name=error?.name||'',message=String(error?.message||'');
 if(message==='TIMEOUT')return{state:'timeout',code:'TIMEOUT',httpStatus:null,verifiedHTTP:false,errorClass:'TIMEOUT'};
 if(message==='TARGETS_CHANGED'||message==='CANCELLED'||name==='AbortError')return{state:'cancelled',code:message==='TARGETS_CHANGED'?'TARGETS_CHANGED':message==='CANCELLED'?'CANCELLED':'ABORT_ERR',httpStatus:null,verifiedHTTP:false,errorClass:'ABORTED'};
 // TypeError is the usual Fetch rejection for CORS, DNS, TLS and transport
 // failures, and browsers do not expose which one caused it.
 return{state:'error',code:'NETWORK_OR_BROWSER_POLICY',httpStatus:null,verifiedHTTP:false,errorClass:'FETCH_REJECTED'};
}
export function createReachabilityController({fetcher=globalThis.fetch?.bind(globalThis),now=()=>Date.now(),clock=()=>performance.now(),setTimer=setTimeout,clearTimer=clearTimeout,locks=globalThis.navigator?.locks,onChange=()=>{},timeoutMs=4000,cooldownMs=60000,targets:initialTargets}={}){
 const initial=validateReachabilityTargets(initialTargets??REACHABILITY_TARGETS);
 let targets=initial.ok?initial.targets:REACHABILITY_TARGETS.map(cloneTarget),rows=blank(targets),running=false,hidden=false,closed=false,generation=0,nextAt=0,lastAttempt=null,lastError=initial.ok?null:initial.error,fullLoadAttempted=false;const flights=new Set();
 const state=()=>({contract:REACHABILITY_CONTRACT,source:'BROWSER',targets:targets.map(cloneTarget),rows:rows.map(r=>({...r})),running,hidden,closed,nextAt,lastAttempt,lastError,cooldownMs,timeoutMs});
 const emit=()=>onChange(state());
 function cancel(code='CANCELLED'){generation++;for(const f of flights){f.reject(Error(code));f.abort.abort();clearTimer(f.timer);}flights.clear();if(running){rows=rows.map(r=>r.state==='checking'?{...r,state:'unverified',code,at:null,elapsedMs:null,httpStatus:null,verifiedHTTP:false}:r);running=false;emit();}}
 async function probe(target,index,epoch){
  if(closed||hidden||epoch!==generation)return; rows[index]={...rows[index],state:'checking',code:null,at:null,elapsedMs:null,httpStatus:null,verifiedHTTP:false};emit();
  const abort=new AbortController(),began=clock();let reject;const deadline=new Promise((_,bad)=>reject=bad),flight={abort,reject,timer:null};flight.timer=setTimer(()=>{reject(Error('TIMEOUT'));abort.abort();},timeoutMs);flights.add(flight);let result;
  try{const response=await Promise.race([Promise.resolve().then(()=>fetcher(target.url,{method:'HEAD',mode:target.mode,credentials:'omit',cache:'no-store',redirect:'manual',referrerPolicy:'no-referrer',signal:abort.signal})),deadline]);try{response.body?.cancel()?.catch?.(()=>{});}catch{}result=classifyProbeResponse(response);}catch(e){result=classifyProbeError(e);}finally{clearTimer(flight.timer);flights.delete(flight);}if(closed||hidden||epoch!==generation)return;rows[index]={id:target.id,hidden:target.hidden,...result,elapsedMs:Math.max(0,Math.round(clock()-began)),at:now()};emit();
 }
 async function execute(){if(closed||hidden||running||now()<nextAt)return false;running=true;lastError=null;lastAttempt=now();nextAt=lastAttempt+cooldownMs;const epoch=++generation;rows=blank(targets);emit();let cursor=0;const worker=async()=>{while(cursor<targets.length&&!closed&&!hidden&&epoch===generation){const i=cursor++;if(targets[i].hidden)continue;await probe(targets[i],i,epoch);}};try{await Promise.all([worker(),worker()]);}finally{if(epoch===generation){running=false;emit();}}return true;}
 async function start(){if(closed||hidden||running||now()<nextAt)return false;if(locks?.request){let accepted=false;try{await locks.request('lecco.browser-reachability.v1',{mode:'exclusive',ifAvailable:true},async lock=>{if(lock)accepted=await execute();});}catch{lastError='BROWSER_COORDINATION_UNAVAILABLE';emit();}return accepted;}return execute();}
 async function startOnFullLoad(){if(closed||hidden||fullLoadAttempted)return false;fullLoadAttempted=true;return start();}
 function setTargets(input){const checked=validateReachabilityTargets(input);if(!checked.ok){lastError=checked.error;emit();return false;}if(running)cancel('TARGETS_CHANGED');targets=checked.targets;rows=blank(targets);emit();return true;}
 return{start,startOnFullLoad,onFullLoad:startOnFullLoad,cancel:()=>cancel(),setTargets,pause(){hidden=true;cancel('PAGE_HIDDEN');emit();},resume(){hidden=false;emit();},close(){closed=true;cancel();},get state(){return state();}};
}

