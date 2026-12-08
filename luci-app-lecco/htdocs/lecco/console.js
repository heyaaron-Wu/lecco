import{uplinkPresentation,uplinkDetailLines}from'./uplink.js';
import{createSettingsCenter}from'./settings-center.js';
import{wanPresentation}from'./preferences.js';
import{projectCellularHome,networkLabel}from'./cellular-display.js';
import {projectSelectorSummary,summaryGroupIdentity} from './selector-summary.js';
import {createTrafficChart,CHART_HEIGHT,CHART_WIDTH} from './traffic-chart.js';
import {renderCellularPanels,renderCellularSummaryFields,syncCellularRetry} from './cellular-panels.js';
import {renderProxyManager,createProxyClient,proxyNavigationState,restoreProxyNavigationState} from './proxy-manager.js';
import {createTrafficAxis} from './traffic-axis.js';
import {createBridgeReader,errorPacket} from '/luci-static/resources/lecco/luci-provider.js';
import {createG4ViewModel,renderG4Overview} from '/luci-static/resources/lecco/g4-view.js';
import {validatePlugin,movePlugin,editPluginByRef} from './registry.js';
import {createPreferenceStorage} from './preference-storage.js';
import {attachPreferenceTools} from './preference-transfer.js';
import {createTelemetryController,createSharedRequester,formatRate,windowedPoints,describeDelay} from './telemetry-view.js';
import {createOverviewPoller} from './overview-poll.js';
import {createCellularController,validateCellularPacket,cellularViewState,cellularManagementUrl,createCellularSignalPresenter,createHomeCellularSignalPresenter} from './cellular-view.js';
import {resolveCellularSources} from './cellular-sources.js';
import {bridgeRelativeSignalDiagnostic,bridgeThermalDiagnostic} from './cellular-diagnostics.js';
import {createReachabilityController} from './reachability.js';
import {createStatusDetails} from './status-details.js';
import {attachUsage} from './usage-view.js';
import {attachManagementAccess} from './management-access.js';
import {attachPrecision} from './precision-features.js';
import {attachNavigation,attachNavigationIndicator} from './navigation.js';
import {element as node,installDisclosureMenu} from './components.js';
import {createSignalBarsElement,updateSignalBarsElement} from './signal-bars.js';
import {isHttpDashboard,managementHome,managementLink} from './access-mode.js';
const $=id=>document.getElementById(id);
const store=createPreferenceStorage({getItem:key=>localStorage.getItem(key),setItem:(key,value)=>localStorage.setItem(key,value)});
const prefs=store.preferences;
const renderPreferenceStatus=attachPreferenceTools($('preference-tools'),store);
let syncUsage=()=>{};
let statusDetails=null,settingsCenter=null,lastCellularResult=null,lastDisplayPacket=null,lastWanView=null;
const reachability=createReachabilityController({targets:prefs.reachabilityTargets,onChange:value=>statusDetails?.update(value)});
function save(){const saved=store.save();renderPreferenceStatus();if(!saved)$('live-message').textContent='偏好未写入，设置仅本次有效。';return saved;}
function appearance(){applyPrecisionTheme(prefs.theme,false);document.documentElement.removeAttribute('data-density');$('clash-summary').hidden=isHttpDashboard||!prefs.homeCards.clash;$('cellular-summary').hidden=!prefs.homeCards.cellular;const summaries=$('clash-summary').parentElement,first=$(prefs.homeCards.first+'-summary');if(summaries.firstElementChild!==first)summaries.insertBefore(first,summaries.firstElementChild);const wanName=$('status-strip').querySelector('[data-status-kind="WAN"] span');if(wanName)wanName.textContent='上行连接';}
const titles={overview:'首页',usage:'流量详情',clash:'OpenClash',signal:'蜂窝网络',more:'更多',settings:'设置',quality:'网络质量',events:'网络事件',devices:'联网设备','radio-history':'蜂窝信号历史','usage-plan':'套餐管理',
 'settings/home':'首页布局','settings/wan':'WAN 显示','settings/access':'管理权限','settings/internet':'互联网检测','settings/clash':'OpenClash 显示','settings/cellular':'蜂窝网络显示',
 'settings/shortcuts':'快捷入口','settings/advanced':'高级设置','settings/about':'关于 Lecco'};
const settingIds={home:'settings-home',wan:'settings-wan',access:'settings-access',internet:'settings-internet',clash:'settings-clash',cellular:'settings-cellular',
 shortcuts:'settings-plugins',advanced:'preference-tools',about:'settings-appearance'};
