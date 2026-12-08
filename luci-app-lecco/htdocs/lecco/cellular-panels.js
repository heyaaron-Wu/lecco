import {sourceSnapshot,resolveAccessMode,recordDiagnostics,recordRenderKey,vendorReferenceRsrp,thermalDiagnostic,bridgeDiagnostic,bridgeThermalDiagnostic,formatThermalZones} from './cellular-diagnostics.js';
import {renderAdvancedTools} from './advanced-tools.js';
import {renderManualAt} from './manual-at.js';
import {cellularAttachmentLabel,cellularSourceDescription,resolveCellularSources} from './cellular-sources.js';
import {networkLabel} from './cellular-display.js';
const activeTabs = new WeakMap();
const renderedPanels = new WeakMap();
const retryResults = new WeakMap();

export function syncCellularRetry(container, result, refresh) {
  const existing = container.querySelector('[data-cellular-retry]');
  if (!result.blocked) {
    existing?.remove();
    return;
  }
  const button = existing ?? el(container.ownerDocument, 'button', '重试通信壳读取', {
    type: 'button', 'data-cellular-retry': '',
  });
  if (retryResults.get(button) !== result) button.disabled = false;
  retryResults.set(button, result);
  if (!existing) {
    button.addEventListener('click', () => {
      button.disabled = true;
      refresh();
    });
    container.append(button);
  }
}

// Patch only read-only overview content. Keep disclosure nodes and tab listeners
// mounted so a source poll cannot collapse details, discard focus or move scroll.
function patchOverview(current, next) {
  if (current.nodeType !== next.nodeType || current.nodeName !== next.nodeName) {
    current.replaceWith(next);
    return;
  }
  if (current.nodeType === 3) {
    if (current.data !== next.data) current.data = next.data;
    return;
  }
  if(current.classList?.contains('cellular-panel-record')&&(current.getAttribute('data-record-key')!==next.getAttribute('data-record-key')||next.hasAttribute('data-record-ambiguous'))){current.replaceWith(next);return;}
  const disclosure = current.tagName === 'DETAILS';
  for (const attribute of [...current.attributes]) {
    if (!(disclosure && attribute.name === 'open') && !next.hasAttribute(attribute.name)) current.removeAttribute(attribute.name);
  }
  for (const attribute of [...next.attributes]) {
    if (!(disclosure && attribute.name === 'open') && current.getAttribute(attribute.name) !== attribute.value) current.setAttribute(attribute.name, attribute.value);
  }
  const oldChildren = [...current.childNodes], newChildren = [...next.childNodes];
  for (let i = 0; i < Math.max(oldChildren.length, newChildren.length); i++) {
    if (!newChildren[i]) oldChildren[i].remove();
    else if (!oldChildren[i]) current.append(newChildren[i]);
    else patchOverview(oldChildren[i], newChildren[i]);
  }
}
const TAB_IDS = ['overview', 'device', 'diagnostics'];
const text = value => value === null || value === undefined ? '—' : String(value);

function el(doc, tag, value, attrs = {}) {
  const node = doc.createElement(tag);
  if (value !== undefined) node.textContent = text(value);
  for (const [key, val] of Object.entries(attrs)) {
    if (val !== undefined && val !== null) node.setAttribute(key, String(val));
  }
  return node;
}

function field(doc, label, value, attributes) {
  const row = el(doc, 'div', undefined, { class: 'cellular-panel-field', ...attributes });
  row.append(el(doc, 'dt', label), el(doc, 'dd', value));
  return row;
}

const summaryRadioLabels=new Set(['频段','频段原值','RSRP','RSRQ','SINR','ARFCN','PCI']);
const summaryRawSignalLabels=new Set(['RSRP','RSRQ','SINR']);
export function renderCellularSummaryFields(container, fields) {
 const doc=container.ownerDocument;
 let index=0;
 for(const {label,value} of fields){
  if(!summaryRadioLabels.has(label))continue;
  const title=label+(summaryRawSignalLabels.has(label)?' · 原值':'');
  const row=container.children[index++];
  if(!row){
   const created=el(doc,'div');
   created.append(el(doc,'dt',title),el(doc,'dd',value));
   container.append(created);
  }else{
   if(row.firstElementChild.textContent!==title)row.firstElementChild.textContent=title;
   if(row.lastElementChild.textContent!==value)row.lastElementChild.textContent=value;
  }
 }
 while(container.children.length>index)container.lastElementChild.remove();
}

