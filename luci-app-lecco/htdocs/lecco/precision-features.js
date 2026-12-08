import {bytesString,formatUsage,planProjection,unitBytes,unitText,usageSince} from './precision-usage.js';
import {attachNetworkDiagnostics} from './network-diagnostics.js';
import {attachLanDevices} from './lan-devices.js';
import {attachOpenClashUnlock} from './openclash-unlock.js';
import {attachMaintenanceBackup} from './maintenance-backup.js';
import {element as make,card,button} from './components.js';

const API='/cgi-bin/luci/lecco_api/precision';
const SCHEMA='LECCO-PRECISION-1';
const labels={PERMISSION:'需要当前 LuCI 管理授权',BUSY:'正在处理另一项操作，请稍后尝试',STORAGE:'设置或历史存储不可用',
 CONFLICT:'状态已更新，请重新检查后确认',NOT_READY:'尚未取得有效统计',SCHEMA:'请求或响应格式无效',
 DISABLED:'Lecco 已停用',UNAVAILABLE:'暂时不可用',INVALID_TARGET:'请输入可公开访问的 IPv4 地址',NO_ROUTE:'无法确认默认网关'};
const id=name=>document.getElementById(name);
const link=(name,hash)=>Object.assign(make('a',name,'precision-link'),{href:'#'+hash});
const appendField=(box,title,input)=>{const label=make('label',title);label.append(input);box.append(label);return input;};
function status(text){
 const node=make('p',text,'precision-note');
 node.setAttribute('role','status');
 return node;
}
function number(value,unit){
 return typeof value==='number'&&Number.isFinite(value)?value.toLocaleString('zh-CN',{maximumFractionDigits:1})+' '+unit:'—';
}
function observedDate(value){
 const epoch=typeof value==='number'&&value>0?(value<10000000000?value*1000:value):0;
 return epoch&&epoch<4102444800000?new Date(epoch):null;
}
function time(value){
 return observedDate(value)?.toLocaleString('zh-CN',{hour12:false})??'—';
}
function table(columns,rows){
 const el=make('table',null,'precision-table'),head=make('thead'),title=make('tr'),body=make('tbody');
 for(const col of columns){const th=make('th',col);th.scope='col';title.append(th);}
 head.append(title);el.append(head,body);
 for(const raw of rows){
  const tr=make('tr');
  for(const item of raw){
   const cell=make('td');
   if(item instanceof Node)cell.append(item);
   else cell.textContent=item??'—';
   tr.append(cell);
  }
  body.append(tr);
 }
 return el;
}
const eventCategories=[
 ['','全部',[]],['proxy','代理',['代理读取','代理选择']],
 ['cellular','蜂窝网络',['蜂窝读取','蜂窝制式','蜂窝小区']],
 ['connection','网络连接',['网络质量','网络连接','上行连接','USB 链路']],
 ['system','系统与服务',['系统时钟','系统服务']],
 ['usage','流量与存储',['流量采集','流量存储','账本缺口']]
];
const eventDay=new Intl.DateTimeFormat('zh-CN',{year:'numeric',month:'long',day:'numeric'});
const eventClock=new Intl.DateTimeFormat('zh-CN',{hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'});
const eventSeverityLabel={INFO:'信息',WARNING:'提醒',FAULT:'故障'};
function eventTable(rows){
 let previousDay=null;
 const days=[];
 const cells=rows.map(row=>{
  const when=observedDate(row.observedAt);
  const day=when?eventDay.format(when):'时间未知';
  days.push(day===previousDay?null:day);previousDay=day;
  const timestamp=make('time',null,'event-time');
  if(when)timestamp.dateTime=when.toISOString();
  const clock=make('span',when?eventClock.format(when):'—','event-time-short');
  clock.setAttribute('aria-hidden','true');
  timestamp.append(make('span',time(row.observedAt),'event-time-full'),clock);
  const detail=[row.detail,row.source].filter(Boolean).join(' · ');
  const label=[eventSeverityLabel[row.severity],row.state].filter(Boolean).join(' · ')||'状态未知';
  const observation=make(detail?'details':'div',null,'event-detail');
  observation.dataset.severity=row.severity??'';
  observation.append(make(detail?'summary':'span',label,'event-observation'));
  if(detail)observation.append(make('p',detail));
  if(row.selection){
   const selection=row.selection;
   const attribution=selection.attribution==='CONFIRMED_LECCO_MANUAL'?'已确认的 Lecco 管理操作':'操作来源未确认';
   const groupType=selection.evidence==='AUTOMATIC_GROUP_STATE'?'自动策略组读回变化':selection.groupType;
   observation.append(make('p',[groupType,attribution].filter(Boolean).join(' · ')));
   if(Array.isArray(selection.chain)&&selection.chain.length>0){
    const chain=selection.chain.join(' → ');
    const description=selection.chainState==='LEAF'?'策略选择链':
     selection.chainState==='CONNECTION_DEPENDENT'?'策略选择链（出口随连接而定）':'已确认的部分策略链';
    observation.append(make('p',description+'：'+chain));
   }
  }
  return [timestamp,row.kind,observation];
 });
 const result=table(['时间','事件','观测'],cells);
 result.setAttribute('role','table');
 for(const [name,role] of [['thead,tbody','rowgroup'],['tr','row'],['th','columnheader'],['td','cell']])
  for(const item of result.querySelectorAll(name))item.setAttribute('role',role);
 [...result.tBodies[0].rows].forEach((row,index)=>{
  if(!days[index])return;
  row.classList.add('event-time-group');
  row.dataset.eventDay=days[index];
 });
 return result;
}
function figures(entries){
 const dl=make('dl',null,'precision-figures');
 for(const [label,value] of entries){const cell=make('div');cell.append(make('dt',label),make('dd',value));dl.append(cell);}
 return dl;
}
function panel(title){
 return card({title,className:'precision-panel'});
}
function svg(tag,attributes={}){
 const e=document.createElementNS('http://www.w3.org/2000/svg',tag);
 for(const [key,value] of Object.entries(attributes))e.setAttribute(key,value);
 return e;
}
function timeline(rows,title,unit,{floor=-Infinity,ceiling=Infinity}={}){
 if(!rows.length)return status('该范围暂无有效样本');
 const box=svg('svg',{viewBox:'0 0 600 154',role:'img','aria-label':title+'，单位 '+unit,class:'precision-trend'});
 const dated=rows.filter(([t])=>Number.isFinite(t));
 const visible=dated.filter(([,v])=>Number.isFinite(v)&&v>=floor&&v<=ceiling);
 if(!visible.length)return status('该范围暂无有效样本');
 const times=dated.map(([at])=>at),t0=Math.min(...times),t1=Math.max(...times);
 let min=Math.min(...visible.map(row=>row[1])),max=Math.max(...visible.map(row=>row[1]));
 if(max===min){min=Math.max(floor,min-1);max=Math.min(ceiling,max+1);}
 for(let i=0;i<4;i++){
  const y=16+i*38;
  box.append(svg('line',{x1:54,x2:586,y1:y,y2:y,class:'precision-gridline'}));
  const label=svg('text',{x:46,y:y+4,'text-anchor':'end'});label.textContent=(max-(max-min)*i/3).toFixed(1);
  box.append(label);
 }
 for(const [at,value] of visible){
  const x=t0===t1?320:56+(at-t0)/(t1-t0)*528;
  const dot=svg('circle',{cx:x,cy:16+(max-value)/(max-min)*114,r:3});
  const details=svg('title');details.textContent=time(at)+' · '+number(value,unit);dot.append(details);box.append(dot);
 }
 return box;
}

export function attachPrecision({readOnly=false,reachability,store}={}){
 const hosts={quality:id('precision-quality'),events:id('precision-events'),devices:id('precision-devices'),
  'radio-history':id('precision-radio-history'),'usage-plan':id('precision-usage-plan')};
 const usageControls=id('precision-usage-controls'),homePlan=id('precision-home-plan');
 const actions={quality:'quality',events:'events',devices:'devices','radio-history':'radio','usage-plan':'traffic-settings'};
 let view='',generation=0,pending=null,timer=null,usage=null,traffic=null;
 let eventFilter='',eventSeverity='',eventPage=1,deviceSearch='',radioHours=24,qualityMetric='latencyMs';
 const EVENT_PAGE_SIZE=15;
 let qualitySnapshot=null,radioSnapshot=null,eventSnapshot=null,deviceSnapshot=null;
 const dialog=make('dialog',null,'precision-dialog ui-dialog ui-sheet');
 dialog.setAttribute('aria-label','重置统计');document.body.append(dialog);
 let backFocus=null,resetRead=null;
 dialog.addEventListener('close',()=>{
  if(dialog.open)return;
  resetRead?.abort();
  if(backFocus?.isConnected&&backFocus.getClientRects().length)backFocus.focus({preventScroll:true});
 });

 async function send(action,args={},signal,timeoutMs=4500,maxBytes=262144){
  const controller=new AbortController(),stop=()=>controller.abort();
  signal?.addEventListener('abort',stop,{once:true});
  if(signal?.aborted)stop();
  const timer=setTimeout(stop,timeoutMs);
  try{
   if(readOnly&&action!=='radio')throw Error('PERMISSION');
   const request={cache:'no-store',redirect:'error',signal:controller.signal};
   const res=readOnly?
    await fetch('/cgi-bin/lecco-data?features=radio-v1',{...request,method:'GET',credentials:'omit'}):
    await fetch(API,{...request,method:'POST',headers:{'Content-Type':'application/json; profile="lecco-control-1"'},
     credentials:'same-origin',body:JSON.stringify({action,args})});
   if(res.status===401||res.status===403){await res.body?.cancel();throw Error('PERMISSION');}
   if(Number(res.headers.get('content-length'))>maxBytes)throw Error('SCHEMA');
   const raw=await res.text();if(raw.length>maxBytes)throw Error('SCHEMA');
   let value;try{value=JSON.parse(raw);}catch{throw Error('SCHEMA');}
   if(value?.schema!==SCHEMA)throw Error('SCHEMA');
   if(!res.ok||value.error)throw Error(value.error?.code??'UNAVAILABLE');
   if(value.action!==action||!value.data||typeof value.data!=='object')throw Error('SCHEMA');
   return value.data;
  }finally{clearTimeout(timer);signal?.removeEventListener('abort',stop);}
 }
 attachOpenClashUnlock(id('openclash-unlock'),{readOnly,request:signal=>send('streaming-unlock',{},signal,4500,16384)});
 function errorBox(host,error){
  const text=labels[error.message]??(error.name==='AbortError'?'读取超时':'暂时不可用');
  const message=status(text);
  host.replaceChildren(message);
  if(error.message==='PERMISSION')host.append(link('前往管理授权','settings/access'));
 }
 function updateHome(){
  const plan=usage?.planSummary;
  if(!homePlan)return;
  homePlan.replaceChildren();
  homePlan.hidden=true;
  if(!plan||!bytesString(plan.remaining)||!bytesString(plan.over)||!['GB','GiB'].includes(plan.unit))return;
  homePlan.append(make('strong',plan.over==='0'?'套餐剩余 '+formatUsage(plan.remaining,plan.unit):'已超额 '+formatUsage(plan.over,plan.unit)),
   make('small',' 本地估算'));
  homePlan.hidden=false;
 }
 function updateUsageControls(){
  if(!usageControls)return;
  const previous=usageControls.querySelector('[data-custom-summary]');previous?.remove();
  usageControls.querySelector('[data-usage-plan-summary]')?.remove();
  const plan=traffic?.settings?.plan;
  if(plan?.enabled===true){
   const usagePlan=planProjection(usage,plan);
   const caption=usagePlan?usagePlan.over>0n?'超额 '+formatUsage(usagePlan.over,plan.unit):formatUsage(usagePlan.remaining,plan.unit):'等待读取';
   const details=figures([['套餐剩余 · 本地估算',caption]]);
   details.setAttribute('data-usage-plan-summary','');usageControls.prepend(details);
  }
  const reset=traffic?.settings?.reset;
  if(!reset)return;
  const delta=usageSince(usage,reset),entry=figures([['自定义累计',delta?formatUsage(delta[0]+delta[1],'GiB'):'—'],['统计起点',time(reset.wall)]]);
  entry.setAttribute('data-custom-summary','');
  if(!delta)entry.append(make('div','待取得可信累计用量','precision-note'));
  usageControls.append(entry);
 }
 function updatePlanSummary(){
  const summary=id('precision-plan-summary');if(!summary)return;
  const plan=traffic?.settings?.plan;
  summary.hidden=plan?.enabled!==true;if(summary.hidden){summary.replaceChildren();return;}
  const value=planProjection(usage,plan);
  if(!value){summary.replaceChildren(status('套餐已启用 · 等待本周期有效用量'));return;}
  const hero=make('div',null,'precision-plan-lead');
  const remaining=value.over>0n?'已超额 '+formatUsage(value.over,plan.unit):formatUsage(value.remaining,plan.unit);
  hero.append(make('span','剩余流量'),make('strong',remaining),make('small','本地估算'));
  const progress=make('progress');progress.max=100;progress.value=Math.min(100,value.percent);progress.setAttribute('aria-label','用量占套餐额度比例');
  const stats=figures([['本期已用',formatUsage(value.used,plan.unit)],['总额度',formatUsage(value.quota,plan.unit)],
   ['下次结算',new Date(value.next*86400000).toISOString().slice(0,10)]]);
  const caption=status(value.incomplete?'本周期部分数据可能缺失。剩余量按已记录用量估算。':'剩余量按本地累计估算。');
  const forecast=value.prediction?status('预计结算时 '+formatUsage(value.prediction.endUsage,plan.unit)+' · 预计还可使用 '+value.prediction.days.toLocaleString('zh-CN',{maximumFractionDigits:1})+' 天。依据 '+value.forecastBasis.recordedDays+' 个有记录日期的本地用量线性估算，实际用量会波动。'):
   status('缺少足够的连续样本，暂无法预测。');
  summary.replaceChildren(hero,progress,stats,caption,forecast);
  if(value.percent>=plan.threshold)summary.append(status('达到 '+plan.threshold+'% 用量提醒阈值'));
 }
 async function reset(){
  if(dialog.open)return;
  resetRead?.abort();
  const read=new AbortController();resetRead=read;
  backFocus=document.activeElement;
  const title=make('h2','重置统计'),feedback=status('正在读取可核验的统计起点…'),actions=make('div',null,'precision-actions');
  actions.append(button('取消',()=>dialog.close()));dialog.replaceChildren(title,feedback,actions);dialog.showModal();
  try{
   const current=await send('traffic-settings',{},read.signal);
   if(!dialog.open||read.signal.aborted||resetRead!==read)return;
   const point=current.anchor;
   if(!point)throw Error('NOT_READY');
   feedback.textContent='将最近有效落盘样本（'+time(point.wall)+'）设为新的累计起点。账本、日月汇总和套餐不受影响。';
   const confirm=button('确认重置',async()=>{
    confirm.disabled=true;
    try{
     const result=await send('reset-usage',{revision:current.settings.revision,sequence:point.seq,confirm:true});
     traffic={...current,settings:result.settings};updateUsageControls();
     feedback.textContent='已设置新的累计起点';confirm.remove();actions.firstElementChild.textContent='关闭';
    }catch(e){feedback.textContent=labels[e.message]??'结果待确认。请关闭再重新读回起点。';}
   });
   confirm.className='primary';actions.append(confirm);
  }catch(e){
   if(!dialog.open||read.signal.aborted||resetRead!==read)return;
   feedback.textContent=labels[e.message]??'读取失败';
   if(e.message==='PERMISSION')actions.append(link('管理授权','settings/access')); 
  }finally{if(resetRead===read)resetRead=null;}
 }
 function renderPlan(host,state){
  traffic=state;
  const summary=panel('当前套餐');summary.id='precision-plan-summary';
  const form=make('form',null,'card precision-panel precision-form');
  form.append(make('h2','流量套餐'));
  const plan=state.settings.plan;
  const enabled=make('input');enabled.type='checkbox';enabled.setAttribute('role','switch');enabled.checked=plan?.enabled===true;appendField(form,'启用套餐估算',enabled);
  const fields=make('div',null,'precision-fields');form.append(fields);
  const numeric=(title,value,min,max,step)=>{
   const el=make('input');el.type='number';el.min=min;el.max=max;el.step=step;el.value=value;
   return appendField(fields,title,el);
  };
  const quota=numeric('套餐额度',plan?unitText(plan.quota,plan.unit,3):'','.001','999999999','.001');
  const unit=appendField(fields,'计量单位',make('select'));
  for(const v of ['GB','GiB'])unit.append(Object.assign(make('option',v),{value:v}));
  unit.value=plan?.unit??'GiB';
  const day=numeric('每月结算日',plan?.day??1,'1','31','1');
  const threshold=numeric('提醒阈值（%）',plan?.threshold??80,'1','100','1');
  const adjust=numeric('校准当前周期已用量','','0','999999999','.001');
  adjust.placeholder='留空保留当前校准';
  const show=make('input');show.type='checkbox';show.checked=plan?.showHome??false;appendField(fields,'首页显示剩余量',show);
  const cap=status('当月没有指定结算日时，采用当月最后一天。校准仅作用于当前周期。');
  const feedback=status(''),save=make('button','保存设置','primary');save.type='submit';
  const visibility=()=>{
   fields.hidden=!enabled.checked;cap.hidden=!enabled.checked;quota.required=enabled.checked;
   for(const control of fields.querySelectorAll('input,select'))control.disabled=!enabled.checked;
  };
  enabled.addEventListener('change',visibility);visibility();
  form.append(cap,save,feedback);
  form.addEventListener('input',()=>{form.dataset.dirty='true';});
  form.addEventListener('submit',async event=>{
   event.preventDefault();
   const amount=quota.value===unitText(plan?.quota??'0',plan?.unit??unit.value,3)&&unit.value===plan?.unit?plan.quota:unitBytes(quota.value,unit.value);
   const calibration=adjust.value.trim()?unitBytes(adjust.value,unit.value):null;
   if(enabled.checked&&(!amount||amount==='0'||adjust.value.trim()&&calibration===null)){feedback.textContent='请检查套餐额度与校准用量。';return;}
   save.disabled=true;feedback.textContent='正在保存并读回…';
   const revision=state.settings.revision;
   try{
    const answer=enabled.checked?await send('save-plan',{revision,quota:amount,unit:unit.value,day:Number(day.value),threshold:Number(threshold.value),showHome:show.checked,calibrate:calibration}):
     await send('clear-plan',{revision});
    if(view==='usage-plan'){
     renderPlan(host,{settings:answer.settings});
     const message=status('套餐设置已保存');host.append(message);
    }
   }catch(e){feedback.textContent=labels[e.message]??'保存结果未知，请重新读取后检查。';}
   finally{save.disabled=false;}
  });
  host.replaceChildren(summary,form);updatePlanSummary();
 }
 function redrawQuality(preserveForm=false){
  if(view!=='quality'||!qualitySnapshot)return;
  const host=hosts.quality,{config,rows=[],state,current}=qualitySnapshot;
  const section=panel('连接质量'),recent=state==='CURRENT'?current:null;
  section.dataset.qualityReadback='';
  section.append(status(config?.enabled?
   (state==='CURRENT'?'已启用 · 路由器 ICMP 探测':state==='DISABLED'?'已停止':'探测暂无当前结果'):'监测已关闭'));
  if(config?.enabled){
   section.append(figures([['目标来源',config.path==='gateway'?'上游默认网关':'互联网 IPv4 目标'],
    ['延迟',number(recent?.latencyMs,'ms')],['抖动',number(recent?.jitterMs,'ms')],
    ['丢包率',number(recent?.lossPct,'%')],['最近记录',time(recent?.observedAt)]]));
   if(recent?.lossPct>0)section.append(status('此目标出现 ICMP 丢包，其他站点的连通性需独立核验。'));
   const controls=make('div',null,'precision-actions');
   for(const [key,label] of [['latencyMs','延迟'],['jitterMs','抖动'],['lossPct','丢包率']]){
    const b=button(label,()=>{
     qualityMetric=key;redrawQuality(true);
     host.querySelector('[data-quality-metric="'+key+'"]')?.focus({preventScroll:true});
    });b.dataset.qualityMetric=key;b.setAttribute('aria-pressed',String(key===qualityMetric));controls.append(b);
   }
   const loss=qualityMetric==='lossPct';
   section.append(controls,timeline(rows.filter((_,index)=>index%Math.max(1,Math.ceil(rows.length/144))===0||index===rows.length-1).map(r=>[r.observedAt,r[qualityMetric]]),
    '网络质量趋势',loss?'%':'ms',{floor:0,ceiling:loss?100:Infinity}));
   section.append(status('单组发送 3 个 ICMP 包。趋势每 5 分钟最多保留一组结果。代理路径未核验。'));
  }
  if(qualitySnapshot.warning)section.append(status('历史存储异常，部分结果未落盘'));
  const previous=host.querySelector('[data-quality-readback]');
  if(preserveForm&&previous&&host.querySelector('form')){
   previous.replaceWith(section);
   return;
  }
  const form=make('form',null,'card precision-panel precision-form');form.append(make('h2','监测设置'));
  const input=make('input');input.type='checkbox';input.setAttribute('role','switch');input.checked=!!config?.enabled;appendField(form,'启用监测',input);
  const path=appendField(form,'探测目标',make('select'));
  for(const [value,name] of [['gateway','默认网关'],['internet','互联网 IPv4']])path.append(Object.assign(make('option',name),{value}));
  path.value=config?.path??'gateway';
  const target=appendField(form,'公开 IPv4 地址',make('input'));target.maxLength=15;target.inputMode='decimal';target.value=config?.target??'';
  const refreshTarget=()=>{target.disabled=path.value!=='internet';target.required=!target.disabled&&input.checked;};
  refreshTarget();path.addEventListener('change',refreshTarget);input.addEventListener('change',refreshTarget);
  const save=make('button','保存监测设置','primary'),feedback=status('');save.type='submit';form.append(save,feedback);
  form.addEventListener('input',()=>{form.dataset.dirty='true';});
  form.addEventListener('submit',async event=>{
   event.preventDefault();save.disabled=true;
   try{
    await send('configure-quality',{revision:config.revision,enabled:input.checked,path:path.value,target:path.value==='internet'?(target.value.trim()||null):null});
    if(view==='quality')void load(true);
   }catch(e){feedback.textContent=labels[e.message]??'无法保存设置';}
   finally{save.disabled=false;}
  });
  host.replaceChildren(section,form);
 }
 let eventView=null,eventScroll=0;
 const eventsUsePageScroll=window.matchMedia('(max-width:640px)');
 function renderEvents({restore=false}={}){
  if(!eventSnapshot)return;
  const host=hosts.events;
  if(!eventView){
   const section=panel('已观测事件'),toolbar=make('div',null,'precision-actions event-filters');
   toolbar.setAttribute('role','group');toolbar.setAttribute('aria-label','事件分类');
   const body=make('div',null,'event-scroll');
   body.tabIndex=0;body.setAttribute('role','region');body.setAttribute('aria-label','网络事件列表');
   const pagination=make('nav',null,'ui-pagination event-pager');pagination.setAttribute('aria-label','事件分页');
   const current=make('output',null,'event-page-summary');current.setAttribute('aria-live','polite');
   const selectPage=(page,jump=false)=>{
    eventPage=page;body.scrollTop=eventScroll=0;eventView.rows=null;
    renderEvents();body.querySelector('tbody')?.classList.add('ui-page-change');
    if(jump&&eventsUsePageScroll.matches){
     body.focus({preventScroll:true});
     body.scrollIntoView({block:'start'});
    }
   };
   const previous=button('上一页',()=>selectPage(eventPage-1,true));previous.setAttribute('aria-label','事件上一页');
   const next=button('下一页',()=>selectPage(eventPage+1,true));next.setAttribute('aria-label','事件下一页');
   const latest=button('查看最新事件',()=>selectPage(1,true));latest.hidden=true;
   latest.classList.add('event-latest','ui-control-quiet');
   const warning=status('部分历史存储不可用');
   const filters=eventCategories.map(([key,label])=>button(label,()=>{eventFilter=key;selectPage(1);}));
   const severity=make('select');
   for(const [id,label] of [['','全部级别'],['INFO','信息'],['WARNING','提醒'],['FAULT','故障']])severity.add(new Option(label,id));
   severity.value=eventSeverity;
   severity.onchange=()=>{eventSeverity=severity.value;selectPage(1);};
   toolbar.append(...filters);appendField(toolbar,'级别',severity);
   pagination.append(previous,current,next);section.append(toolbar,body,pagination,latest,warning);
   eventView={section,body,filters,severity,previous,next,current,latest,warning,rows:null,pageKey:null};
  }
  const ui=eventView;if(ui.section.parentElement!==host)host.replaceChildren(ui.section);
  ui.warning.hidden=!eventSnapshot.warning;
  const fresh=(eventSnapshot.rows??[]).slice().sort((a,b)=>(b.observedAt??0)-(a.observedAt??0)).slice(0,30);
  const key=row=>JSON.stringify([row.observedAt,row.kind,row.state,row.detail,row.source,row.severity,row.selection]);
  const scrolled=eventsUsePageScroll.matches?ui.body.getBoundingClientRect().top<0:ui.body.scrollTop>0;
  const reading=scrolled||eventPage>1||ui.body.contains(document.activeElement)||!!ui.body.querySelector('details[open]');
  if(!ui.rows||restore||!reading)ui.rows=fresh;
  ui.latest.hidden=!reading||fresh.length===ui.rows.length&&fresh.every((row,i)=>key(row)===key(ui.rows[i]));
  const kinds=eventCategories.find(([value])=>value===eventFilter)?.[2]??[];
  const rows=ui.rows.filter(r=>(!eventFilter||kinds.includes(r.kind))&&(!eventSeverity||r.severity===eventSeverity));
  const pages=Math.max(1,Math.ceil(rows.length/EVENT_PAGE_SIZE));
  eventPage=Math.min(Math.max(1,eventPage),pages);
  const shown=rows.slice((eventPage-1)*EVENT_PAGE_SIZE,eventPage*EVENT_PAGE_SIZE);
  const pageKey=JSON.stringify(shown.map(key));
  if(pageKey!==ui.pageKey){
   ui.body.replaceChildren(shown.length?eventTable(shown):status('暂无符合条件的事件'));
   ui.pageKey=pageKey;
  }
  if(restore&&!eventsUsePageScroll.matches){
   ui.body.scrollTop=eventScroll;requestAnimationFrame(()=>{if(view==='events')ui.body.scrollTop=eventScroll;});
  }
  ui.filters.forEach((item,i)=>item.setAttribute('aria-pressed',String(eventCategories[i][0]===eventFilter)));
  ui.severity.value=eventSeverity;
  const summary=`第 ${eventPage} / ${pages} 页 · ${rows.length} 条`;
  if(ui.current.textContent!==summary)ui.current.textContent=summary;
  ui.previous.disabled=eventPage<=1;ui.next.disabled=eventPage>=pages;
 }
 function renderRadio(){
  if(!radioSnapshot)return;
  const section=panel('RSRP 原值历史'),controls=make('div',null,'precision-actions');
  for(const [hours,label] of [[6,'6 小时'],[24,'24 小时'],[168,'7 天']]){
   const b=button(label,()=>{radioHours=hours;renderRadio();});b.setAttribute('aria-pressed',String(radioHours===hours));controls.append(b);
  }
  const now=Date.now()/1000,rows=(radioSnapshot.rows??[]).filter(r=>r.observedAt>=now-radioHours*3600&&(r.rsrpRaw!==null&&r.rsrpRaw!==undefined));
  const value=r=>typeof r.rsrpRaw==='number'?r.rsrpRaw:null;
  const shown=rows.slice(-160);
  section.append(controls,status('复用蜂窝状态读取。每 10 分钟最多保留一组，保留上限 320 个读数或 7 天。不同记录单独标点。单位及记录归属未核实。'),
   timeline(shown.map(r=>[r.observedAt,value(r)]),'RSRP 设备原值历史','设备原值'));
  const scrollTable=(label,columns,values)=>{
   const scroll=make('div',null,'precision-history-table');
   scroll.tabIndex=0;
   scroll.setAttribute('role','region');
   scroll.setAttribute('aria-label',label);
   scroll.append(table(columns,values));
   return scroll;
  };
  if(shown.length)section.append(scrollTable('RSRP 历史明细',['时间','记录','ARFCN','PCI','RSRP 原值'],shown.slice(-16).reverse().map(r=>[time(r.observedAt),r.index,r.arfcnRaw,r.pciRaw,number(value(r),'')])));
  const serving=Array.isArray(radioSnapshot.serving)?radioSnapshot.serving.filter(r=>r.lastObservedAt>=now-radioHours*3600).slice(-16).reverse():[];
  const observations=panel('服务小区观测');
  observations.append(status('频点和 PCI 是观测字段。两个观测间的连贯时长是估计值，不能确认全球小区身份或实际连续驻留。'));
  if(serving.length)observations.append(scrollTable('服务小区观测明细',['首次观测','最近观测','制式','频点','PCI','估计时长'],
   serving.map(r=>[time(r.observedAt),time(r.lastObservedAt),r.technology,r.arfcn,r.pci,
    r.observationCount>1&&Number.isFinite(r.observedSeconds)?Math.round(r.observedSeconds/60)+' 分钟':'单次观测'])));
  else observations.append(status('暂无可用服务小区观测。'));
  section.append(observations);
  if(radioSnapshot.warning)section.append(status('历史存储异常，部分结果未落盘'));
  hosts['radio-history'].replaceChildren(section);
 }
 let deviceScreen=null;
 function renderDevices(){
  if(!deviceSnapshot)return;
  const host=hosts.devices;
  if(!deviceScreen||deviceScreen.root.parentElement!==host){
   const section=panel('设备列表');section.classList.add('precision-device-records');
   deviceScreen={root:section,...attachLanDevices(section,time)};
   deviceScreen.setSearch(deviceSearch);
   deviceScreen.search.addEventListener('input',()=>{deviceSearch=deviceScreen.search.value;});
   host.replaceChildren(section);
  }
  deviceScreen.update(deviceSnapshot);
 }
 function paint(key,data,preserveForm=false){
  const host=hosts[key];
  if(key==='quality'){qualitySnapshot=data;redrawQuality(preserveForm);}
  if(key==='events'){eventSnapshot=data;renderEvents();}
  if(key==='radio-history'){radioSnapshot=data;renderRadio();}
  if(key==='devices'){deviceSnapshot=data;renderDevices();}
  if(key==='usage-plan')renderPlan(host,data);
  if(host)host.dataset.readback='';
 }
 async function load(force=false){
  if(pending&&!force)return;
  if(force)pending?.abort();
  const key=view,token=generation,host=hosts[key],action=actions[key]??(key==='usage'?'traffic-settings':null);
  if(!action||document.hidden||readOnly&&key!=='radio-history')return;
  const ac=new AbortController();pending=ac;
  clearTimeout(timer);
  try{
   const data=await send(action,{},ac.signal);
   if(token!==generation||ac.signal.aborted)return;
   if(key==='usage'){traffic=data;updateUsageControls();}
   else{
    host.querySelector('[data-readback-error]')?.remove();
    const form=host.querySelector('form');
    const preserveForm=!force&&!!form&&(form.dataset.dirty==='true'||form.contains(document.activeElement));
    if(key!=='usage-plan'||!preserveForm)paint(key,data,preserveForm);
   }
  }catch(error){
   if(token!==generation||ac.signal.aborted)return;
   if(key==='usage'){traffic=null;updateUsageControls();}
   else if(host.dataset.readback!==undefined&&error.message!=='PERMISSION'){
    let warning=host.querySelector('[data-readback-error]');
    if(!warning){warning=status('');warning.dataset.readbackError='';host.prepend(warning);}
    warning.textContent='刷新失败 · 显示上次读取';
   }else{
    delete host.dataset.readback;
    errorBox(host,error);
   }
  }finally{
   if(pending===ac){pending=null;
    if(token===generation&&!document.hidden&&['quality','events','radio-history','devices'].includes(key))
     timer=setTimeout(load,key==='radio-history'||key==='events'?60000:30000);
   }
  }
 }
 if(usageControls&&!readOnly){
  const tools=make('div',null,'precision-actions');
  const resetAction=button('重置统计',reset);
  resetAction.classList.add('usage-reset-action');
  tools.append(link('套餐管理','usage-plan'),resetAction);usageControls.append(tools);
 }
 const diagnostics=attachNetworkDiagnostics(id('precision-diagnostics'),{readOnly,request:send,web:reachability});
 const backup=attachMaintenanceBackup(id('precision-backup'),{store,readOnly,request:send});
 function route(next){
  if(view===next)return;
  diagnostics(next==='diagnostics');
  backup(next==='backup');
  view=next;generation++;
  clearTimeout(timer);pending?.abort();pending=null;
  if(dialog.open)dialog.close();
  if(readOnly&&next!=='radio-history')return;
  if(hosts[next]&&next==='events'&&eventSnapshot)renderEvents({restore:true});
  else if(hosts[next]){delete hosts[next].dataset.readback;const loading=status('正在读取…');loading.classList.add('ui-skeleton');hosts[next].replaceChildren(loading);}
  void load();
 }
 const navigationState=new Map();
 function captureNavigation(key){
  if(!['quality','events','devices','radio-history'].includes(key))return null;
  const state={};
  if(key==='quality')state.metric=qualityMetric;
  if(key==='events'){
   state.filter=eventFilter;state.severity=eventSeverity;state.page=eventPage;
   state.scrollTop=hosts.events?.querySelector('.event-scroll')?.scrollTop??eventScroll;
  }
  if(key==='devices')state.search=deviceSearch;
  if(key==='radio-history')state.hours=radioHours;
  navigationState.set(key,state);return state;
 }
 function restoreNavigation(key,state=navigationState.get(key)){
  if(!state||!['quality','events','devices','radio-history'].includes(key))return;
  if(key==='quality'&&['latencyMs','jitterMs','lossPct'].includes(state.metric))qualityMetric=state.metric;
  if(key==='events'){
   if(typeof state.filter==='string'&&eventCategories.some(([value])=>value===state.filter))eventFilter=state.filter;
   eventSeverity=['INFO','WARNING','FAULT'].includes(state.severity)?state.severity:'';
   if(Number.isInteger(state.page)&&state.page>0)eventPage=state.page;
   eventScroll=Number.isFinite(state.scrollTop)?Math.max(0,state.scrollTop):0;
  }
  if(key==='devices'&&typeof state.search==='string')deviceSearch=state.search;
  if(key==='radio-history'&&[6,24,168].includes(state.hours))radioHours=state.hours;
  navigationState.set(key,state);
  if(key==='quality'&&qualitySnapshot)redrawQuality();
  if(key==='events'&&eventSnapshot)renderEvents({restore:true});
  if(key==='devices'&&deviceSnapshot)renderDevices();
  if(key==='radio-history'&&radioSnapshot)renderRadio();
 }
 document.addEventListener('visibilitychange',()=>{
  generation++;clearTimeout(timer);pending?.abort();pending=null;
  if(!document.hidden)void load();
 });
 return {route,captureNavigation,restoreNavigation,onUsage(packet){usage=packet;updateHome();updateUsageControls();updatePlanSummary();}};
}
