import {buildPreferenceTransfer,parsePreferenceTransfer} from './preference-transfer.js';
import {normalizePreferences} from './registry.js';
import {AT_COMMANDS,terminalCommand} from './at-commands.js';
import {AT_WORKSPACE_KEY,AT_CUSTOM_KEY,readTerminalWorkspace,encodeTerminalWorkspace} from './manual-at.js';
import {LAN_KEY,buildLanDeviceTransfer,parseLanDeviceTransfer,readLanAnnotations} from './lan-devices.js';
import {downloadReport} from './report-download.js';
import {managementLink} from './access-mode.js';

const FORMAT='LECCO-MAINTENANCE-BACKUP-1', MAX_FILE=2*1024*1024;
const browserSections={display:'显示偏好',preferences:'浏览器偏好与快捷入口',annotations:'设备备注',favorites:'AT 收藏'};
const serverSections={traffic:'套餐与统计锚点',ledger:'已落盘流量账本',history:'信号及事件历史',
 eventArchive:'事件归档',qualityHistory:'网络质量历史'};
const names={...browserSections,...serverSections};
const obj=v=>v!=null&&typeof v==='object'&&!Array.isArray(v);
const equal=(a,b)=>{
 if(Object.is(a,b))return true;
 if(Array.isArray(a)&&Array.isArray(b))return a.length===b.length&&a.every((x,i)=>equal(x,b[i]));
 return obj(a)&&obj(b)&&Object.keys(a).length===Object.keys(b).length&&Object.keys(a).every(k=>Object.hasOwn(b,k)&&equal(a[k],b[k]));
};
const exact=(v,fields)=>obj(v)&&fields.length===Object.keys(v).length&&fields.every(k=>Object.hasOwn(v,k));
const safeText=(v,max)=>typeof v==='string'&&v.length<=max&&!/[\u0000-\u001f\u007f]/.test(v);
const bytes=v=>typeof v==='string'&&/^(0|[1-9]\d{0,29})$/.test(v);
const limit=(n,min,max)=>Number.isInteger(n)&&n>=min&&n<=max;

