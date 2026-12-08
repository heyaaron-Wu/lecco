import {networkLabel,radioTechnology} from './cellular-display.js';
import {BRIDGE_TTL_MS,CELLULAR_HTTP_TTL_MS,cellularRegistrationLabel} from './cellular-sources.js';

// Derived only from the existing fixed GET projection. No transport or polling.
const plain=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const clean=v=>typeof v==='string'&&v.length>0&&v.length<=64&&!/[\u0000-\u001f\u007f]/.test(v);
const field=(value,state,source,path,at=null,note='')=>({value,state:state==='CURRENT'&&value===null?'UNKNOWN':state,source,path,receivedAt:at,note});
const thermalZoneNames=['soc-thmzone','nrcp-thmzone','pa5g-thmzone'];
const bridgeSource='OFONO_SYSTEM_BUS';
const bridgeRelativeSource='OFONO_NETWORK_REGISTRATION_STRENGTH';
const registeredStates=['registered','roaming'];
const bridgeRegistration=Object.freeze({
 registered:'已注册',roaming:'漫游',unregistered:'未注册',searching:'搜索中',denied:'注册被拒绝',unknown:'未知',
});
const bridgeErrors=new Set(['AUTH','BUSY','STALE','TIMEOUT','SCHEMA','UNAVAILABLE','SOURCE_CHANGED','TRANSPORT','INTERNAL','CONFIG']);
const bridgeCellErrors=new Set(['NOT_AVAILABLE','TIMEOUT','SCHEMA','UNAVAILABLE']);
const thermalZoneErrors=new Set(['UNAVAILABLE','PERMISSION','SCHEMA','AMBIGUOUS','TIMEOUT']);
function projectBridgeThermal(value){
 if(value?.state==='error')return {state:'error',code:value.code==='STALE'?'STALE':'SCHEMA'};
 if(value?.state!=='available'||!plain(value.zones)||value.source!=='LINUX_THERMAL_SYSFS'||value.unit!=='mC'||
    !Number.isInteger(value.ageMs)||value.ageMs<0||value.ageMs>CELLULAR_HTTP_TTL_MS)return {state:'error',code:'SCHEMA'};
 const zones={};
 for(const name of thermalZoneNames){
  const zone=Object.hasOwn(value.zones,name)?value.zones[name]:null;
  zones[name]=zone?.state==='CURRENT'&&Number.isInteger(zone.value)&&zone.value>=-40000&&zone.value<=150000?
   {state:'CURRENT',value:zone.value}:{state:thermalZoneErrors.has(zone?.state)?zone.state:'SCHEMA'};
 }
 return {state:'available',source:'LINUX_THERMAL_SYSFS',unit:'mC',ageMs:value.ageMs,zones};
}
export function projectBridgeView(value){
 if(value===undefined)return null;
 if(value?.state==='error')return {state:'error',code:bridgeErrors.has(value.code)?value.code:'SCHEMA'};
 if(value?.state!=='available'||value.source!==bridgeSource||!Number.isInteger(value.ageMs)||value.ageMs<0||value.ageMs>BRIDGE_TTL_MS||
    !Object.hasOwn(bridgeRegistration,value.registration)||!['NR','LTE','UMTS','GSM','UNKNOWN'].includes(value.technology))return {state:'error',code:'SCHEMA'};
 const out={state:'available',source:bridgeSource,ageMs:value.ageMs,registration:value.registration,technology:value.technology};
 if(value.thermal!==undefined)out.thermal=projectBridgeThermal(value.thermal);
 const relative=value.relativeSignal;
 if(registeredStates.includes(out.registration)&&relative?.source===bridgeRelativeSource&&relative.unit==='PERCENT'&&
    Number.isInteger(relative.value)&&relative.value>=0&&relative.value<=100)
  out.relativeSignal={source:bridgeRelativeSource,unit:'PERCENT',value:relative.value};
 const cell=value.servingCell;
 if(value.cellState==='CURRENT'&&registeredStates.includes(out.registration)&&out.technology==='NR'&&
    cell?.technology==='NR'&&Number.isInteger(cell.nrArfcn)&&cell.nrArfcn>=0&&cell.nrArfcn<=3279165){
  const servingCell={technology:'NR',nrArfcn:cell.nrArfcn};
  if(Number.isInteger(cell.pci)&&cell.pci>=0&&cell.pci<=1007)servingCell.pci=cell.pci;
  const raw={};
  for(const field of ['ssRsrp','ssRsrq','ssSinr']){
   const value=cell.signalRaw?.[field];
   if(Number.isInteger(value)&&value>=-2147483648&&value<=2147483647)raw[field]=value;
  }
  if(Object.keys(raw).length)servingCell.signalRaw=raw;
  return {...out,cellState:'CURRENT',servingCell};
 }
 return {...out,cellState:bridgeCellErrors.has(value.cellState)&&cell==null?value.cellState:'SCHEMA'};
}
// This percent is an independent diagnostic and never drives the signal bars.
export function bridgeRelativeSignalDiagnostic(packet,context={}){
 const bridge=packet?.data?.bridge;
 if(bridge?.state!=='available'||!bridge.relativeSignal)return null;
 if(context.bridgeStale||packet?.sample?.stale)return {state:'STALE'};
 const now=context.now??Date.now(),at=context.at-bridge.ageMs;
 if(!Number.isFinite(now)||!Number.isFinite(at)||at<=0||at>now)return {state:'UNAVAILABLE'};
 const expiry=at+BRIDGE_TTL_MS;
 return now>expiry?{state:'STALE'}:{state:'CURRENT',value:bridge.relativeSignal.value,expiry};
}
// The sysfs values are available for side-by-side verification only.
export function bridgeThermalDiagnostic(packet,context={}){
 const thermal=packet?.data?.bridge?.thermal;
 if(!thermal)return null;
 if(context.bridgeStale||packet?.sample?.stale)return {state:'STALE'};
 if(thermal.state!=='available')return {state:thermal.code==='STALE'?'STALE':'UNAVAILABLE'};
 const now=context.now??Date.now();
 const measuredAt=context.at-thermal.ageMs;
 if(!Number.isFinite(measuredAt)||measuredAt<=0||measuredAt>now)return {state:'UNAVAILABLE'};
 const expiry=measuredAt+CELLULAR_HTTP_TTL_MS;
 if(now>expiry)return {state:'STALE'};
 return {state:'CURRENT',measuredAt,expiry,zones:thermal.zones};
}
export function bridgeDiagnostic(packet,context={}){
 const selection=context.sourceSelection?.fields;
 if(selection){
  if(!packet?.data?.bridge)return null;
  const fields=Object.values(selection).filter(f=>f.source===bridgeSource&&f.state==='CURRENT');
  if(!fields.length){
   const field=selection.registration;
   return {state:field.state,code:field.reason};
  }
  const {technology,registration,servingNrArfcn}=selection;
  const measuredCell=packet.data.bridge.servingCell;
  const cell=servingNrArfcn.source===bridgeSource&&servingNrArfcn.state==='CURRENT'&&
    servingNrArfcn.value===measuredCell?.nrArfcn?measuredCell:null;
  return {state:'CURRENT',
   registration:registration.value===null?null:cellularRegistrationLabel(registration.value),
   technology:technology.source===bridgeSource?technology.value:null,
   cellState:servingNrArfcn.value===null?'NOT_AVAILABLE':'CURRENT',nrArfcn:servingNrArfcn.value,
   pci:cell?.pci,signalRaw:cell?.signalRaw,
   receivedAt:Math.min(...fields.map(f=>f.receivedAt))};
 }
 const data=projectBridgeView(packet?.data?.bridge);
 if(!data)return null;
 const now=context.now??Date.now(),at=context.at-data.ageMs;
 const error=data.code;
 if(error==='AUTH')return {state:'PERMISSION',code:error};
 if(error==='STALE'||context.bridgeStale||packet?.sample?.stale)return {state:'STALE',code:'STALE'};
 if(error)return {state:'UNAVAILABLE',code:error};
 if(!Number.isFinite(at)||at<=0||!Number.isFinite(now)||at>now)return {state:'UNKNOWN',code:'TIMING'};
 if(now-at>BRIDGE_TTL_MS)return {state:'STALE',code:'STALE'};
 return {state:'CURRENT',registration:bridgeRegistration[data.registration],technology:data.technology,
  cellState:data.cellState,nrArfcn:data.servingCell?.nrArfcn,pci:data.servingCell?.pci,signalRaw:data.servingCell?.signalRaw,
  receivedAt:at,expiresInMs:BRIDGE_TTL_MS-(now-at)};
}
export function projectThermalZones(value){
 if(!plain(value))return null;
 const zones={};
 for(const name of thermalZoneNames){
  const sample=Object.hasOwn(value,name)?value[name]:null;
  if(Number.isInteger(sample)&&sample>=-40000&&sample<=150000)zones[name]=sample;
 }
 return Object.keys(zones).length?zones:null;
}
export function thermalDiagnostic(packet,context={}){
 const chosen=context.sourceSelection?.fields.temperature;
 if(chosen)return {...field(chosen.value,chosen.state,'通信壳温区',':9527/api/sys/temp',chosen.receivedAt,
  '设备温区原名。尚未确认基带芯片结温。'),code:chosen.reason,readElapsedMs:packet?.sample?.thermal?.elapsedMs??null};
 const shell=sourceSnapshot(packet,context,'shell');
 const sample=packet?.sample,lag=sample?.thermal?Math.max(0,sample.uptimeMs-sample.thermal.uptimeMs):0;
 const now=context.now??Date.now(),at=shell.receivedAt===null?null:shell.receivedAt-lag;
 const expired=at!==null?(at>now||now-at>CELLULAR_HTTP_TTL_MS):(sample?.ageMs??0)+lag>CELLULAR_HTTP_TTL_MS;
 const code=shell.value?.thermalCode??shell.code;
 const zones=code?null:projectThermalZones(shell.value?.thermalZonesMilliC);
 const state=shell.state!=='CURRENT'?shell.state:
  code==='AUTH'||code==='PERMISSION'?'PERMISSION':code?'UNAVAILABLE':!zones?'UNKNOWN':expired?'STALE':'CURRENT';
 return {...field(state==='CURRENT'?zones:null,state,
  '通信壳温区',':9527/api/sys/temp',zones&&at>0&&at<=now?at:null,'设备温区原名。尚未确认基带芯片结温。'),code,
  readElapsedMs:sample?.thermal?.elapsedMs??null};
}
export function formatThermalZones(zones){
 return Object.entries(zones??{}).map(([name,raw])=>name+' '+(raw/1000).toFixed(1)+' °C').join(' · ');
}
export function sourceSnapshot(packet,context={},name){
 const explicit=Object.hasOwn(context.sources??{},name),s=context.sources?.[name],part=explicit?s?.value:packet?.data?.[name];
 const code=s?.code??part?.code??context.error?.code??context.error?.message??null;
 let state='UNKNOWN';
 if(code==='PERMISSION'||code==='AUTH')state='PERMISSION';
 else if(s?.state==='stale'||packet?.sample?.stale===true)state='STALE';
 else if(explicit&&s?.state==='error'||part?.state==='error'||context.error)state='UNAVAILABLE';
 else if(part?.state==='available'&&(!explicit||s?.state==='current'||s?.state==='available'))state='CURRENT';
 const at=Number.isFinite(s?.at)&&s.at>0?s.at:null;
 return {state,code,value:state==='CURRENT'?part:null,receivedAt:at,sample:s?.sample??packet?.sample?.[name]??null};
}
// Future explicit-mode contracts must be device/firmware/source/field bound.
// No such contract is shipped. "nr", band and signal cannot prove SA or NSA.
export function resolveAccessMode(network,contract=null,binding=null){
 if(!plain(network)||network.state!=='available')return{value:'UNKNOWN',evidence:'NO_CURRENT_SOURCE'};
 const raw=network.technologyRaw;
 if(radioTechnology(raw)?.thresholdFamily==='LTE')return{value:'LTE',evidence:'DEVICE_REPORTED_TECHNOLOGY',raw};
 if(!contract||contract.verified!==true||!clean(contract.device)||!clean(contract.firmware)||contract.source!=='network'||!clean(contract.field)||binding?.device!==contract.device||binding?.firmware!==contract.firmware||!plain(contract.values))return{value:'UNKNOWN',evidence:'EXPLICIT_MODE_CONTRACT_MISSING',raw:clean(raw)?raw:null};
 const explicit=network[contract.field];
 const mapped=typeof explicit==='string'&&Object.hasOwn(contract.values,explicit)?contract.values[explicit]:null;
 return ['SA','NSA','LTE'].includes(mapped)?{value:mapped,evidence:'VERIFIED_EXPLICIT_FIELD',raw:explicit,field:contract.field}:{value:'UNKNOWN',evidence:'EXPLICIT_MODE_UNKNOWN',raw:clean(explicit)?explicit:null};
}
export const technologyLabel=networkLabel;
export function recordDiagnostics(record){
 const r=plain(record)?record:{},explicit=r.attribution==='EXPLICIT',conflict=r.attribution==='CONFLICT';
 const band=r.bandRaw,validBand=(typeof band==='number'&&Number.isInteger(band)&&band>0&&band<=1024)||(typeof band==='string'&&/^[1-9]\d{0,3}$/.test(band)&&+band<=1024);
 return {index:r.index??null,rat:conflict?'CONFLICT':explicit?technologyLabel(r.technologyRaw):'UNKNOWN',ratSource:explicit?r.technologyField??null:null,cellRole:'UNKNOWN',bandRaw:band??null,bandLabel:validBand?'上报频段 '+band:'频段未知',bandRecognized:validBand,cellIdentity:'UNKNOWN',note:'仅为独立上报记录；序号、ARFCN和PCI不是完整小区身份，不能证明服务/邻区或双连接。'};
}
export function recordRenderKey(record){const r=record??{};return JSON.stringify([r.index??null,r.attribution??null,r.technologyRaw??null,r.technologyField??null,r.bandRaw??null,r.arfcnRaw??null,r.pciRaw??null]);}
export function advancedDiagnosticReport(packet,context={}){
 const n=sourceSnapshot(packet,context,'network'),s=sourceSnapshot(packet,context,'shell'),network=n.value,shell=s.value;
 const temperature=thermalDiagnostic(packet,context);
 const selected=context.sourceSelection?.fields;
 const missing=(source,path,note)=>field(null,'UNKNOWN',source,path,null,note);
 const shellField=(key,member,path,note)=>selected?field(selected[key].value,selected[key].state,selected[key].source,path,selected[key].receivedAt,note):
  field(shell?.[member]??null,s.state,'sysinfo',path,s.receivedAt,note);
 return {schema:'LECCO-CELLULAR-DIAGNOSTICS-1',sources:{network:n,shell:s},
  fields:{serviceVersion:shellField('serviceVersion','version','sys.ver','通信壳服务版本，不是基带固件'),
   serviceUptime:shellField('serviceUptime','uptimeSeconds','sys.uptime','秒 · 通信壳运行时间'),
   memoryRaw:shellField('memoryRaw','memoryRaw','sys.total_memory / sys.free_memory','单位未核实，不换算'),
   technology:selected?field(selected.technology.value,selected.technology.state,selected.technology.source,null,selected.technology.receivedAt,'设备报告，不指定逐记录制式'):
    field(network?.technologyRaw??null,n.state,'network','Data.Technology',n.receivedAt,'仅顶层设备报告，不指定逐记录制式'),
   hardwareModel:missing('未证明',null,'不能从OpenWrt主机型号或页面标题推测'),
   moduleModel:missing('未证明',null,'没有可信模组身份字段'),basebandFirmware:missing('未证明',null,'服务版本不能代替基带固件'),
   temperature,cqi:missing('未证明',null,'Qci不是CQI'),linkRate:missing('仅数值结构已确认','Data.Cgeqosrdp.DL / UL','语义和单位未核实，不作为链路速率或测速')},
  selected,accessMode:network?resolveAccessMode(network):{value:'UNKNOWN',evidence:n.state},
  records:(selected?selected.records.value:network?.records)?.map(recordDiagnostics)??[],
  at:{state:'EXTERNAL_DEPENDENCY_BLOCKED',enabled:false,source:'STATIC_ONLY POST :9527/api/at',note:'鉴权、命令许可和真实响应未确认；不发送AT'},
  capabilities:{moduleIdentity:'UNVERIFIED',basebandFirmware:'UNVERIFIED',saNsa:'UNVERIFIED',cellAssociation:'UNVERIFIED',temperature:temperature.state,cqi:'UNVERIFIED',linkRate:'UNVERIFIED'},controlOperations:false};
}

