import{DELAY_CONDITIONS}from'./delay-store.js';
import{renderProxyGroups,createDelayQueue,preserveProxyGroupScroll,captureGroupNavigation,restoreGroupNavigation}from'./proxy-groups.js';
import {describeDelay} from './telemetry-view.js';
const SCHEMA='LECCO-PROXY-CONTROL-1';
const errors={PERMISSION:'此账号没有控制权限',AUTH:'登录失败或会话已过期',UNAVAILABLE:'授权服务暂不可用',SESSION_CONFLICT:'已有配置事务，请稍后授权',CLEANUP_FAILED:'授权会话清理未确认，请停止控制',READBACK_MISMATCH:'读回不一致，未确认生效',TIMEOUT:'超时，结果未知',BUSY_LOCK:'操作进行中，请稍后读取实际状态',RATE_LIMIT:'操作过快，请稍后重试',STATE:'控制状态异常',DISABLED:'Lecco 已停用',MEMBER_NOT_ALLOWED:'节点已不在当前策略组',SELECTOR_REQUIRED:'此组不支持手动选择',STATE_CHANGED:'测试期间当前状态发生变化，已停止测速',LEAF_REQUIRED:'此对象不是可测试的叶节点',DELAY_FAILED:'节点测试失败',SCHEMA:'响应格式无效',TRANSPORT:'设备与内核通信失败',UPSTREAM:'内核未完成测试',READBACK_UNAVAILABLE:'测试后状态读回失败',COORDINATOR_TIMEOUT:'共享测试等待超时',CANCELLED:'测试已取消'};
export function createProxyClient({fetcher=globalThis.fetch?.bind(globalThis),timeoutMs=9000}={}){
 let pending=false,capability=null,checked=false;
 async function send(request,externalSignal){
  if(pending)throw Error('BUSY_LOCK');pending=true;const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),timeoutMs);
  const cancel=()=>controller.abort();externalSignal?.addEventListener('abort',cancel,{once:true});if(externalSignal?.aborted)controller.abort();
  try{const response=await fetcher(request.action==='login'?'/cgi-bin/luci/lecco_api/auth':'/cgi-bin/luci/lecco_api/proxy',{method:'POST',credentials:'same-origin',cache:'no-store',redirect:'error',headers:{'Content-Type':'application/json; profile="lecco-control-1"'},body:JSON.stringify(request.action==='login'?{username:request.username,password:request.password}:request),signal:controller.signal});if(request.action!=='login'&&(response.status===401||response.status===403)){await response.body?.cancel();throw Object.assign(Error('PERMISSION'),{httpStatus:response.status,stage:'http'});}const text=await response.text();if(text.length>4096)throw Error('SCHEMA');let p;try{p=JSON.parse(text);}catch{throw Error('SCHEMA');}if(p.schema!==(request.action==='login'?'LECCO-CONTROL-AUTH-1':SCHEMA))throw Error('SCHEMA');if(!response.ok||p.error){const e=Error(p.error?.code||'UPSTREAM');e.uncertain=p.writeMayHaveApplied===true;e.httpStatus=response.status;e.stage='response';throw e;}
   if(request.action==='login'){if(p.authenticated!==true)throw Error('AUTH');capability=true;}
   else if(request.action==='inspect'){if(p.action!=='inspect'||!['rule','global','direct'].includes(p.mode)||(request.group&&(p.group!==request.group||typeof p.selected!=='string'||!p.selected.length||p.selected.length>128||/[\x00-\x1f\x7f]/.test(p.selected))))throw Error('SCHEMA');}
   else if(request.action==='delay'){if(p.action!=='delay'||(request.proxyId&&p.proxyId!==request.proxyId)||p.group!==request.group||p.name!==request.name||!Number.isInteger(p.delayMs)||p.delayMs<0||p.delayMs>1500||p.selectionUnchanged!==true||p.modeUnchanged!==true||p.conditions?.url!==DELAY_CONDITIONS.url||p.conditions?.timeoutMs!==DELAY_CONDITIONS.timeoutMs||p.conditions?.expectedStatus!==DELAY_CONDITIONS.expectedStatus)throw Error('SCHEMA');}
   else if(request.action==='status'){if(p.capabilities?.select!==true||p.capabilities?.mode!==true)throw Error('PERMISSION');capability=true;}
   else if(p.action!==request.action||request.action==='mode'&&(p.readback!==request.mode||p.mode!==request.mode)||request.action==='select'&&(p.group!==request.group||p.name!==request.name||p.readback!==request.name))throw Error('READBACK_MISMATCH');
   return p;
  }catch(e){if(e.name==='AbortError'){const unknown=Error('TIMEOUT');unknown.uncertain=['select','mode'].includes(request.action);throw unknown;}if(['AUTH','PERMISSION','CLEANUP_FAILED'].includes(e.message))capability=false;if(['select','mode'].includes(request.action)&&!['BUSY_LOCK','RATE_LIMIT','PERMISSION','AUTH','DISABLED','MEMBER_NOT_ALLOWED','SELECTOR_REQUIRED'].includes(e.message))e.uncertain=true;throw e;}finally{if(request.action==='login')request.password=null;clearTimeout(timer);externalSignal?.removeEventListener('abort',cancel);pending=false;}
 }
 return {status:async()=>{checked=true;try{return await send({action:'status'});}catch(e){capability=false;throw e;}},select:(group,name)=>send({action:'select',group,name}),mode:mode=>send({action:'mode',mode}),delay:(group,name,options={})=>send({action:'delay',group,name,...(options.proxyId?{proxyId:options.proxyId}:{})},options.signal),login:async(username,password)=>{try{await send({action:'login',username,password});checked=true;await send({action:'status'});return{authenticated:true};}catch(e){capability=false;throw e;}},inspect:group=>send({action:'inspect',...(group?{group}:{})}),get allowed(){return capability===true;},get checked(){return checked;},get busy(){return pending;}};
}
const states=new WeakMap();
const navigationStates=new WeakMap();
export function proxyNavigationState(container){
 const host=states.get(container)?.groupsHost;
 return host?captureGroupNavigation(host):navigationStates.get(container);
}
export function restoreProxyNavigationState(container,value){
 const host=states.get(container)?.groupsHost;
 if(host)restoreGroupNavigation(host,value);
 else navigationStates.set(container,value);
}
export function renderProxyManager(container,data,client,refresh,receivedAt,force=false,options={}){
 let state=states.get(container);if(!state){state={group:'',draft:null,busy:false,message:'',latest:data,verifiedAt:0,pendingMode:null,authProbing:false};states.set(container,state);}if(receivedAt>=state.verifiedAt)state.latest=data;else data=state.latest;
 state.options=options;
 // Keep task identity current even while an input/IME owns the unchanged DOM.
 // Otherwise enqueue captures the old view, then its onChange installs latest
 // and invalidates that same task before the first HTTP request can be sent.
 state.delayQueue?.setSnapshot(state.latest);
 if(state.busy||!force&&container.contains?.(container.ownerDocument.activeElement)&&['SELECT','INPUT'].includes(container.ownerDocument.activeElement.tagName))return;
 state.authorizedView=client.allowed;
 const doc=container.ownerDocument,make=(tag,text,cls)=>{const n=doc.createElement(tag);if(text!==undefined)n.textContent=text;if(cls)n.className=cls;return n;};
 const nodeMap=new Map((data.nodes??[]).map(n=>[n.name,n])),groups=data.groups;
 if(state.groupsHost)preserveProxyGroupScroll(state.groupsHost);
 // Keep the search/IME subtree attached even during forced auth/readback renders.
 for(const child of [...container.childNodes])if(child!==state.groupsHost)child.remove();
 if(!state.groupsHost){state.groupsHost=make('div',undefined,'proxy-groups-host');
  if(navigationStates.has(container)){restoreGroupNavigation(state.groupsHost,navigationStates.get(container));navigationStates.delete(container);}}
 state.groupsHost.setAttribute('aria-label','节点选择与策略组');
 if(state.groupsHost.parentNode!==container)container.append(state.groupsHost);
 const appendControls=(...nodes)=>{for(const node of nodes)container.append(node);};
 const stats=make('dl',undefined,'clash-stats');for(const[k,v]of [['内核',data.version],['模式',data.mode],['连接',String(data.connections)],['策略组',String(groups.length)]]){const box=make('div');box.append(make('dt',k),make('dd',v));stats.append(box);}appendControls(stats);
 const controls=make('div',undefined,'proxy-toolbar'),modeHeading=make('div',undefined,'proxy-mode-heading'),modeTitle=make('h3','工作模式'),modeRow=make('div',undefined,'proxy-mode-row'),modeLabel=make('label'),mode=make('select');mode.setAttribute('aria-label','工作模式');
 for(const [value,label]of [['rule','Rule'],['global','Global'],['direct','Direct']]){const o=make('option',label);o.value=value;mode.append(o);}mode.value=state.draft??data.mode;mode.disabled=!client.allowed;modeLabel.append(mode);mode.addEventListener('change',()=>{state.draft=mode.value;});
 const apply=make('button','应用模式');apply.type='button';apply.disabled=!client.allowed;
 const status=make('p',state.message,'proxy-operation');status.setAttribute('role','status');status.hidden=!status.textContent;
 const rerender=()=>renderProxyManager(container,state.latest,client,refresh,receivedAt,true,state.options);
 const observed=p=>{state.latest=structuredClone(state.latest);state.latest.mode=p.mode;if(p.group){const g=state.latest.groups.find(g=>g.name===p.group);if(g)g.selected=p.selected;}state.verifiedAt=Date.now();};
 const run=async(action,group)=>{
  if(state.busy)return;
  state.busy=true;
  container.querySelectorAll('button,select,input:not(.proxy-search)').forEach(n=>n.disabled=true);
  status.hidden=false;
  status.textContent='正在操作并读回…';
  try{
   const p=await action();
   if(p.action==='inspect'){
    observed(p);state.message='实际状态已重新读取：'+(p.selected??p.mode);
   }else{
    state.verifiedAt=Date.now();
    state.latest=structuredClone(state.latest);
    if(p.action==='select'){
     const g=state.latest.groups.find(g=>g.name===p.group);
     if(g)g.selected=p.readback;
    }else if(p.action==='mode')state.latest.mode=p.readback;
    state.message=p.noop?'当前状态已符合，无需变更':'已读回：'+p.readback;
   }
   state.draft=null;
  }catch(e){
   state.message=(errors[e.message]??'操作失败')+(e.uncertain?' · 不自动重发':'');
   if(e.uncertain&&client.inspect){
    try{
     const p=await client.inspect(group);
     observed(p);state.message+='；当前实际值：'+(p.selected??p.mode);
    }catch{state.message+='；实际状态尚未确认';}
   }
  }finally{state.busy=false;refresh();rerender();}
 };
 const guide=()=>{
  if(document.documentElement.dataset.view==='clash')container.dispatchEvent(new Event('lecco-management-access'));
 };
 if(!client.checked&&!state.authProbing){state.authProbing=true;void client.status().then(()=>{state.message='';rerender();}).catch(()=>{state.authProbing=false;});}
 apply.addEventListener('click',()=>{if(mode.value===data.mode)return;state.pendingMode=mode.value;state.draft=mode.value;rerender();});
 modeHeading.append(modeTitle);
 if(!client.allowed){
  const access=make('a','管理权限','proxy-access-link');
  access.href='#settings/access';
  modeHeading.append(access);
 }
 modeRow.append(modeLabel,apply);controls.append(modeHeading,modeRow);appendControls(controls,status);
 if(state.pendingMode){const confirm=make('div',undefined,'mode-confirm');confirm.setAttribute('role','group');confirm.setAttribute('aria-label','确认模式切换');confirm.append(make('p','切换到 '+state.pendingMode+'？当前连接可能改变。'));const yes=make('button','确认切换'),no=make('button','取消');yes.type=no.type='button';yes.addEventListener('click',()=>{const value=state.pendingMode;state.pendingMode=null;void run(()=>client.mode(value));});no.addEventListener('click',()=>{state.pendingMode=null;state.draft=null;rerender();});confirm.append(yes,no);appendControls(confirm);}
 if(client.allowed&&client.inspect){const readbackRow=make('div',undefined,'proxy-readback-row'),reconcile=make('button','读取当前实际状态');reconcile.type='button';reconcile.addEventListener('click',()=>void run(()=>client.inspect(state.group||undefined)));readbackRow.append(reconcile);appendControls(readbackRow);}


 if(!state.groupsHost)state.groupsHost=make('div',undefined,'proxy-groups-host');
 if(!state.delayQueue){
  state.delayQueue=createDelayQueue(client,{onChange:()=>{if(state.authorizedView&&!client.allowed){state.message='管理会话已失效或无控制权限，请重新授权';rerender();return;}renderProxyGroups(state.groupsHost,state.latest,client,(group,name)=>void run(()=>client.select(group,name),group),{layout:state.options?.groupLayout,delayQueue:state.delayQueue,onAuth:guide});}});
  doc.addEventListener?.('visibilitychange',()=>{if(doc.hidden)state.delayQueue.pause();else state.delayQueue.resume();});
 }
 if(state.groupsHost.parentNode!==container)container.append(state.groupsHost);
 renderProxyGroups(state.groupsHost,state.latest,client,(group,name)=>void run(()=>client.select(group,name),group),{layout:state.options?.groupLayout,delayQueue:state.delayQueue,onAuth:guide});
 const details=make('details',undefined,'metadata');details.append(make('summary','来源与时间'),make('p','Mihomo · '+new Date(receivedAt).toLocaleTimeString('zh-CN',{hour12:false})+'。延迟来自历史记录或主动单节点测试；不修改节点、模式或OpenClash配置。'));container.append(details);
}