export function validateFavorites(items){
 if(!Array.isArray(items)||items.length>Object.keys(AT_COMMANDS).length)throw Error('SCHEMA');
 const used=new Set();
 return items.map(r=>{
  if(!exact(r,['id','label'])||!Object.hasOwn(AT_COMMANDS,r.id)||used.has(r.id)||!safeText(r.label,48))throw Error('SCHEMA');
  used.add(r.id);return {id:r.id,label:r.label};
 });
}
function parseATFavorites(value){
 if(Array.isArray(value))return validateFavorites(value);
 if(!exact(value,['version','items'])||value.version!==2||!Array.isArray(value.items)||value.items.length>40)throw Error('SCHEMA');
 const used=new Set();
 return value.items.map(row=>{
  if(!exact(row,['command','label','category'])||!safeText(row.label,48)||!safeText(row.category,24))throw Error('SCHEMA');
  const parsed=terminalCommand(row.command);
  if(!parsed.remember||parsed.command!==row.command||used.has(parsed.command))throw Error('SCHEMA');
  used.add(parsed.command);
  return {...row,id:parsed.id};
 });
}
function atStorageSnapshot(storage){
 const previous=[AT_WORKSPACE_KEY,AT_CUSTOM_KEY].map(key=>storage.getItem(key));
 if(previous[0]!==null){
  const legacy=JSON.parse(previous[0]);
  if(!exact(legacy,['version','favorites','history'])||legacy.version!==1||
   !Array.isArray(legacy.history)||legacy.history.length>40||legacy.history.some(id=>!Object.hasOwn(AT_COMMANDS,id)))throw Error('SCHEMA');
  validateFavorites(legacy.favorites);
 }
 if(previous[1]!==null){
  const custom=JSON.parse(previous[1]);
  if(!obj(custom)||custom.version!==1||
   Object.keys(custom).some(key=>!['version','favorites','categories','history','order'].includes(key))||
   ['favorites','history','order'].some(key=>Object.hasOwn(custom,key)&&(!Array.isArray(custom[key])||custom[key].length>40))||
   (Object.hasOwn(custom,'categories')&&(!obj(custom.categories)||Object.entries(custom.categories)
    .some(([key,value])=>!Object.hasOwn(AT_COMMANDS,key)||!safeText(value,24)))))throw Error('SCHEMA');
  if(custom.favorites)parseATFavorites({version:2,items:custom.favorites.map(row=>{
   if(!obj(row)||Object.keys(row).some(key=>!['command','label','category','id'].includes(key))||row.id!=null)throw Error('SCHEMA');
   return {command:row.command,label:row.label,category:row.category};
  })});
  for(const values of [custom.history,custom.order])
   if(values?.some(command=>!terminalCommand(command).remember))throw Error('SCHEMA');
 }
 const workspace=readTerminalWorkspace(storage);
 if(!workspace.writable)throw Error('SCHEMA');
 return {previous,workspace};
}
export function exportATFavorites(storage){
 const {workspace}=atStorageSnapshot(storage);
 if(workspace.favorites.every(row=>row.id&&!row.category))return workspace.favorites.map(({id,label})=>({id,label}));
 const value={version:2,items:workspace.favorites.map(({command,label,category})=>({command,label,category}))};
 parseATFavorites(value);
 return value;
}
export function restoreATFavorites(storage,value){
 const legacy=Array.isArray(value),rows=parseATFavorites(value);
 const {previous,workspace}=atStorageSnapshot(storage);
 const current=new Map(workspace.favorites.map(row=>[row.command,row]));
 const incoming=new Map();
 for(const row of rows){
  const command=legacy?AT_COMMANDS[row.id]:row.command, old=current.get(command);
  if(old&&(old.label!==row.label||(!legacy&&old.category!==row.category)))throw Error('CONFLICT');
  incoming.set(command,old??{command,id:row.id,label:row.label,category:row.category??''});
 }
 const favorites=[...(legacy?new Map([...current,...incoming]):new Map([...incoming,...current])).values()];
 if(favorites.length>40)throw Error('CONFLICT');
 const keys=[AT_WORKSPACE_KEY,AT_CUSTOM_KEY], next=encodeTerminalWorkspace({favorites,history:workspace.history})
  .map((encoded,i)=>{
   const stored=previous[i]===null?null:JSON.parse(previous[i]);
   if(!stored)return encoded;
   const value=JSON.parse(encoded);
   if(Object.hasOwn(stored,'history'))value.history=stored.history;
   return JSON.stringify(value);
  });
 if(next[0].length>8192||next[1].length>16384)throw Error('SIZE');
 if(keys.some((key,i)=>storage.getItem(key)!==previous[i]))throw Error('CONFLICT');
 const written=[];
 try{
  keys.forEach((key,i)=>{
   if(next[i]!==previous[i]){
    if(storage.getItem(key)!==previous[i])throw Error('CONFLICT');
    storage.setItem(key,next[i]);written.push(i);
   }
  });
 }catch(err){
  try{
   for(const i of written.reverse())if(storage.getItem(keys[i])===next[i]){
    if(previous[i]===null)storage.removeItem(keys[i]);else storage.setItem(keys[i],previous[i]);
   }
  }catch{throw Error('STORAGE');}
  throw err;
 }
}