// Presentation only. Known source values and external capabilities are never
// inferred from one another; stale/error sources cannot fill current rows.
export function deviceCapabilitySummary(report){
 const obtained=[],missing=[];
 const labels={serviceVersion:'通信壳服务版本',serviceUptime:'通信壳运行时间',memoryRaw:'通信壳内存原值',technology:'设备报告制式',hardwareModel:'通信盒硬件型号',moduleModel:'基带 / 模组型号',basebandFirmware:'基带固件版本',temperature:'通信壳温区',cqi:'CQI',linkRate:'链路速率'};
 for(const [key,f]of Object.entries(report.fields)){
  const current=f.state==='CURRENT'&&f.value!==null;
  let display='';
  if(current)display=key==='temperature'?formatThermalZones(f.value):key==='serviceUptime'?`${f.value} 秒 · 设备报告`:key==='memoryRaw'?`总量 ${f.value.total} / 空闲 ${f.value.free} · 单位未核实`:key==='technology'?`${technologyLabel(f.value)} · 设备报告`:String(f.value);
  (current?obtained:missing).push({key,label:labels[key],state:f.state,display,value:current?f.value:null,note:f.note,source:f.source,path:f.path,receivedAt:f.receivedAt});
 }
 const n=report.sources.network,recordsState=report.selected?.records.state??n.state;
 (recordsState==='CURRENT'?obtained:missing).push({key:'records',label:'无线记录',state:recordsState,display:`${report.records.length} 条上报记录`,value:recordsState==='CURRENT'?report.records.length:null,note:'仅为上报记录数量，不是已确认小区数量'});
 const mode=report.accessMode.value,known=['SA','NSA','LTE'].includes(mode)&&n.state==='CURRENT';
 (known?obtained:missing).push({key:'accessMode',label:'设备报告组网方式',state:known?'CURRENT':'UNKNOWN',value:known?mode:null,display:known?(mode==='LTE'?'4G LTE · 设备报告':mode+' · 已核验明确字段'):'',note:'未取得明确组网字段；不根据NR、频段或信号推断SA/NSA'});
 const registration=report.selected?.registration,cell=report.selected?.servingNrArfcn;
 if(registration?.state!=='CURRENT')missing.push({key:'registration',label:'网络注册状态',state:registration?.state??'UNKNOWN',value:null,note:'原厂 HTTP 暂无等价字段'});
 if(cell?.state!=='CURRENT')missing.push({key:'cellAssociation',label:'NR 服务小区频点',state:cell?.state??'UNKNOWN',value:null,note:'原厂无线记录未确认服务小区归属'});
 return{schema:'LECCO-DEVICE-CAPABILITY-SUMMARY-1',obtained,missing,atEnabled:false,controlOperations:false};
}