function description(doc, title, body) {
  const section = el(doc, 'section', undefined, { class: 'cellular-panel-section' });
  section.append(el(doc, 'h4', title), el(doc, 'p', body));
  return section;
}

function overview(doc, packet, receivedAt, context = {}, displayPrefs = {}) {
 const panel=el(doc,'div',undefined,{role:'tabpanel',class:'cellular-panel',id:'cellular-panel-overview','aria-labelledby':'cellular-tab-overview'}),data=packet?.data??{},nsource=sourceSnapshot(packet,context,'network'),ssource=sourceSnapshot(packet,context,'shell'),network=nsource.value??{},shell=ssource.value??{};
 const selected=context.sourceSelection?.fields;
 const records=selected?selected.records.value??[]:Array.isArray(network.records)?network.records:[];
 const counts=new Map();const correspondence=r=>recordRenderKey({...r,index:null});for(const r of records){const key=correspondence(r);counts.set(key,(counts.get(key)??0)+1);}
 const rat=selected?selected.technology.value:network.technologyRaw;
 const attachment=selected?.attachment??resolveCellularSources(packet,{...context,at:context.at??context.now}).fields.attachment;
 const registration=cellularAttachmentLabel(attachment);
 const mode=resolveAccessMode({state:'available',technologyRaw:rat}).value==='LTE'?networkLabel(rat):'未取得';
 const reportedCell=selected?.servingNrArfcn;
 const serving=bridgeDiagnostic(packet,context);
 const networkFields=el(doc,'dl',undefined,{class:'cellular-panel-fields'});
 networkFields.append(field(doc,'设备所报制式',networkLabel(rat)),field(doc,'注册状态',registration),field(doc,'组网方式',mode),
  field(doc,'NR 服务小区频点',reportedCell?.state==='CURRENT'?reportedCell.value:reportedCell?friendlyStatus(reportedCell):'未取得'),
  field(doc,'服务小区 PCI',serving?.state==='CURRENT'&&Number.isInteger(serving.pci)?serving.pci:'未取得'));
 panel.append(el(doc,'h3','网络状态'),networkFields);
 panel.append(el(doc,'h3','信号参数'));const rows=el(doc,'div',undefined,{class:'cellular-panel-records'});if(nsource.state==='STALE')rows.setAttribute('data-state','stale');
 const referenceSource={managementUrl:packet?.managementUrl,shellVersion:shell.version,sourceUnit:data.units?.rsrp};
 for(const r of records){
  const reference=vendorReferenceRsrp(r.rsrpRaw,referenceSource);
  const item=el(doc,'article',undefined,{class:'cellular-panel-record','data-record-index':r.index,'data-record-key':recordRenderKey(r),'aria-label':'无线记录 '+text(r.index)}),rat=r.attribution==='EXPLICIT'?networkLabel(r.technologyRaw):r.attribution==='CONFLICT'?'制式信息冲突':'逐条制式未确认';
  if(counts.get(correspondence(r))>1)item.setAttribute('data-record-ambiguous','');
  item.append(el(doc,'strong','#'+text(r.index)+' · '+rat));const values=el(doc,'dl',undefined,{class:'cellular-signal-values'});values.append(field(doc,'Band · 原值',String(r.bandRaw??'—')+(recordDiagnostics(r).bandRecognized?'':' · 频段未确认')),field(doc,'RSRP · 设备原值',r.rsrpRaw),field(doc,'SINR · 原值',r.sinrRaw));item.append(values);
  const radio=el(doc,'details',undefined,{class:'cellular-radio-details cellular-record-radio'});if(displayPrefs.showRadioDetails)radio.setAttribute('open','');radio.append(el(doc,'summary','更多无线字段 · 记录 '+text(r.index)));const dl=el(doc,'dl',undefined,{class:'cellular-panel-fields'});dl.append(field(doc,'RSRQ · 原值',r.rsrqRaw),field(doc,'ARFCN · 原值',r.arfcnRaw),field(doc,'PCI · 原值',r.pciRaw));if(reference)dl.append(field(doc,'RSRP 厂商参考',reference.label+' · '+reference.percent+'%',{'data-cellular-reference':''}));radio.append(dl);item.append(radio);rows.append(item);
 }
 if(!records.length)rows.append(el(doc,'p',nsource.state==='CURRENT'?'设备本轮未上报无线记录。':friendlyStatus(nsource)));panel.append(rows);
 const terms=el(doc,'details',undefined,{class:'cellular-terms'});terms.append(el(doc,'summary','这些参数是什么意思？'),el(doc,'p','RSRP 为参考信号接收功率，RSRQ 为参考信号接收质量，SINR 为信号与干扰加噪声比。正式四格要求确认主服务小区、制式及 RSRP 单位。'),el(doc,'p','正式等级未知时，首页按原厂公式计算每条有效记录的参考百分比，取中位数（偶数条取较低的中间值）。极差或较差为一格，一般为两格，较好为三格，好为四格。持续两个新样本达到同一新档后更新柱数。这个汇总不代表主服务小区强度。'),el(doc,'p','ARFCN 为无线频点编号，PCI 为物理小区标识。列表保留原值，现有来源不足以确认逐条制式、服务小区归属或 SA/NSA。'));panel.append(terms);
 return panel;
}

