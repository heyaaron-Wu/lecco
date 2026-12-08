import {downloadReport} from './report-download.js';
import {managementLink} from './access-mode.js';

const checks=[['route','默认路由','device'],['usb','USB 链路','device'],['cellular','蜂窝状态','uplink'],['bridge','Cellular Bridge','uplink'],
 ['vendor','原厂 HTTP','uplink'],['proxy','OpenClash / Mihomo','proxy'],['dns','DNS 解析','internet'],['ping','网关 Ping','internet'],
 ['trace','路由追踪','internet'],['web','网站连通性','internet']];
const groups={device:'设备',uplink:'上行网络',internet:'互联网',proxy:'代理'};
const labels={OK:'正常',FAULT:'已确认故障',READ_ERROR:'读取失败',STALE:'数据过期',UNKNOWN:'无法确认',
 PROBE_FAILED:'探测未成功',TIMEOUT:'探测超时',UNAVAILABLE:'不可用',PERMISSION:'需要管理授权',
 BUSY:'正在执行或刚执行过',RUNNING:'检查中',PENDING:'尚未检查'};
const uncertain=new Set(['READ_ERROR','STALE','UNKNOWN','PROBE_FAILED','TIMEOUT','UNAVAILABLE','PERMISSION','BUSY']);

export function attachNetworkDiagnostics(host,{readOnly,request,web}){
 const doc=host.ownerDocument,el=(tag,text)=>Object.assign(doc.createElement(tag),text==null?{}:{textContent:text});
 if(readOnly){host.append(managementLink(doc,'diagnostics','通过 HTTPS 打开诊断中心'));return ()=>{};}
 const actions=el('div');actions.className='precision-actions diagnostics-actions';
 const btn=(text,onClick)=>{const b=el('button',text);b.type='button';b.onclick=onClick;return b;};
 const lead=el('div');lead.className='diagnostics-lead';
 const summary=el('div');summary.className='diagnostics-summary';summary.setAttribute('role','status');summary.setAttribute('aria-live','polite');
 const summaryState=el('strong','尚未开始');const summaryMeta=el('span','10 项检查');summary.append(summaryState,summaryMeta);lead.append(summary,actions);
 const status=el('p');status.className='diagnostics-feedback';status.setAttribute('role','status');
 const list=el('div');list.className='diagnostics-groups';
 const columns=[el('div'),el('div')];
 for(const column of columns){column.className='diagnostics-column';list.append(column);}
 let running=null,visible=false;
 const rows=new Map(),refs=new Map(),groupRefs=new Map();
 for(const key of ['device','uplink','internet','proxy']){
  const section=el('section');section.className='diagnostics-group';section.dataset.group=key;
  const h=el('div');h.className='diagnostics-group-heading';
  const name=el('h3',groups[key]);const count=el('span','0 / 0');count.className='diagnostics-group-count';h.append(name,count);
  const items=el('div');items.className='diagnostics-items';section.append(h,items);
  columns[key==='device'||key==='uplink'?0:1].append(section);groupRefs.set(key,{count,items});
 }
 const all=btn('开始诊断',()=>run(checks.map(([id])=>id)));all.className='diagnostics-primary';
 const retry=btn('复查需关注项',()=>run([...rows].filter(([,r])=>!['OK','RUNNING'].includes(r.state)).map(([id])=>id)));retry.className='diagnostics-secondary';
 const save=btn('导出报告',()=>{const entries=[...rows.values()].filter(r=>r.state!=='RUNNING');downloadReport(doc,'lecco-diagnostics.json',JSON.stringify({format:'LECCO-DIAGNOSTICS-1',exportedAt:new Date().toISOString(),checks:entries},null,2));});save.className='diagnostics-secondary';
 for(const [id,label,group] of checks){
  const item=el('article');item.className='diagnostics-item';item.dataset.check=id;
  const main=el('div');main.className='diagnostics-item-main';const name=el('strong',label);name.className='diagnostics-item-name';const state=el('span','尚未检查');state.className='diagnostics-state';state.dataset.state='PENDING';main.append(name,state);
  const check=btn('检查',()=>run([id]));check.className='diagnostics-item-action';check.setAttribute('aria-label','检查'+label);
  const detail=el('details');detail.className='diagnostics-detail';const detailSummary=el('summary','查看技术详情');const body=el('pre');body.className='diagnostics-detail-body';detail.append(detailSummary,body);detail.hidden=true;
  item.append(main,check,detail);groupRefs.get(group).items.append(item);refs.set(id,{item,state,body,detail,check,group});
 }
 function update(){
  const values=[...rows.values()],done=values.filter(r=>r.state!=='RUNNING').length,ok=values.filter(r=>r.state==='OK').length,fault=values.filter(r=>r.state==='FAULT').length,attention=values.filter(r=>uncertain.has(r.state)).length;
  if(running){summaryState.textContent=`正在检查 · ${done}/${checks.length} 已完成`;summary.dataset.state='RUNNING';}
  else if(!values.length){summaryState.textContent='尚未开始';summary.dataset.state='PENDING';}
  else if(done<checks.length){summaryState.textContent=`部分完成 · ${done}/${checks.length}`;summary.dataset.state='PARTIAL';}
  else{summaryState.textContent=fault?`${fault} 项已确认故障`:attention?`${attention} 项需要关注`:'全部检查正常';summary.dataset.state=fault?'FAULT':attention?'ATTENTION':'OK';}
  summaryMeta.textContent=values.length?
   `${ok} 正常 · ${attention} 待复核${fault?' · '+fault+' 项已确认故障':''}${done<checks.length?' · '+(checks.length-done)+' 项待完成':''}`:
   '设备、上行网络、互联网和代理共 10 项';
  all.disabled=!!running;retry.disabled=!!running||!values.some(r=>!['OK','RUNNING'].includes(r.state));save.disabled=!!running||!rows.size;
  for(const [id,nodes] of refs){
   const r=rows.get(id),state=r?.state??'PENDING';
   nodes.state.textContent=labels[state]??labels.UNKNOWN;
   nodes.state.dataset.state=state;nodes.item.dataset.state=state;
   nodes.check.disabled=!!running;
   nodes.check.textContent=state==='RUNNING'?'检查中':'检查';
   const text=[r?.detail,r?.observedAt?new Date(r.observedAt*1000).toLocaleString():'',r?.output].filter(Boolean).join('\n');
   nodes.detail.hidden=!text;
   if(nodes.body.textContent!==text)nodes.body.textContent=text;
  }
  for(const [group,nodes] of groupRefs){const members=checks.filter(x=>x[2]===group),checked=members.filter(x=>rows.has(x[0])).length;nodes.count.textContent=`${checked} / ${members.length}`;}
 }
 async function webCheck(signal){if(!web.state.running)await web.start();const state=web.state,targets=new Map(state.targets.map(target=>[target.id,target.name])),visibleRows=state.rows.filter(row=>!row.hidden&&row.at!=null),current=visibleRows.filter(row=>Date.now()-row.at<=120000);if(signal.aborted)return null;return {id:'web',state:state.running?'UNKNOWN':current.some(row=>row.verifiedHTTP&&row.httpStatus>=200&&row.httpStatus<400)?'OK':current.length?'UNKNOWN':visibleRows.length?'STALE':'UNKNOWN',detail:state.running?'浏览器已有检测正在执行':'浏览器路径 · 仅采用可读取的 HTTP 响应',observedAt:current.length?Math.floor(Math.max(...current.map(row=>row.at))/1000):null,output:visibleRows.map(row=>targets.get(row.id)+': '+(row.verifiedHTTP?('HTTP '+row.httpStatus):'无法确认')+(Date.now()-row.at>120000?'（数据过期）':'')).join('\n')};}
 async function run(ids){
  if(running||!visible||!ids.length)return;const ac=new AbortController();running=ac;status.textContent='正在按顺序检查，未完成项不会被标记为故障';update();
  try{for(const id of ids){if(ac.signal.aborted)break;rows.set(id,{id,state:'RUNNING'});update();try{const response=id==='web'?await webCheck(ac.signal):await request('diagnose',{id},ac.signal,11000);if(ac.signal.aborted)break;if(!response||response.id!==id||!Object.hasOwn(labels,response.state))throw Error('SCHEMA');rows.set(id,response);}catch(error){if(ac.signal.aborted)break;const state=['BUSY','PERMISSION','UNAVAILABLE'].includes(error.message)?error.message:error.name==='AbortError'?'TIMEOUT':'READ_ERROR';rows.set(id,{id,state,detail:state==='READ_ERROR'?'请求或响应无效，无法据此判断设备状态':null});}update();}if(!ac.signal.aborted){status.textContent='检查序列已结束。摘要仅反映已取得的证据。';if([...rows.values()].some(r=>r.state==='PERMISSION'))status.append(' ',managementLink(doc,'settings/access','前往管理授权'));}}
  finally{if(running===ac)running=null;for(const [id,r] of rows)if(r.state==='RUNNING')rows.delete(id);update();}
 }
 actions.append(all,retry,save);host.append(lead,status,list);update();return active=>{visible=active;if(!active){running?.abort();status.textContent='';}};
}
