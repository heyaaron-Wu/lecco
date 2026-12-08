import {element as make,button} from './components.js';

const label={
 ROLLBACK_REPORTED:'脚本报告回退',
 REGION_FALLBACK_REPORTED:'脚本报告改用其他地区节点',
 SELECTION_REPORTED:'脚本报告选中',
};

function readLabel(value){
 return typeof value==='string'&&value.length>0&&value.length<=96?value:null;
}

export function unlockView(data){
 if(data?.state!=='AVAILABLE'||!Array.isArray(data.checks)||!Array.isArray(data.events))return null;
 return {
  enabled:data.enabled===true,interval:Number.isInteger(data.intervalMinutes)&&data.intervalMinutes>0&&data.intervalMinutes<=1440?data.intervalMinutes:null,
  logAvailable:data.logAvailable===true,
  checks:data.checks.slice(0,12).flatMap(row=>{
   const service=readLabel(row?.service);
   return service?[{service,enabled:row.enabled===true,target:readLabel(row.target),time:readLabel(row.targetTime)}]:[];
  }),
  attempts:(Array.isArray(data.recentUnverifiedWrites)?data.recentUnverifiedWrites:[]).slice(0,8).flatMap(row=>{
   const group=readLabel(row?.group),target=readLabel(row?.target);
   return group&&target&&Number.isSafeInteger(row.at)&&row.at>=1704067200&&row.at<4102444800?
    [{group,target,time:new Date(row.at*1000).toLocaleString('zh-CN',{hour12:false})}]:[];
  }),
  events:data.events.slice(0,16).flatMap(row=>{
   const service=readLabel(row?.service),group=readLabel(row?.group),time=readLabel(row?.time);
   const result=Object.hasOwn(label,row?.result)?label[row.result]:null;
   return service&&group&&time&&result?[{service,group,time,result,target:readLabel(row.target)}]:[];
  }),
 };
}

export function attachOpenClashUnlock(panel,{readOnly,request}){
 if(!panel)return;
 const body=panel.querySelector('#openclash-unlock-content');
 if(!body)return;
 let pending=null,loaded=false;
 const status=make('p','','precision-note');
 status.setAttribute('role','status');
 const content=make('div');
 const actions=make('div',null,'precision-actions');
 const refresh=button('刷新状态',()=>void load());
 const link=Object.assign(make('a','查看节点变化时间线','precision-link'),{href:'#events'});
 actions.append(refresh,link);
 body.append(status,content,actions);
 if(readOnly){
  status.textContent='请通过 HTTPS 登录后查看解锁状态和日志。';
  actions.hidden=true;
  return;
 }

 async function load(){
  if(pending)return;
  const run=new AbortController();
  pending=run;
  loaded=false;
  refresh.disabled=true;
  status.textContent='正在读取 OpenClash 设置和日志…';
  content.replaceChildren();
  try{
   const view=unlockView(await request(run.signal));
   if(run.signal.aborted)return;
   if(!view){status.textContent='暂时无法读取 OpenClash 设置。';return;}
   loaded=true;
   const interval=view.interval==null?'检测间隔未知':'配置间隔 '+view.interval+' 分钟';
   status.textContent=(view.enabled?'已启用':'已停用')+' · '+interval;
   if(view.checks.length){
    const list=make('dl',null,'precision-figures');
    for(const row of view.checks){
     const details=row.target?['上次日志目标 '+row.target,row.time].filter(Boolean).join(' · '):'暂无可确认的日志目标';
     const item=make('div');
     item.append(make('dt',row.service+(row.enabled?'':'（已停用）')),make('dd',details));
     list.append(item);
    }
    content.append(list);
   }
   if(view.events.length){
    const list=make('ol',null,'openclash-unlock-log');
    for(const row of view.events)list.append(make('li',[row.time,row.service,row.group,row.result,row.target].filter(Boolean).join(' · ')));
    content.append(list,make('p','脚本日志和节点状态分别记录。实际是否生效以 Mihomo 读回为准。','precision-note'));
   }else content.append(make('p',view.logAvailable?'日志尾部未找到可识别的选择记录。':'OpenClash 日志暂不可读。','precision-note'));
   if(view.attempts.length){
    const list=make('ul',null,'openclash-unlock-log');
    for(const row of view.attempts)list.append(make('li',[row.time,row.group,row.target].join(' · ')));
    content.append(make('p','近期 Lecco 管理请求未确认生效','precision-note'),list);
   }
  }catch(error){
   if(run.signal.aborted)return;
   status.textContent=error.message==='PERMISSION'?'需要当前 LuCI 管理授权。':'暂时无法读取解锁状态。';
   if(error.message==='PERMISSION')content.append(Object.assign(make('a','前往管理授权','precision-link'),{href:'#settings/access'}));
  }finally{
   if(pending===run){pending=null;refresh.disabled=false;}
  }
 }
 panel.addEventListener('toggle',()=>{
  if(panel.open&&!loaded)void load();
  else if(!panel.open&&pending){pending.abort();pending=null;refresh.disabled=false;}
 });
}