function sourceDetails(doc, packet, receivedAt, context){
 const data=packet.data??{},ns=context.sources?.network,ss=context.sources?.shell,nsource=sourceSnapshot(packet,context,'network'),
  ssource=sourceSnapshot(packet,context,'shell'),network=nsource.value??{},shell=ssource.value??{};
 const selected=context.sourceSelection?.fields;
 const sources=el(doc,'details',undefined,{class:'cellular-source-details'});sources.append(el(doc,'summary','数据来源、更新时间与技术详情'));const info=el(doc,'dl',undefined,{class:'cellular-panel-fields'});
 if(selected)for(const [key,title]of [['technology','制式'],['attachment','注册状态'],['servingNrArfcn','NR 服务小区频点']]){
  const item=selected[key],updated=item.receivedAt===null?null:new Date(item.receivedAt).toLocaleTimeString('zh-CN',{hour12:false});
  const value=key==='servingNrArfcn'&&item.value!==null?String(item.value)+' · ':'';
  info.append(field(doc,title+'来源',value+cellularSourceDescription(item)+(updated?' · '+updated:'')));
 }
 for(const[name,title,route,source]of [['network','信号',':8080/api/get/network',ns],['shell','通信壳',':9527/api/sysinfo',ss]]){const timing=source?.sample??packet.sample?.[name];info.append(field(doc,title+'来源',route),field(doc,title+'状态',friendlyStatus(name==='network'?nsource:ssource)),field(doc,'最后有效接收',source?.at?new Date(source.at).toLocaleTimeString('zh-CN',{hour12:false}):receivedAt??'未提供'),field(doc,'路由器读取耗时',timing?timing.elapsedMs+' ms':'未提供'));}
 const thermal=thermalDiagnostic(packet,context);
 info.append(field(doc,'通信壳温区',thermal.value?formatThermalZones(thermal.value):friendlyStatus(thermal)));
 const shadow=context.bridgeThermal??bridgeThermalDiagnostic(packet,context);
 if(shadow){
  const zones=shadow.zones??{};
  const reading=Object.entries(zones).map(([name,zone])=> (zone.state==='CURRENT'?
   formatThermalZones({[name]:zone.value}):name+' · '+({UNAVAILABLE:'无数据',PERMISSION:'权限不足',SCHEMA:'响应无效',AMBIGUOUS:'温区标识重复',TIMEOUT:'超时'}[zone.state]??'不可用')));
  const detail=reading.length?reading.join('；')+' · '+new Date(shadow.measuredAt).toLocaleTimeString('zh-CN',{hour12:false}):
   shadow.state==='STALE'?'数据过期':'来源不可用';
  info.append(field(doc,'Bridge 温区 · 待实机对照',detail));
 }
 if(thermal.readElapsedMs!==null)info.append(field(doc,'温区读取耗时',thermal.readElapsedMs+' ms'));
 if(thermal.receivedAt>0)info.append(field(doc,'温区接收时间',new Date(thermal.receivedAt).toLocaleTimeString('zh-CN',{hour12:false})));
 info.append(field(doc,'自动刷新',context.blocked?'已暂停 · 需重试':context.partial?'等待恢复':data.bridge?'约 11 秒':'约 30 秒'));
 const advanced=el(doc,'details',undefined,{class:'cellular-raw-details'});
 advanced.append(el(doc,'summary','设备原始字段'),el(doc,'pre',JSON.stringify({network,shell,units:data.units??null},null,2)));
 sources.append(info,advanced);
 return sources;
}

