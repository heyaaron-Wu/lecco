import {advancedDiagnosticReport,bridgeDiagnostic,bridgeRelativeSignalDiagnostic,deviceCapabilitySummary} from './cellular-diagnostics.js';
const mounted=new WeakMap();
const sourceLabels={CURRENT:'当前数据',UNKNOWN:'未取得',STALE:'数据过期',UNAVAILABLE:'读取失败',PERMISSION:'权限不足'};
export function renderAdvancedTools(container,packet,context={}){
 const diagnostics=advancedDiagnosticReport(packet,context),summary=deviceCapabilitySummary(diagnostics),doc=container.ownerDocument;
 let m=mounted.get(container);
 if(!m){
  const el=(tag,text,cls)=>{const n=doc.createElement(tag);if(text!==undefined)n.textContent=text;if(cls)n.className=cls;return n;};
  const root=el('div',undefined,'cellular-tools-grid'),diag=el('section',undefined,'cellular-tool-card baseband-readonly');
  diag.append(el('h3','数据源状态'));
  const obtained=el('section',undefined,'capability-obtained'),obtainedTitle=el('h4','已取得'),obtainedEmpty=el('p','暂无当前有效数据','setting-help'),obtainedFields=el('dl',undefined,'cellular-panel-fields'),rows={};
  for(const key of ['serviceVersion','serviceUptime','memoryRaw','technology','records','accessMode','temperature']){
   const row=el('div',undefined,'cellular-panel-field'),label=el('dt'),value=el('dd');row.dataset.capability=key;row.append(label,value);rows[key]={row,label,value};obtainedFields.append(row);
  }
  obtained.append(obtainedTitle,obtainedEmpty,obtainedFields);
  const missing=el('section',undefined,'capability-missing'),missingTitle=el('h4','未取得'),missingList=el('dl',undefined,'capability-compact-list'),missingRows={};
  for(const key of ['serviceVersion','serviceUptime','memoryRaw','technology','records','accessMode','hardwareModel','moduleModel','basebandFirmware','registration','cellAssociation','temperature','cqi','linkRate']){
   const row=el('div'),label=el('dt'),value=el('dd');row.dataset.missingCapability=key;row.append(label,value);missingRows[key]={row,label,value};missingList.append(row);
  }
  const details=el('details',undefined,'capability-contract-details'),notes=el('ul');details.append(el('summary','字段来源与能力边界'),notes);
  for(const text of ['服务版本不等于基带固件；运行时间只表示通信壳服务运行秒数。','内存保留原值，单位未核实，不换算容量。','顶层5G NR不代表SA/NSA，也不指定每条记录制式。','ARFCN与PCI不是完整小区身份；不能推断服务小区、邻区或双连接。','通信壳温区以设备原名和摄氏度展示，基带芯片结温尚未确认。','Qci不等于CQI，DL/UL不等于已确认链路速率。'])notes.append(el('li',text));
  missing.append(missingTitle,missingList,details);
  const dependencies=el('section',undefined,'capability-dependencies'),sources=el('p',undefined,'capability-sources');sources.setAttribute('role','status');sources.setAttribute('aria-live','polite');
  dependencies.append(sources);
  const bridge=el('section',undefined,'capability-dependencies'),bridgeStatus=el('p'),bridgeRelative=el('p'),nrRaw=el('p');
  bridgeRelative.dataset.bridgeRelativeSignal='';
  nrRaw.dataset.bridgeNrRaw='';
  nrRaw.hidden=true;
  bridgeStatus.setAttribute('aria-live','polite');
  bridge.append(el('h4','oFono 只读遥测'),bridgeStatus,bridgeRelative,nrRaw);
  const capabilities=el('details',undefined,'cellular-capability-details');
  capabilities.append(el('summary','查看字段可用性'),obtained,missing);
  diag.append(dependencies,bridge,capabilities);
  root.append(diag);container.append(root);m={root,rows,missingRows,obtainedTitle,obtainedEmpty,missingTitle,sources,bridge,bridgeStatus,bridgeRelative,nrRaw};mounted.set(container,m);
 }
 const set=(node,text)=>{if(node.textContent!==text)node.textContent=text;};
 const showBridge=()=>{
  const report=bridgeDiagnostic(packet,context);
  const raw=report?.signalRaw;
  m.nrRaw.hidden=!raw;
  const metrics=raw?Object.entries({ssRsrp:'SS-RSRP',ssRsrq:'SS-RSRQ',ssSinr:'SS-SINR'})
   .filter(([key])=>Number.isInteger(raw[key])).map(([key,name])=>`${name} ${raw[key]}`):[];
  set(m.nrRaw,metrics.length?`oFono NR 原值 · ${metrics.join(' / ')} · 单位未核实`:'');
  m.bridge.hidden=!report;
  if(!report)return;
  if(report.state!=='CURRENT'){set(m.bridgeStatus,sourceLabels[report.state]??'未知');return;}
  const cell=report.cellState==='CURRENT'?'服务小区 NRARFCN '+report.nrArfcn:'服务小区未取得';
  const pci=report.pci===undefined?null:'PCI '+report.pci;
  set(m.bridgeStatus,[report.registration,report.technology==='UNKNOWN'?'制式未知':report.technology,cell,pci,
   new Date(report.receivedAt).toLocaleTimeString('zh-CN',{hour12:false})].filter(Boolean).join(' · '));
  return report.expiresInMs;
 };
 clearTimeout(m.bridgeExpiry);
 const expiresIn=showBridge();
 const relative=context.bridgeRelative??bridgeRelativeSignalDiagnostic(packet,context);
 m.bridgeRelative.hidden=!relative;
 set(m.bridgeRelative,relative?`相对信号 · ${relative.state==='CURRENT'?relative.value+'%（oFono 上报）':sourceLabels[relative.state]}`:'');
 if(expiresIn!==undefined)m.bridgeExpiry=setTimeout(()=>{
  if(m.bridge.isConnected){set(m.bridgeStatus,sourceLabels.STALE);m.nrRaw.hidden=true;set(m.nrRaw,'');}
 },expiresIn+1);
 for(const [key,r] of Object.entries(m.rows)){
  const f=summary.obtained.find(v=>v.key===key);r.row.hidden=!f;
  set(r.label,f?.label??'');set(r.value,f?.display??'');
 }
 for(const [key,r] of Object.entries(m.missingRows)){
  const f=summary.missing.find(v=>v.key===key);r.row.hidden=!f;
  set(r.label,f?f.label:'');set(r.value,f?`${sourceLabels[f.state]??'未取得'} · ${f.note}`:'');
 }
 set(m.obtainedTitle,`已取得 · ${summary.obtained.length}项`);m.obtainedEmpty.hidden=summary.obtained.length>0;
 set(m.missingTitle,`未取得 · ${summary.missing.length}项`);
 set(m.sources,Object.entries(diagnostics.sources).map(([name,v])=>`${name==='network'?'原厂网络接口':'通信壳信息'}：${sourceLabels[v.state]??'未知'}${v.receivedAt?' · '+new Date(v.receivedAt).toLocaleTimeString('zh-CN',{hour12:false}):''}`).join('；'));
 m.root.dataset.sourceState=Object.values(diagnostics.sources).some(v=>v.state==='STALE')?'stale':Object.values(diagnostics.sources).every(v=>v.state==='CURRENT')?'current':'unavailable';
 return m.root;
}