titles.diagnostics='网络诊断中心';
titles.backup='备份与迁移';
const subpages={usage:'overview','usage-plan':'usage',quality:'more',events:'more',devices:'more',diagnostics:'more',backup:'settings/advanced','radio-history':'signal'};
function parentView(view){
 return view?.startsWith('settings/')?'settings':subpages[view];
}
const moveDeskIndicator=attachNavigationIndicator(document.querySelector('.sidebar'),'a[data-nav]');
const moveDockIndicator=attachNavigationIndicator(document.querySelector('.mobile-nav'),'a[data-nav]');
const closeHomeMenu=installDisclosureMenu(document.querySelector('.precision-home-menu'));
function route(v,parent){
 const root=document.documentElement,old=root.dataset.view,settings=v==='settings'||v.startsWith('settings/');
 const nav=subpages[v]==='usage'?'overview':v.startsWith('settings/')||subpages[v]?.startsWith('settings/')?'settings':subpages[v]??v;
 root.dataset.view=v;$('page-title').textContent=titles[v];
 if(v!=='overview')statusDetails?.dismiss();
 if(old==='settings/access'&&old!==v)managementAccess.leave();
 if(v==='settings/access'&&old!==v)void managementAccess.enter();
 if(v==='settings'&&old!==v)void managementAccess.preview();
 if(!settings)settingsCenter?.clearSuccess();
 document.querySelectorAll('[data-view]').forEach(e=>e.hidden=!e.dataset.view.split(' ').includes(e.id==='settings-card'&&settings?'settings':v));
 document.querySelector('.precision-settings-links').hidden=v!=='settings';
 const selected=settingIds[v.split('/')[1]];
 document.querySelector('.mobile-precision-theme').hidden=v!=='settings';
 for(const panel of $('settings-card').querySelectorAll('.settings-section,.precision-module-settings')){
   panel.hidden=panel.id!==selected;
   if(panel.id===selected&&panel.tagName==='DETAILS')panel.open=true;
 }
 $('preference-backup-link').hidden=selected!=='preference-tools';
 $('preference-tools').querySelector('details').hidden=selected!=='preference-tools';
 const back=document.querySelector('.precision-back'),crumb=document.querySelector('.precision-breadcrumb');
 back.hidden=crumb.hidden=!parent;crumb.replaceChildren();
 if(parent){
   const anchor=node('a',titles[parent]);anchor.href='#'+parent;anchor.dataset.routeBack='';
   back.setAttribute('href','#'+parent);back.setAttribute('aria-label','返回'+titles[parent]);
   crumb.append(anchor,node('span','›'),node('span',titles[v]));
 }
 syncUsage();
 document.querySelectorAll('[data-nav]').forEach(a=>{if(a.dataset.nav===nav)a.setAttribute('aria-current','page');else a.removeAttribute('aria-current');});
 moveDeskIndicator();moveDockIndicator();
 if(v==='overview')drawTraffic(lastPoints);
 const notice=$('overview-status');if(notice)notice.hidden=v!=='more'||notice.dataset.state==='available';
}
function fields(id,items){const dl=node('dl',undefined,'module-fields');for(const [k,v]of items){dl.append(node('dt',k),node('dd',v));}$(id).replaceChildren(dl);}
let homeMihomo=null,homeGroupSignature='',homeNeedsGroup=false;
function renderHomeClash(result=homeMihomo){
 const view=projectSelectorSummary(result,{preferredGroup:prefs.summarySelector,preferredIdentity:prefs.summarySelectorIdentity});
 const set=(id,v)=>{if($(id).textContent!==v)$(id).textContent=v;};
 set('clash-summary-value',view.headline);set('clash-summary-node-label',view.selectionLabel+(view.group?' · '+view.group:''));
 set('clash-summary-mode','当前模式：'+view.modeText);set('clash-summary-detail',(['MULTIPLE_SELECTORS','GROUP_MISSING','IDENTITY_CONFIRMATION'].includes(view.reason)?'在设置 → OpenClash显示中选择展示组':view.counts)||(view.reason==='NO_DATA'?'等待内核状态':view.reason==='STALE_SAMPLE'?'等待新的有效状态':label(view.reason)));
 set('clash-summary-scope',view.scope);state('clash-summary-state',view.status,view.quality==='current'?'connected':view.quality==='loading'?'disconnected':'stale');
 const select=$('clash-summary-group'),signature=JSON.stringify(view.choices);
 if(signature!==homeGroupSignature&&document.activeElement!==select){select.replaceChildren();const placeholder=node('option','请选择展示策略组');placeholder.value='';select.append(placeholder);for(const name of view.choices){const o=node('option',name);o.value=name;select.append(o);}homeGroupSignature=signature;}
 if(document.activeElement!==select)select.value=view.group??'';select.disabled=!view.choices.length;
 $('clash-summary-group-label').hidden=false;
 const needsGroup=['MULTIPLE_SELECTORS','GROUP_MISSING','IDENTITY_CONFIRMATION'].includes(view.reason);homeNeedsGroup=needsGroup;
 select.title=view.group?'首页只展示该组选择，不切换代理：'+view.group:'只选择首页展示组，不修改Mihomo';
}
$('clash-summary-group').addEventListener('blur',()=>renderHomeClash());
$('clash-summary-group').addEventListener('change',()=>{
 const name=$('clash-summary-group').value;
 const current=projectSelectorSummary(homeMihomo);
 const identity=current.choices.includes(name)?summaryGroupIdentity(homeMihomo.data,name):null;
 if(name&&!identity){$('live-message').textContent='当前策略组身份无法确认，请等待读取后重试。';renderHomeClash();return;}
 prefs.summarySelector=name;
 if(identity)prefs.summarySelectorIdentity=identity;else delete prefs.summarySelectorIdentity;
 save();renderHomeClash();
});
const successful={mihomo:0,traffic:0,cellular:0,overview:0};
const time=v=>new Date(v).toLocaleTimeString('zh-CN',{hour12:false});
const labels={TIMEOUT:'读取超时',AUTH:'认证失败',PERMISSION:'权限不足',DISABLED:'已停用',BUSY:'暂时繁忙',BUSY_LOCK:'读取进行中',TRANSPORT:'通信暂不可用',RATE_LIMIT:'采样限频',SCHEMA:'响应无效',CLEANUP_FAILED:'会话清理失败',UNCONFIGURED:'未配置'};
const label=code=>labels[code]??'暂不可用';
function state(id,text,kind){if($(id).textContent!==text)$(id).textContent=text;if($(id).dataset.state!==kind)$(id).dataset.state=kind;}
function strip(kind,value,condition){
 const item=$('status-strip').querySelector('[data-status-kind="'+kind+'"]');
 if(!item)return;
 if(item.dataset.state!==(condition??''))item.dataset.state=condition??'';
 if(kind==='蜂窝网络'){
  cellularStatusLabel=value;
  paintSignalBars();
 }else{
  const text=item.querySelector('strong');
  if(text.textContent!==value)text.textContent=value;
 }
 statusDetails?.refresh(kind);
}
let cellularStatusLabel='等待状态';
const presentCellularSignal=createCellularSignalPresenter();
const presentHomeCellularSignal=createHomeCellularSignalPresenter();
function paintSignalBars(){
 const now=Date.now(),model=presentCellularSignal(lastCellularResult,now);
 const signal=presentHomeCellularSignal(lastCellularResult,model,now);
 for(const host of document.querySelectorAll('[data-cellular-bars]')){
  const svg=host.querySelector('.signal-bars');
  if(!svg)host.append(createSignalBarsElement(document,signal));
  else if(svg.getAttribute('aria-label')!==signal.ariaLabel||svg.dataset.signalState!==signal.state||svg.dataset.signalSource!==signal.source||Number(svg.dataset.signalLevel)!==signal.level)
   updateSignalBarsElement(svg,signal);
  if(!host.hasAttribute('data-home-cellular-bars')&&host.title!==signal.ariaLabel)host.title=signal.ariaLabel;
 }
 const value=signal.state==='stale'||signal.state==='disconnected'?signal.label:cellularStatusLabel;
 const item=$('status-strip').querySelector('[data-status-kind="蜂窝网络"]');
 if(item){
  if(item.dataset.signalState!==signal.state)item.dataset.signalState=signal.state;
  const text=item.querySelector('strong');
  if(text.textContent!==value)text.textContent=value;
  if(item.title!==signal.ariaLabel)item.title=signal.ariaLabel;
  const accessibleName=`蜂窝网络，${value}，${signal.ariaLabel}`;
  if(item.getAttribute('aria-label')!==accessibleName)item.setAttribute('aria-label',accessibleName);
 }
 const details=$('signal-content');
 if(details.dataset.signalSource!==model.source)details.dataset.signalSource=model.source;
 const basis=$('cellular-signal-basis');
 const caption=signal.state==='unknown'?`${value} · 强度未知`:value;
 if(basis.textContent!==caption)basis.textContent=caption;
}
function summary(kind,value,detail,status,condition){
 const headline=$(kind+'-summary-value'),description=$(kind+'-summary-detail');
 if(headline.textContent!==value)headline.textContent=value;
 if(description.textContent!==detail)description.textContent=detail;
 state(kind+'-summary-state',status,condition);
}
function unavailable(){
 for(const id of ['clash-state','signal-state','traffic-state'])state(id,'等待数据','disconnected');
 fields('clash-content',[['内核','等待数据']]);fields('signal-content',[['信号','等待数据']]);
 renderHomeClash();summary('cellular','—','等待信号记录','等待数据','disconnected');
 const panel=$('status-strip');
 const statusItems=[
  ['WAN','上行连接','等待状态','network'],
  ['Mihomo / OpenClash','Mihomo','等待状态','clash','#clash'],
  ['蜂窝网络','蜂窝网络','等待状态','signal','#signal'],
  ['互联网可达性','互联网可达性','未检测','internet']
 ];
 for(const [key,name,value,icon,href]of statusItems){
  const control=node(href?'a':'button',undefined,'status-item');
  control.dataset.statusKind=key;
  if(href)control.href=href;
  else{
   control.type='button';
   control.setAttribute('aria-expanded','false');
   control.setAttribute('aria-controls','status-details');
  }
  const visual=document.createElementNS('http://www.w3.org/2000/svg','svg');
  const use=document.createElementNS('http://www.w3.org/2000/svg','use');
  visual.setAttribute('class','icon');
  visual.setAttribute('aria-hidden','true');
  use.setAttribute('href','#icon-'+icon);
  visual.append(use);
  const signal=node('span',null,'cellular-bars-slot');signal.dataset.cellularBars='';signal.dataset.homeCellularBars='';
  control.append(key==='蜂窝网络'?signal:visual,node('span',name),node('strong',value));
  panel.insertBefore(control,$('status-details'));
 }
 paintSignalBars();
 $('down-rate').textContent='—';$('up-rate').textContent='—';$('chart-count').textContent='0 / 300';$('chart-empty').textContent='等待流量采样';
 for(const id of ['chart-down','chart-up','chart-area-down','chart-area-up'])$(id).setAttribute('d','');
 $('traffic-meta').textContent='尚未取得物理上行采样。速率以 B/s 显示。';

}
const proxyClient=createProxyClient();
const managementAccess=isHttpDashboard?{enter(){},leave(){},preview(){}}:attachManagementAccess($('settings-access'),{client:proxyClient,summary:$('settings-access-summary')});
$('settings-version-summary').textContent=document.querySelector('[data-lecco-version]').textContent;
const OPENCLASH_LUCI_PATH='/cgi-bin/luci/admin/services/openclash';
function paintManagementEntries(now=Date.now()){
 const clash=homeMihomo;
 const openclash=clash?.openclashLuci===true&&!clash.error&&clash.at<=now&&now-clash.at<=15000?OPENCLASH_LUCI_PATH:null;
 const shell=isHttpDashboard?null:cellularManagementUrl(lastCellularResult,now);
 let refreshShortcuts=false;
 for(const [attribute,href] of [['data-openclash-management',openclash],['data-cellular-management',shell]]){
  for(const link of document.querySelectorAll('['+attribute+']')){
   if(link.getAttribute('href')!==href){
    if(href)link.setAttribute('href',href);else link.removeAttribute('href');
    if(link.closest('#entries-card'))refreshShortcuts=true;
   }
   link.hidden=!href;
  }
 }
 if(refreshShortcuts)renderPluginLinks();
}
const precision=attachPrecision({readOnly:isHttpDashboard,reachability,store});
syncUsage=attachUsage($('usage-card'),$('usage-detail'),{onPacket:data=>precision.onUsage(data)});
function telemetryOverview(result,paintHome=true){
 if(paintHome)homeMihomo=result;
 paintManagementEntries();
 if(result.error)settingsCenter?.updateMihomo(null);
 if(result.error&&result.last){const text='已过期 · '+label(result.error.message);state('clash-state',text,'stale');fields('clash-content',[['状态',text]]);if(paintHome)renderHomeClash(result);strip('Mihomo / OpenClash',text,'stale');return;}
 if(result.error){successful.mihomo=0;const text=label(result.error.message);state('clash-state',text,'disconnected');fields('clash-content',[['状态',text]]);if(paintHome)renderHomeClash(result);strip('Mihomo / OpenClash',text,'disconnected');return;}
 const d=result.data;settingsCenter?.updateMihomo(d);successful.mihomo=result.at;state('clash-state','在线','connected');strip('Mihomo / OpenClash','在线','connected');if(paintHome)renderHomeClash(result);
 renderProxyManager($('clash-content'),{...d,snapshotEpoch:result.sourceSample?.uptimeMs??result.at},proxyClient,()=>telemetry.refresh(),result.at,false,{groupLayout:prefs.proxyLayout});
}
let trafficWindow=60,lastPoints=[],lastTrafficRenderAt=0,chartPaused=false,trafficResuming=false;const trafficAxis=createTrafficAxis(),trafficChart=createTrafficChart();
function drawTraffic(points){
 lastPoints=points;if(chartPaused||trafficResuming||document.hidden||document.documentElement.dataset.view!=='overview')return;lastTrafficRenderAt=Date.now();const end=Date.now(),start=end-trafficWindow*1000,scale=trafficAxis.range(points,trafficWindow,end),visible=scale.visible;
 const ns='http://www.w3.org/2000/svg',grid=$('chart-grid'),axis=$('chart-y-axis');grid.replaceChildren();axis.replaceChildren();
 for(const tick of scale.ticks){const line=document.createElementNS(ns,'line');for(const[k,v]of Object.entries({x1:0,x2:CHART_WIDTH,y1:tick.y,y2:tick.y}))line.setAttribute(k,v);grid.append(line);const item=node('span',tick.label,'chart-y-tick');item.style.top=(tick.y/CHART_HEIGHT*100)+'%';item.dataset.value=String(tick.value);axis.append(item);}
 $('chart').dataset.axisMax=String(scale.max);$('chart').dataset.window=String(trafficWindow);
 trafficChart.render(visible,{start,end,max:scale.max});$('chart').dataset.renderedSampleAt=String(visible.at(-1)?.at??'');$('chart').dataset.renderedAt=String(Date.now());
 $('chart-desc').textContent=`物理主上行，统一十进制字节速率，纵轴0至 ${scale.max} B/s，60秒或5分钟内上下行共同定标；缺口不补点。`;
 $('chart-count').textContent=`${visible.length} / 600`;$('chart-empty').textContent=visible.length?'':'暂无流量采样';
}