function friendlyStatus(snapshot) {
  return ({CURRENT:'当前数据',STALE:'数据已过期',PERMISSION:'权限不足',UNAVAILABLE:'暂不可用',UNKNOWN:'未取得'}[snapshot?.state] ?? '未取得');
}

function formatUptime(seconds) {
  if (!Number.isFinite(seconds) || seconds < 0) return '未取得';
  const total = Math.floor(seconds), days = Math.floor(total / 86400), hours = Math.floor((total % 86400) / 3600), minutes = Math.floor((total % 3600) / 60);
  return days ? `${days}天 ${hours}小时` : hours ? `${hours}小时 ${minutes}分钟` : `${minutes}分钟`;
}

function devicePanel(doc, packet, context = {}) {
  const panel = el(doc, 'div', undefined, { role: 'tabpanel', class: 'cellular-panel', id: 'cellular-panel-device', 'aria-labelledby':'cellular-tab-device', hidden: '' });
  const shellSource = sourceSnapshot(packet, context, 'shell'), shell = shellSource.value ?? {};
  const cards = el(doc, 'div', undefined, { class: 'cellular-device-cards' });
  const summary = el(doc, 'div', undefined, { class: 'cellular-device-summary' });
  const memory = shell.memoryRaw ?? { total: shell.total_memory, free: shell.free_memory };
  summary.append(field(doc, '通信壳服务版本', shell.version ?? '未取得'), field(doc, '运行时间', formatUptime(shell.uptimeSeconds)), field(doc, '内存（原值，单位待核实）', memory?.total != null || memory?.free != null ? `总量 ${memory.total ?? '—'} / 空闲 ${memory.free ?? '—'}` : '未取得'));
  cards.append(summary);
  const thermal = thermalDiagnostic(packet, context), thermalValue = thermal.value ?? {};
  const thermalNames = ['soc-thmzone', 'nrcp-thmzone', 'pa5g-thmzone'];
  const thermalCards = el(doc, 'div', undefined, { class: 'cellular-device-thermal-grid' });
  for (const name of thermalNames) {
    const card = el(doc, 'section', undefined, { class: 'cellular-device-card' });
    const raw = thermalValue?.[name];
    card.append(el(doc, 'h4', name));
    card.append(el(doc, 'strong', thermal.state === 'CURRENT' && Number.isInteger(raw) ? `${(raw / 1000).toFixed(1)} °C` : friendlyStatus(thermal), { class: 'cellular-device-value' }));
    thermalCards.append(card);
  }
  cards.append(thermalCards);
  const unavailable = el(doc, 'details', undefined, { class: 'cellular-unavailable-fields' });
  unavailable.append(el(doc, 'summary', '尚未取得的设备字段'));
  const missing = el(doc, 'dl', undefined, { class: 'cellular-panel-fields' });
  for (const [label, value] of [['硬件型号', '未取得'], ['基带 / 模组型号', '未取得'], ['基带固件版本', '未取得'], ['CQI', '未取得'], ['链路速率', '未取得']]) missing.append(field(doc, label, value));
  unavailable.append(missing); cards.append(unavailable);
  panel.append(cards);
  return panel;
}