// Original index.js SHA-256 20b0af33d997620db915e74610b320ee3198ff6a9c2954f11232cc41e69b1003.
// This recreates the shipped display algorithm per record for the observed
// shell profile only. It carries no measurement unit or serving-cell claim.
export function vendorReferenceRsrp(raw,{managementUrl,shellVersion,sourceUnit}={}){
 if(managementUrl!=='http://192.168.66.1:9527/'||typeof shellVersion!=='string'||shellVersion.trim()!=='2024-10-24 12:09 [sms only]'||
    sourceUnit!=='VENDOR_UI_DBM_UNCALIBRATED')return null;
 if(typeof raw!=='number'&&(typeof raw!=='string'||!/^-[0-9]{1,3}(?:\.[0-9]+)?$/.test(raw.trim())))return null;
 const value=Number(raw);
 if(!Number.isFinite(value)||value< -200||value> -1)return null;
 const integer=Math.trunc(value),percent=Math.max(0,Math.min(100,Math.round((integer+120)*2)));
 const label=percent>80?'好':percent>60?'较好':percent>=40?'一般':percent>=20?'较差':'极差';
 return {state:'VENDOR_REFERENCE',percent,label};
}

export function vendorReferenceRange(records, context){
 let minimum=null,maximum=null,count=0;
 for(const row of records){
  const grade=vendorReferenceRsrp(row.rsrpRaw,context);
  if(!grade)continue;
  if(!minimum||grade.percent<minimum.percent)minimum=grade;
  if(!maximum||grade.percent>maximum.percent)maximum=grade;
  count++;
 }
 if(!count)return null;
 const range=minimum.label===maximum.label?minimum.label:`${minimum.label}至${maximum.label}`;
 return {range,count,total:records.length};
}