function telemetryTraffic(result){
 if(chartPaused)return;trafficResuming=false;
 if(result.error&&result.last){telemetryTraffic({data:result.last.data,at:result.last.at,points:result.points});$('traffic-state').textContent='已过期 · '+label(result.error.message);$('traffic-state').dataset.state='stale';return;}
 if(!result.error){successful.traffic=result.at;updateFreshness('traffic-state','traffic');}
 if(result.error){successful.traffic=0;const label=({TIMEOUT:'读取超时',AUTH:'认证失败',PERMISSION:'权限不足',DISABLED:'服务已关闭',BUSY:'读取繁忙',BUSY_LOCK:'读取进行中',RATE_LIMIT:'采样限频',SCHEMA:'响应无效',BASELINE:'建立上行基线',NO_UPLINK:'暂无可核实的物理上行',COUNTER_RESET_OR_WRAP:'计数器已重置，等待新采样',SAMPLE_DELAY:'采样间隔异常'}[result.error.message]??'暂不可用');$('traffic-state').textContent=label;$('traffic-state').dataset.state='disconnected';$('down-rate').textContent='—';$('up-rate').textContent='—';$('traffic-meta').textContent=`来源：内核主上行计数 · ${label} · ${new Date(result.at).toLocaleTimeString('zh-CN',{hour12:false})}；代理计数和运营商账单另计。`;drawTraffic(result.points);return;}
 $('traffic-state').textContent='采样中';$('traffic-state').dataset.state='connected';$('down-rate').textContent=formatRate(result.data.down);$('up-rate').textContent=formatRate(result.data.up);$('traffic-meta').textContent=`来源：内核主上行计数${result.device?' · '+result.device:''} · 本机接收 ${new Date(result.at).toLocaleTimeString('zh-CN',{hour12:false})}；单位 B/s。`;drawTraffic(result.points);
}
const retryCellular=()=>cellular.refresh();
function renderCellular(result){
 lastCellularResult=result;paintManagementEntries();statusDetails?.refresh('WAN');
 if(result.error&&result.last){const old=result.last,sources=Object.fromEntries(Object.entries(cellularViewState(old).sources).map(([name,s])=>[name,s.value?{...s,state:'stale',code:result.error.message}:s]));renderCellular({...old,sources,bridgeStale:true,partial:true,retryMs:result.retryMs,blocked:result.blocked});const text='已过期 · '+label(result.error.message);state('signal-state',text,'stale');state('cellular-summary-state',text,'stale');strip('蜂窝网络',text,'stale');return;}
 const content=$('signal-content');
 if(result.error){
  $('cellular-summary-fields').replaceChildren();
  successful.cellular=0;
  const code=result.error.message,text=label(code),unavailable={state:'error',code};
  state('signal-state',text,'disconnected');summary('cellular','—','等待新的有效数据',text,'disconnected');
  strip('蜂窝网络',text,'disconnected');
  renderCellularPanels(content,{data:{network:unavailable,shell:unavailable}},null,result,prefs.cellularDisplay);
  syncCellularRetry(content,result,retryCellular);
  return;
 }
 const packet=result.data,context={...result,now:Date.now()};
 result={...result,sourceSelection:resolveCellularSources(packet,context),
  bridgeThermal:bridgeThermalDiagnostic(packet,context),bridgeRelative:bridgeRelativeSignalDiagnostic(packet,context)};lastCellularResult=result;
 const view=cellularViewState(result),rat=view.selected.technology,condition=view.condition,status=view.status;
 successful.cellular=view.freshAt;state('signal-state',status,condition);
 strip('蜂窝网络',rat.state==='CURRENT'?networkLabel(rat.value):rat.state==='STALE'?'数据过期':
  view.sources.network.state==='error'?label(packet.data.network.code):'制式未知',condition);
 const home=projectCellularHome(view,prefs.cellularDisplay);
 summary('cellular',home.headline,home.detail,status,condition);
 renderCellularSummaryFields($('cellular-summary-fields'),home.fields);
 renderCellularPanels(content,packet,time(result.at),result,prefs.cellularDisplay);paintManagementEntries();
 syncCellularRetry(content,result,retryCellular);
}
for(const [id,seconds]of [['range60',60],['range300',300]])$(id).addEventListener('click',()=>{trafficWindow=seconds;drawTraffic(lastPoints);$('axis-start').textContent=seconds===60?'−60 秒':'−5 分钟';$('range60').setAttribute('aria-pressed',String(seconds===60));$('range300').setAttribute('aria-pressed',String(seconds===300));});
function setChartPaused(next){
 if(chartPaused===next)return;chartPaused=next;trafficResuming=!next;
 $('range60').disabled=next;$('range300').disabled=next;
 trafficChart[next?'pause':'resume']();
 const b=$('chart-pause');b.setAttribute('aria-pressed',String(next));
 b.setAttribute('aria-label',next?'继续本页流量读取':'暂停本页流量读取');
 b.title=next?'继续本页流量读取':'暂停本页流量读取';
 b.querySelector('span').textContent=next?'继续流量':'暂停流量';
 $('traffic-state').textContent=next?'本页已暂停':'恢复读取中';
 $('traffic-state').dataset.state=next?'paused':'loading';
 if(next)telemetry.pauseTraffic();else telemetry.resumeTraffic();
}
$('chart-pause').addEventListener('click',()=>setChartPaused(!chartPaused));
const shared=createSharedRequester({validators:{board:async packet=>{await createBridgeReader(async()=>packet,{expectedCalls:9})({});return packet;},cellular:validateCellularPacket}});
const telemetry=createTelemetryController({requester:shared,readMihomo:!isHttpDashboard,onMihomo:telemetryOverview,onTraffic:telemetryTraffic});
const cellular=createCellularController({requester:shared,onResult:renderCellular});
let editingPlugin=null;
const pluginForm=()=>({name:$('plugin-name').value,icon:$('plugin-icon').value,group:$('plugin-group').value,url:$('plugin-url').value});
function pluginFeedback(message,state='success'){if(settingsCenter)settingsCenter.notify($('plugin-message'),message,state);else{$('plugin-message').textContent=message;$('plugin-message').dataset.state=state;}}
function resetPluginForm(message='',state='success'){
 editingPlugin=null;$('plugin-form').querySelector('button[type="submit"]').textContent='添加入口';
 $('plugin-form').querySelector('[data-plugin-cancel]')?.remove();pluginFeedback(message,state);
 $('plugin-name').value='';$('plugin-url').value='';$('plugin-icon').value='◈';$('plugin-group').value='自定义';
}
function beginPluginEdit(index){
 const editor=$('plugin-entry-editor');if(editor)editor.open=true;
 const p=prefs.plugins[index];if(!p)return;editingPlugin=p;$('plugin-name').value=p.name;$('plugin-icon').value=p.icon;$('plugin-group').value=p.group;$('plugin-url').value=p.url;
 const submit=$('plugin-form').querySelector('button[type="submit"]');submit.textContent='保存修改';
 if(!$('plugin-form').querySelector('[data-plugin-cancel]')){const cancel=node('button','取消编辑');cancel.type='button';cancel.dataset.pluginCancel='true';cancel.addEventListener('click',()=>resetPluginForm('已取消编辑，快捷入口未改变。'));submit.insertAdjacentElement('afterend',cancel);}
 pluginFeedback('正在编辑快捷入口；保存或取消均不会访问该地址。','hint');
}
function renderPluginLinks(){
 $('plugin-links').replaceChildren();
 const destinations=new Set([...$('entries-card').querySelectorAll('a[href]')].map(a=>a.href));
 for(const p of prefs.plugins){
  if(!p.hidden){const a=node('a',p.icon+' '+p.name+' · '+p.group);a.href=p.url;if(!destinations.has(a.href)){destinations.add(a.href);a.target='_blank';a.rel='noopener noreferrer';a.referrerPolicy='no-referrer';$('plugin-links').append(a);}}
 }
 if(!$('plugin-links').children.length)$('plugin-links').append(node('p','暂无快捷入口。','muted'));
}
function plugins(){
 renderPluginLinks();$('plugin-list').replaceChildren();
 prefs.plugins.forEach((p,i)=>{
  const row=node('div',undefined,'plugin-row');row.append(node('span',p.name));
  const edit=node('button','编辑');edit.type='button';edit.addEventListener('click',()=>beginPluginEdit(i));row.append(edit);
  for(const [label,action,disabled]of [[p.hidden?'显示':'隐藏',()=>{p.hidden=!p.hidden;},false],['上移',()=>{prefs.plugins=movePlugin(prefs.plugins,i,-1);},i===0],['下移',()=>{prefs.plugins=movePlugin(prefs.plugins,i,1);},i===prefs.plugins.length-1],['移除',()=>{prefs.plugins.splice(i,1);},false]]){const b=node('button',label);b.type='button';b.disabled=disabled;b.addEventListener('click',()=>{action();save();plugins();});row.append(b);} $('plugin-list').append(row);
 });
}
$('plugin-form').addEventListener('submit',e=>{e.preventDefault();try{const raw=$('plugin-url').value.trim();const url=new URL(raw,location.origin);if(raw.startsWith('//'))throw Error('请输入明确地址或同源绝对路径。');const input={...pluginForm(),url:url.href};if(editingPlugin){prefs.plugins=editPluginByRef(prefs.plugins,editingPlugin,input);const saved=save();plugins();resetPluginForm(saved?'已保存修改，未向该地址发送请求。':'偏好未写入，设置仅本次有效。',saved?'success':'warning');}else{if(prefs.plugins.length>=12)throw Error('最多12个入口。');prefs.plugins.push(validatePlugin(input));const saved=save();plugins();resetPluginForm(saved?'入口已添加，尚未向该地址发送请求。':'偏好未写入，设置仅本次有效。',saved?'success':'warning');}}catch(err){pluginFeedback(err.message,'error');}});
for(const k of ['theme']){$(k).value=prefs[k];$(k).addEventListener('change',()=>{prefs[k]=$(k).value;appearance();save();});}
function applyPrecisionTheme(mode,commit=true){
  const selected=['light','dark','system'].includes(mode)?mode:'system';
  prefs.theme=selected;
  document.documentElement.dataset.theme=selected;
  document.querySelectorAll('[data-theme-choice]').forEach(button=>{
    button.setAttribute('aria-pressed',String(button.dataset.themeChoice===selected));
  });
  const legacy=$('theme');if(legacy)legacy.value=selected;
  if(commit)save();
}
document.addEventListener('click',event=>{
  const target=event.target.closest('[data-theme-choice]');
  if(!target)return;
  applyPrecisionTheme(target.dataset.themeChoice);
});
document.addEventListener('keydown',event=>{
 const control=event.target.closest('[data-theme-choice]');
 if(!control||!['ArrowLeft','ArrowRight','Home','End'].includes(event.key))return;
 event.preventDefault();
 const choices=[...control.parentElement.querySelectorAll('[data-theme-choice]')],current=choices.indexOf(control);
 const next=event.key==='Home'?0:event.key==='End'?choices.length-1:(current+(event.key==='ArrowLeft'?choices.length-1:1))%choices.length;
 choices[next].focus(); choices[next].click();
});
matchMedia('(prefers-color-scheme: dark)').addEventListener('change',()=>{
  if(prefs.theme==='system')applyPrecisionTheme('system',false);
});
let boardReceivedAt=0,lastBoardSample=null,wanTechnicalOpen=false;
async function bridge({signal}={}){const value=await shared.read('board',signal,lastBoardSample);boardReceivedAt=lastBoardSample=value.receivedAt;return value.packet;}
const read=createBridgeReader(bridge,{expectedCalls:9,now:()=>new Date(boardReceivedAt).toISOString()});
function paint(packet){
 lastDisplayPacket=packet;
 const details=$('overview-detail-content');details.replaceChildren();
 const model=createG4ViewModel(packet);renderG4Overview($('g4-overview'),{...model,cards:model.cards.filter(c=>c.id!=='system')});
 const sys=model.cards.find(card=>card.id==='resources')?.values,metrics=$('precision-system-fields');
 metrics.replaceChildren();
 for(const [name,value]of [['内存可用',sys?.memoryAvailableMiB],['系统负载',sys?.cpu]]){
  const display=value==null||String(value).startsWith('UNKNOWN')?'未知':String(value).replace(/（.*$/,'');
  const cell=node('div');cell.append(node('dt',name),node('dd',display));metrics.append(cell);
 }
 for(const article of $('g4-overview').querySelectorAll('.g4-card')){
  const section=node('section',undefined,'overview-module-detail');section.append(node('h3',article.querySelector('.g4-card-title').textContent));const extras=node('dl',undefined,'module-fields'),wanFields=node('dl',undefined,'module-fields');
  if(article.dataset.g4Card==='wan'){const raw=packet.results?.wan?.logicalState??'UNKNOWN';lastWanView=wanPresentation(raw,prefs.wan.name);const up=uplinkPresentation(packet.results?.uplink);article.querySelector('.g4-card-title').textContent=up.label;const badge=article.querySelector('.g4-card-state');badge.textContent=up.state;badge.dataset.state='UNKNOWN';article.append(node('p',up.explanation,'wan-explanation'));}
  for(const dt of [...article.querySelectorAll('.g4-card-fields dt')]){const dd=dt.nextElementSibling;if(dt.textContent==='状态'&&article.dataset.g4Card==='wan'){dt.remove();dd.remove();continue;}if(article.dataset.g4Card==='wan'&&['逻辑接口','配置设备','协议'].includes(dt.textContent)){(prefs.wan.showTechnical?wanFields:extras).append(dt,dd);continue;}if(['生产支持','Overlay','L3 状态','互联网可达性'].includes(dt.textContent)||article.dataset.g4Card==='wan'&&!prefs.wan.showTechnical&&['逻辑接口','配置设备','协议'].includes(dt.textContent)){extras.append(dt,dd);continue;}if(dt.textContent==='CPU / 系统负载'){dt.textContent='系统负载';dd.title=dd.textContent;dd.textContent=dd.textContent.replace(/（.*$/,'');}}
  for(const dd of article.querySelectorAll('dd'))dd.textContent=({'UNKNOWN':'未知','NOT_PROVEN':'未证实','NOT_TESTED':'未验证'}[dd.textContent]??dd.textContent);
  for(const dd of extras.querySelectorAll('dd'))dd.textContent=({'UNKNOWN':'未知','NOT_PROVEN':'未证实','NOT_TESTED':'未验证'}[dd.textContent]??dd.textContent);
  if(wanFields.children.length){const technical=node('details',undefined,'wan-technical');technical.open=wanTechnicalOpen;technical.append(node('summary','接口技术详情'),wanFields);technical.addEventListener('toggle',()=>{wanTechnicalOpen=technical.open;});article.append(technical);}if(article.dataset.g4Card==='wan'){extras.append(node('dt','原始状态'),node('dd',packet.results?.wan?.logicalState??'UNKNOWN'),node('dt','来源'),node('dd','OpenWrt只读桥接 · wan；默认路径另读内核主IPv4表'));}section.append(extras);
  const provenance=article.querySelector('.g4-card-source');if(provenance)section.append(provenance);
  const stamp=article.querySelector('.g4-card-captured');if(stamp){stamp.textContent=stamp.textContent.replace('采集时间','本机接收');section.append(stamp);}
  const badge=article.querySelector('.g4-card-state');if(badge?.dataset.state==='WAN_DOWN')badge.textContent=wanPresentation('WAN_DOWN',prefs.wan.name).state;if(badge?.dataset.state==='WAN_UP')badge.textContent=wanPresentation('WAN_UP',prefs.wan.name).state;details.append(section);
 }
}
function overviewMessage(message,kind){$('refresh-status').textContent=message;const local=$('overview-status');local.replaceChildren();local.dataset.state=kind;local.hidden=kind==='available'||document.documentElement.dataset.view!=='more';if(kind!=='available')local.append(document.createTextNode(message));}