function diagnosticsPanel(doc, packet, receivedAt, context = {}) {
  const panel = el(doc, 'div', undefined, { role: 'tabpanel', class: 'cellular-panel', id: 'cellular-panel-diagnostics', 'aria-labelledby':'cellular-tab-diagnostics', hidden: '' });
  const cards = el(doc, 'div', undefined, { class: 'cellular-advanced-cards' });
  renderAdvancedTools(cards,packet,context);
  const atHost = el(doc, 'section', undefined, { class: 'cellular-manual-at', 'data-manual-at': '' });
  panel.append(atHost,cards,sourceDetails(doc,packet,receivedAt,context));
  renderManualAt(doc, atHost);
  return panel;
}

export function renderCellularPanels(container, packet, receivedAt, context = {}, displayPrefs = {}) {
  if (!container || typeof container.append !== 'function') return null;
  const doc = container.ownerDocument || globalThis.document;
  if (!doc || typeof doc.createElement !== 'function') return null;
  const active = TAB_IDS.includes(activeTabs.get(container)) ? activeTabs.get(container) : 'overview';
  activeTabs.set(container, active);
  const mounted = renderedPanels.get(container);
  if (mounted && mounted.root === container.children?.[0] && mounted.root.nodeType === 1) {
    const next = overview(doc, packet, receivedAt, context, displayPrefs);
    next.hidden = active !== 'overview';
    patchOverview(mounted.panels.overview, next);
    const nextDevice = devicePanel(doc, packet, context);
    nextDevice.hidden = active !== 'device';
    patchOverview(mounted.panels.device, nextDevice);
    renderAdvancedTools(mounted.panels.diagnostics.querySelector('.cellular-advanced-cards'),packet,context);
    patchOverview(mounted.panels.diagnostics.querySelector('.cellular-source-details'),sourceDetails(doc,packet,receivedAt,context));
    return mounted.root;
  }
  container.replaceChildren();
  const root = el(doc, 'section', undefined, { class: 'cellular-panels', 'aria-label': '蜂窝通信面板' });
  const tabs = el(doc, 'div', undefined, { role: 'tablist', class: 'cellular-tabs' });
  const labels = { overview: '网络概况', device: '设备信息', diagnostics: '诊断工具' };
  const panels = { overview: overview(doc, packet, receivedAt,context,displayPrefs), device: devicePanel(doc, packet, context), diagnostics: diagnosticsPanel(doc, packet, receivedAt, context) };
  const selectTab = id => {
    activeTabs.set(container, id);
    for (const tabId of TAB_IDS) {
      const selected = tabId === id;
      tabs.querySelector(`#cellular-tab-${tabId}`)?.setAttribute('aria-selected', String(selected));
      tabs.querySelector(`#cellular-tab-${tabId}`)?.setAttribute('tabindex', selected?'0':'-1');
      tabs.querySelector(`#cellular-tab-${tabId}`)?.toggleAttribute('data-active', selected);
      panels[tabId].hidden = !selected;
    }
  };
  for (const id of TAB_IDS) {
    panels[id].hidden = id !== active;
    const button = el(doc, 'button', labels[id], { type: 'button', role: 'tab', 'aria-controls': panels[id].id, 'aria-selected': String(id === active), tabindex:id===active?'0':'-1', id: `cellular-tab-${id}` });
    if (id === active) button.setAttribute('data-active', 'true');
    button.addEventListener('click', () => selectTab(id));
    button.addEventListener('keydown', event => {
      const index = TAB_IDS.indexOf(id);
      const next = event.key === 'ArrowRight' || event.key === 'ArrowDown' ? (index + 1) % TAB_IDS.length : event.key === 'ArrowLeft' || event.key === 'ArrowUp' ? (index - 1 + TAB_IDS.length) % TAB_IDS.length : event.key === 'Home' ? 0 : event.key === 'End' ? TAB_IDS.length - 1 : index;
      if (next !== index) { event.preventDefault?.(); selectTab(TAB_IDS[next]); tabs.querySelector(`#cellular-tab-${TAB_IDS[next]}`)?.focus?.(); }
    });
    tabs.append(button);
  }
  root.append(tabs, ...TAB_IDS.map(id => panels[id]));
  container.append(root);
  renderedPanels.set(container, { root, panels });
  return root;
}