function browserPreferences(value){
 return normalizePreferences(value);
}
function plan(value){
 if(value===null)return null;
 if(!obj(value)||typeof value.enabled!=='boolean'||!bytes(value.quota)||value.quota==='0'||value.quota.length>19||
  !['GB','GiB'].includes(value.unit)||!limit(value.day,1,31)||!limit(value.threshold,1,100)||typeof value.showHome!=='boolean')throw Error('SCHEMA');
 return {enabled:value.enabled,quota:value.quota,unit:value.unit,day:value.day,threshold:value.threshold,showHome:value.showHome};
}
function archiveSection(key,item){
 if(!exact(item,['section','version','restoreMode','value','exportedAt'])||item.section!==key||
   item.version!==1||item.restoreMode!==(key==='traffic'?'SETTINGS':'OFFLINE')||!limit(item.exportedAt,1704067200,4102444800))throw Error('SCHEMA');
 if(item.value===null)return key==='traffic'?null:item;
 if(key==='traffic'){
  if(!exact(item.value,['version','revision','reset','plan'])||item.value.version!==1||!limit(item.value.revision,0,2147483647))throw Error('SCHEMA');
  plan(item.value.plan);
 }else if(key==='ledger'){
  const v=item.value;
  if(!exact(v,['checkpoint','sequence','savedAt','gaps'])||typeof v.checkpoint!=='string'||v.checkpoint.length>393216||
   !/^[a-f0-9]{8}\n\{/.test(v.checkpoint)||!limit(v.sequence,1,2147483647)||!limit(v.gaps,0,2147483647))throw Error('SCHEMA');
 }else if(key==='history'){
  const v=item.value;
  if(!exact(v,['version','events','radio','serving'])||v.version!==1||!Array.isArray(v.events)||v.events.length>180||
   !Array.isArray(v.radio)||v.radio.length>320||!Array.isArray(v.serving)||v.serving.length>96)throw Error('SCHEMA');
 }else if(!Array.isArray(item.value)||item.value.length>(key==='eventArchive'?180:1440))throw Error('SCHEMA');
 return item;
}
export function parseMaintenanceBackup(text){
 if(typeof text!=='string'||text.length>MAX_FILE)throw Error('SIZE');
 const v=JSON.parse(text);
 if(!exact(v,['format','version','createdAt','sections'])||v.format!==FORMAT||v.version!==1||
  !limit(v.createdAt,1704067200,4102444800)||!obj(v.sections)||Object.keys(v.sections).length===0)throw Error('SCHEMA');
 for(const [key,item] of Object.entries(v.sections)){
  if(!Object.hasOwn(names,key))throw Error('SCHEMA');
  if(key==='display')parsePreferenceTransfer(JSON.stringify(item));
  else if(key==='preferences'){if(!obj(item)||!equal(item,browserPreferences(item)))throw Error('SCHEMA');}
  else if(key==='annotations')parseLanDeviceTransfer(JSON.stringify(item));
  else if(key==='favorites')parseATFavorites(item);
  else if(!archiveSection(key,item))throw Error('SCHEMA');
 }
 return v;
}
function mergeImported(current,other){
 const merged={...current};
 for(const [key,value] of Object.entries(other)){
  if(Object.hasOwn(current,key)&&!equal(current[key],value))throw Error('CONFLICT');
  merged[key]=value;
 }
 return merged;
}
function describe(section,value){
 if(section==='display')return '主题、首页、蜂窝和 WAN 显示设置';
 if(section==='preferences')return '浏览器偏好 · '+value.plugins.length+' 个快捷入口';
 if(section==='annotations')return Object.keys(value.items).length+' 条备注，冲突时保留目标数据';
 if(section==='favorites')return (Array.isArray(value)?value.length:value.items.length)+' 条收藏，保留现有历史';
 if(section==='traffic')return value.value?.plan?'套餐 · '+(value.value.plan.enabled?'启用':'停用')+' · '+value.value.plan.unit:'无套餐配置';
 if(section==='ledger')return value.value?'已落盘账本 #'+value.value.sequence+' · '+value.value.gaps+' 条缺口':'无账本快照';
 if(section==='history')return value.value?value.value.radio.length+' 条信号观测 · '+value.value.events.length+' 条事件':'无历史';
 return (value.value?.length??0)+' 条记录';
}
const errorMessage=code=>({PERMISSION:'需要 HTTPS 管理授权。',CONFLICT:'检测到冲突，未写入。请重新读取目标数据。',
 STORAGE:'路由器存储读取失败。',SIZE:'文件超出大小限制。',SCHEMA:'备份格式或字段不兼容。',BUSY:'另一个操作正在运行。'})[code]??'未能完成。请检查备份文件或浏览器存储。';

export function attachMaintenanceBackup(host,{store,readOnly,request}){
 const doc=host.ownerDocument,win=doc.defaultView;
 const el=(tag,label)=>Object.assign(doc.createElement(tag),label==null?{}:{textContent:label});
 const status=el('p');status.setAttribute('role','status');
 const tree=el('div');tree.className='maintenance-backup-scopes';tree.setAttribute('data-backup-ui','v2');
 const original=el('div');original.className='maintenance-backup-selection';
 const selectionHeading=el('div');selectionHeading.className='maintenance-backup-selection-head';
 const selectionTitle=el('h2','导出备份');selectionTitle.className='maintenance-backup-section-title';
 const selectionSummary=el('span','未选择');selectionSummary.className='maintenance-backup-selection-summary';selectionSummary.setAttribute('aria-live','polite');
 selectionHeading.append(selectionTitle,selectionSummary);original.append(selectionHeading);
 const sectionIds=readOnly?['display']:[...Object.keys(browserSections),...Object.keys(serverSections)];
 const selection=new Map(),groupSelections=[];
 const groups=[
  ['个性化设置',['display','preferences','annotations','favorites']],
  ['流量与套餐',['traffic']],
  ['历史记录',['ledger','history','eventArchive','qualityHistory']]
 ];
 for(const [groupName,keys] of groups){
  const group=el('details');group.className='maintenance-backup-group';
  const heading=el('summary');heading.className='maintenance-backup-group-head';
  const title=el('span',groupName);title.className='maintenance-backup-group-title';
  const count=el('span');count.className='maintenance-backup-group-count';
  heading.append(title,count);group.append(heading);
  const options=el('div');options.className='maintenance-backup-options';
  const controls=[];
  for(const key of keys){
   if(!sectionIds.includes(key))continue;
   const input=el('input');input.type='checkbox';input.checked=key==='display';input.id='backup-section-'+key;input.name='backup-section';input.value=key;
   const wrap=el('label');wrap.className='maintenance-backup-option';wrap.htmlFor=input.id;
   const mark=el('span');mark.className='maintenance-backup-check';mark.setAttribute('aria-hidden','true');
   const text=el('span');text.className='maintenance-backup-option-text';text.append(el('strong',names[key]));
   wrap.append(input,mark,text);options.append(wrap);selection.set(key,input);controls.push(input);
  }
  if(!controls.length)continue;
  groupSelections.push({count,controls});
  group.append(options);original.append(group);
 }
 const exportBtn=el('button','导出所选数据');exportBtn.type='button';
 exportBtn.className='precision-button precision-button-primary';
 const checkAll=el('button','全选');checkAll.type='button';checkAll.className='precision-button precision-button-quiet';checkAll.onclick=()=>{selection.forEach(v=>{v.checked=true;});updateSummary();};
 const clearAll=el('button','清空');clearAll.type='button';clearAll.className='precision-button precision-button-quiet';clearAll.onclick=()=>{selection.forEach(v=>{v.checked=false;});updateSummary();};
 const controls=el('div');controls.className='maintenance-backup-actions';controls.append(checkAll,clearAll,exportBtn);
 const file=el('input');file.type='file';file.accept='.json,application/json';
 file.id='backup-import-file';file.className='maintenance-backup-file-input';
 const importPanel=el('section');importPanel.className='maintenance-backup-import';
 const importTitle=el('h2','从备份恢复');importTitle.className='maintenance-backup-section-title';
 const importCopy=el('p','先选择文件进行校验和预览，再逐项恢复。不会自动写入。');importCopy.className='maintenance-backup-import-copy';
 const fileLabel=el('label');fileLabel.className='maintenance-backup-file-picker';fileLabel.htmlFor='backup-import-file';
 const fileButton=el('span','选择备份文件');fileButton.className='precision-button precision-button-quiet';
 const fileName=el('span','未选择文件');fileName.className='maintenance-backup-file-name';fileLabel.append(fileButton,fileName,file);
 importPanel.append(importTitle,importCopy,fileLabel);
 const preview=el('div');preview.className='maintenance-preview';preview.setAttribute('aria-live','polite');
 const statusPanel=el('div');statusPanel.className='maintenance-backup-status';statusPanel.append(status);
 original.append(controls);
 importPanel.append(preview);
 tree.append(original,importPanel);
 importPanel.append(statusPanel);
 if(readOnly)tree.append(managementLink(doc,'backup','打开 HTTPS 备份'));
 host.append(tree);
 let active=true,operation=null;
 function updateSummary(){
  let total=0;
  for(const {count,controls} of groupSelections){
   const selected=controls.filter(input=>input.checked).length;
   total+=selected;
   count.textContent=`已选 ${selected}/${controls.length}`;
   count.dataset.selected=String(selected>0);
  }
  selectionSummary.textContent=total?`已选 ${total} 个区段`:'未选择';
  exportBtn.disabled=!!operation||total===0;
  file.disabled=!!operation;
 }
 selection.forEach(input=>input.addEventListener('change',updateSummary));
 updateSummary();
 function cancel(){operation?.abort();operation=null;updateSummary();}
 function info(text,area=statusPanel.parentElement){
  if(statusPanel.parentElement!==area)area.append(statusPanel);
  status.textContent=text;
 }
 exportBtn.onclick=async()=>{
  if(operation)return;
  const selected=[...selection].filter(([,input])=>input.checked).map(([key])=>key);
  if(!selected.length)return;
  const ac=new AbortController();operation=ac;
  updateSummary();info('正在读取所选数据…',original);
  try{
   const sections=Object.create(null);
   for(const key of selected){
    if(key==='display')sections.display=JSON.parse(buildPreferenceTransfer(store.preferences));
    else if(key==='preferences'){
     if(store.status!=='READY')throw Error('CONFLICT');
     sections.preferences=browserPreferences(store.preferences);
    }else if(key==='annotations')sections.annotations=JSON.parse(buildLanDeviceTransfer(readLanAnnotations(win.localStorage)));
    else if(key==='favorites')sections.favorites=exportATFavorites(win.localStorage);
    else sections[key]=await request('backup-export',{section:key},ac.signal,9000,524288);
    if(ac.signal.aborted||!active)return;
   }
   const packet=JSON.stringify({format:FORMAT,version:1,createdAt:Math.floor(Date.now()/1000),sections},null,2);
   parseMaintenanceBackup(packet);
   downloadReport(doc,'lecco-backup.json',packet);info('已生成备份。');
  }catch(e){if(!ac.signal.aborted){info(errorMessage(e.message));if(e.message==='PERMISSION')status.append(' ',managementLink(doc,'settings/access','前往管理授权'));}}
  finally{if(operation===ac)cancel();}
 };
 async function apply(key,item,live){
  if(!active||operation)return;
  if(!win.confirm('应用 '+names[key]+'？\n'+describe(key,item)))return;
  const ac=new AbortController();operation=ac;updateSummary();
  try{
   if(key==='display'){
    const next={...store.preferences,theme:item.theme,homeCards:item.homeCards,cellularDisplay:item.cellularDisplay,
     wan:{...store.preferences.wan,showTechnical:item.wanTechnical}};
    if(!store.importDisplay(next))throw Error('CONFLICT');
   }else if(key==='preferences'){
    if(!store.importDisplay(item))throw Error('CONFLICT');
   }else if(key==='annotations'){
    const storage=win.localStorage;
    const raw=storage.getItem(LAN_KEY),prior=readLanAnnotations(storage),next=mergeImported(prior,item.items);
    const encoded=JSON.stringify({version:1,items:next});
    parseLanDeviceTransfer(buildLanDeviceTransfer(next));
    if(encoded.length>65536)throw Error('SIZE');
    if(storage.getItem(LAN_KEY)!==raw)throw Error('CONFLICT');
    storage.setItem(LAN_KEY,encoded);
   }else if(key==='favorites'){
    restoreATFavorites(win.localStorage,item);
   }else if(key==='traffic'){
    if(!live||!item.value.plan)throw Error('CONFLICT');
    await request('backup-plan-restore',{revision:live.revision,plan:plan(item.value.plan)},ac.signal);
   }else throw Error('SCHEMA');
   if(ac.signal.aborted||!active)return;
   info('已应用 '+names[key]+'。');
   if(Object.hasOwn(browserSections,key))win.location.reload();
   else{preview.replaceChildren();file.value='';fileName.textContent='未选择文件';}
  }catch(e){if(!ac.signal.aborted)info(errorMessage(e.message));}
  finally{if(operation===ac)cancel();}
 }
 file.onchange=async()=>{
  if(operation)return;
  preview.replaceChildren();info('',importPanel);
  const input=file.files[0];
  fileName.textContent=input?input.name:'未选择文件';
  if(!input)return;
  if(input.size>MAX_FILE){info(errorMessage('SIZE'));return;}
  const ac=new AbortController();operation=ac;updateSummary();
  try{
   const data=parseMaintenanceBackup(await input.text());
   if(ac.signal.aborted)return;
   let live=null;
   if(!readOnly&&data.sections.traffic?.value?.plan){
    try{live=(await request('traffic-settings',{},ac.signal)).settings;}catch{}
   }
   if(ac.signal.aborted)return;
   for(const [key,item] of Object.entries(data.sections)){
    const row=el('div');row.className='maintenance-preview-row';
    row.append(el('strong',names[key]),el('p',describe(key,item)));
    const allowed=readOnly?key==='display':Object.hasOwn(browserSections,key)||key==='traffic'&&live&&item.value?.plan!=null;
    if(allowed){
     if(key==='traffic'&&live.plan)row.append(el('p','当前套餐 · '+(live.plan.enabled?'启用':'停用')+' · '+live.plan.unit));
     const button=el('button','应用此区段');button.type='button';button.onclick=()=>apply(key,item,live);row.append(button);
    }else row.append(el('small',item?.restoreMode==='OFFLINE'?'历史档案，仅在离线维护中恢复。':'当前入口无法应用此区段。'));
    preview.append(row);
   }
   info('检查各区段后选择需要应用的内容。');
  }catch(e){if(!ac.signal.aborted)info(errorMessage(e.message));}
  finally{if(operation===ac)cancel();}
 };
 return visible=>{active=visible;if(!visible)cancel();};
}