let hasOverview=false;
const overview=createOverviewPoller({read,onResult(result){
 const loading=result.state==='loading';$('g4-overview').setAttribute('aria-busy',String(loading));
 document.querySelector('#overview-retry')?.remove();
 if(loading){if(!hasOverview){overviewMessage('加载中…','loading');paint({...errorPacket(),status:'loading',code:'LOADING'});}return;}
 if(result.state==='available'){
  const packet=result.packet;paint(packet);$('g4-overview').dataset.freshness='current';hasOverview=true;successful.overview=Date.parse(packet.capturedAtUTC);overviewMessage('最近成功接收：'+new Date(packet.capturedAtUTC).toLocaleTimeString('zh-CN',{hour12:false}),'available');
  const up=uplinkPresentation(packet.results.uplink);strip('WAN',up.state,up.condition);
 }else{
  if(result.retryMs&&hasOverview){overviewMessage('数据已过期 · '+label(result.code)+' · '+Math.ceil(result.retryMs/1000)+'秒后重试','stale');$('g4-overview').dataset.freshness='stale';for(const dd of $('precision-system-fields').querySelectorAll('dd'))dd.textContent='已过期';const old=$('status-strip').querySelector('[data-status-kind="WAN"] strong');strip('WAN',(old?.textContent??'未知').replace(/ · 已过期$/,'')+' · 已过期','stale');return;}
  const p=errorPacket(result.error);paint(p);hasOverview=false;successful.overview=0;
  const labels={PERMISSION:'权限不足',AUTH:'专用身份认证失败',DISABLED:'Lecco 已关闭',CLEANUP_FAILED:'会话清理失败',BUSY:'读取繁忙',TIMEOUT:'读取超时',SCHEMA:'响应格式异常',BRIDGE_UNAVAILABLE:'暂时无法读取'};
  overviewMessage((labels[result.code]??'读取失败')+(result.retryMs?` · ${Math.ceil(result.retryMs/1000)}秒后重新采样`:' · 自动刷新暂停'),'error');
  if(!result.retryMs){const retry=node('button','重试读取');retry.id='overview-retry';retry.type='button';retry.addEventListener('click',()=>{retry.remove();overview.refresh();});$('overview-status').append(retry);}
  strip('WAN','读取失败 / 未知','disconnected');
 }
}});

let freshnessTimer=null,pausedOverviewNotice=null;
const age=v=>v?Math.max(0,Math.floor((Date.now()-v)/1000))+'秒前':'等待采样';
function updateFreshness(id,key){
 if(key==='traffic'&&(chartPaused||trafficResuming))return;
 $(id).title='最后成功接收：'+age(successful[key]);
 let stamp=document.getElementById(id+'-age');if(!stamp){stamp=node('small',undefined,'sample-age');stamp.id=id+'-age';$(id).insertAdjacentElement('afterend',stamp);}
 stamp.textContent=age(successful[key]);
}
function tickFreshness(){
 const expiry=Math.min(lastCellularResult?.sourceSelection?.nextExpiryAt??Infinity,lastCellularResult?.bridgeThermal?.expiry??Infinity,
  lastCellularResult?.bridgeRelative?.expiry??Infinity);
 if(Date.now()>expiry)renderCellular(lastCellularResult);
 renderHomeClash();for(const [id,key]of [['clash-state','mihomo'],['traffic-state','traffic'],['signal-state','cellular']])updateFreshness(id,key);paintSignalBars();paintManagementEntries();statusDetails?.tick();if(lastPoints.length&&Date.now()-lastTrafficRenderAt>=1200)drawTraffic(lastPoints);
}
function stopClock(){if(freshnessTimer!==null)clearInterval(freshnessTimer);freshnessTimer=null;}
function startClock(){stopClock();tickFreshness();freshnessTimer=setInterval(tickFreshness,1000);}
function pause(){statusDetails?.settle();settingsCenter?.settle();if(!pausedOverviewNotice)pausedOverviewNotice={message:$('refresh-status').textContent,kind:$('overview-status').dataset.state??'loading'};stopClock();overview.pause();telemetry.pause();cellular.pause();reachability.pause();overviewMessage('页面隐藏 · 暂停绘制，设备保留有界历史','paused');}
function resume(){startClock();overview.resume();telemetry.resume();cellular.resume();reachability.resume();if(pausedOverviewNotice){const previous=pausedOverviewNotice;pausedOverviewNotice=null;overviewMessage(previous.kind==='loading'?'等待重新读取…':previous.message,previous.kind);}}
const visibility=()=>document.hidden?pause():resume();
document.addEventListener('visibilitychange',visibility);
window.addEventListener('pagehide',pause);window.addEventListener('pageshow',event=>{if(!document.hidden)resume();if(event.persisted&&document.documentElement.dataset.view==='settings/access')void managementAccess.enter();});
function applyPreferences(kind){appearance();if(kind==='reachability')reachability.setTargets(prefs.reachabilityTargets);renderHomeClash();if(lastDisplayPacket)paint(lastDisplayPacket);if(lastCellularResult)renderCellular(lastCellularResult);if(homeMihomo?.data&&!homeMihomo.error)renderProxyManager($('clash-content'),{...homeMihomo.data,snapshotEpoch:homeMihomo.sourceSample?.uptimeMs??homeMihomo.at},proxyClient,()=>telemetry.refresh(),homeMihomo.at,true,{groupLayout:prefs.proxyLayout});}
settingsCenter=createSettingsCenter($('settings-card'),{prefs,commit:save,onChange:applyPreferences});
if(!document.querySelector('.mobile-precision-theme')){
 const mobileTheme=node('div',undefined,'mobile-precision-theme precision-theme-control');
 mobileTheme.setAttribute('role','group');mobileTheme.setAttribute('aria-label','主题');
 for(const button of document.querySelectorAll('#precision-desktop-theme [data-theme-choice]'))mobileTheme.append(button.cloneNode(true));
 $('settings-card').prepend(mobileTheme);
}
let keyboardWidth=innerWidth,unobscuredHeight=innerHeight,keyboardFrame=0;
const keyboardState=()=>{
 const viewport=window.visualViewport;
 const active=document.activeElement?.matches('input:is([type=text],[type=search],[type=password],[type=email],[type=number],[type=url],[type=tel],:not([type])),textarea,[contenteditable=true]');
 if(Math.abs(innerWidth-keyboardWidth)>40){
  keyboardWidth=innerWidth;
  unobscuredHeight=innerHeight;
 }
 const unzoomed=!viewport||Math.abs(viewport.scale-1)<0.02;
 if(!active&&unzoomed)unobscuredHeight=Math.max(innerHeight,viewport?.height??0);
 const visibleHeight=viewport?.height??innerHeight;
 const open=active&&unzoomed&&Math.max(innerHeight,unobscuredHeight)-visibleHeight>105;
 document.documentElement.dataset.keyboard=open?'open':'closed';
 const command=document.activeElement;
 if(!open||!command?.matches('[data-at-command]')||keyboardFrame)return;
 keyboardFrame=requestAnimationFrame(()=>{
  keyboardFrame=0;
  if(document.activeElement!==command||document.documentElement.dataset.keyboard!=='open')return;
  const bounds=command.form?.getBoundingClientRect();
  if(!bounds?.height)return;
  const limit=(viewport?.offsetTop??0)+(viewport?.height??innerHeight)-12;
  if(bounds.bottom>limit)window.scrollBy(0,bounds.bottom-limit);
 });
};
window.visualViewport?.addEventListener('resize',keyboardState);
window.addEventListener('resize',keyboardState);
document.addEventListener('focusin',keyboardState);
document.addEventListener('focusout',()=>requestAnimationFrame(keyboardState));
appearance();unavailable();plugins();$('g4-module-notice').textContent='OpenWrt、Mihomo 与通信壳独立采集。';
if(isHttpDashboard){
 const banner=node('p','局域网只读 · ','state');
 banner.append(managementLink(document,'settings/access','转到 HTTPS 管理'));
 $('content').prepend(banner);
 $('settings-access-summary').textContent='需使用 HTTPS';
 $('settings-access').append(managementLink(document,'settings/access','在 HTTPS 中打开管理权限'));
 for(const [id,view] of [['clash-content','clash'],['precision-quality','quality'],['precision-events','events'],['precision-devices','devices'],['precision-usage-plan','usage-plan']]){
  $(id).append(managementLink(document,view));
 }
 const mihomo=$('status-strip').querySelector('a[href="#clash"]');
 if(mihomo){mihomo.href=managementHome+'#clash';const value=mihomo.querySelector('strong');if(value)value.textContent='HTTPS 查看';}
 const luciEntry=$('entries-card').querySelector('a[href="/cgi-bin/luci/"]');
 if(luciEntry)luciEntry.href=new URL('/cgi-bin/luci/',managementHome).href;
}
function uplinkStateDetail(){if(!$('g4-overview').dataset.freshness||$('g4-overview').dataset.freshness!=='current')return '当前上行状态 UNKNOWN · 尚未取得本轮有效数据。以下如有记录，仅为上次快照：\n'+uplinkDetailLines(lastDisplayPacket?.results?.uplink,prefs.wan.name,lastWanView?.state,boxReadStatus());return uplinkDetailLines(lastDisplayPacket?.results?.uplink,prefs.wan.name,lastWanView?.state,boxReadStatus());}
function boxReadStatus(){
 if(!lastCellularResult)return '未知';if(lastCellularResult.error)return '读取失败';const v=cellularViewState(lastCellularResult),source=v.sources.shell;
 return source?.state==='current'&&Date.now()-(source.at??0)<=45000?'原厂sysinfo可读取（不证明5G注册）':source?.state==='stale'||source?.state==='current'?'已过期 · 待重新读取':'读取失败或未知';
}
statusDetails=createStatusDetails({
 strip:$('status-strip'),panel:$('status-details'),controller:reachability,getSummary:kind=>{
  if(kind!=='WAN')return{title:kind};
  const fresh=$('g4-overview').dataset.freshness==='current';
  return{title:'上行连接',text:$('status-strip').querySelector('[data-status-kind="WAN"] strong')?.textContent,
   summary:fresh?'来自主 IPv4 路由表。互联网可达性单独检测。':'本轮上行数据尚不可用。技术详情中的历史快照仅供参考。',
   detail:uplinkStateDetail()};
 }
});

const navigation=attachNavigation({views:titles,defaultParent:parentView,render:route,content:$('content'),
 dismiss(){closeHomeMenu();statusDetails.dismiss();},
 capture(view){
  if(view==='clash')return proxyNavigationState($('clash-content'));
  if(view==='usage')return syncUsage.capture();
  return precision.captureNavigation?.(view);
 },
 restore(view,value){
  if(view==='clash')restoreProxyNavigationState($('clash-content'),value);
  if(view==='usage')syncUsage.restore(value);
  precision.restoreNavigation?.(view,value);
  precision.route(view);
 }
});
$('clash-content').addEventListener('lecco-management-access',()=>navigation.go('settings/access'));
drawTraffic([]);if(document.hidden)pause();else startClock();overview.start();telemetry.start();cellular.start();
if(document.hidden)document.addEventListener('visibilitychange',function startWhenVisible(){
 if(!document.hidden){document.removeEventListener('visibilitychange',startWhenVisible);void reachability.startOnFullLoad();}
});
else void reachability.startOnFullLoad();
