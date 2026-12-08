import {isHttpDashboard,managementLink} from './access-mode.js';
import {AT_COMMANDS,terminalCommand} from './at-commands.js';
import {appendATCatalog} from './at-catalog.js';

const commandNames={
 cesq:'扩展信号质量',cereg:'EPS 注册状态',c5greg:'5GS 注册状态',cgmr:'设备所报修订',
 csq:'信号质量',cgmi:'设备所报制造商',cgmm:'设备所报型号',cfun:'当前功能级别',
 cpin:'SIM 状态',cops:'当前运营商选择状态',
};
const statusLabels={
 OK:'已完成',PERMISSION:'需要 HTTPS 管理权限',DISABLED:'手动查询未启用',BUSY:'已有查询正在进行',
 TIMEOUT:'查询超时，设备执行状态未确认',STATE_UNKNOWN:'设备执行状态未确认',UNAVAILABLE:'查询不可用',
 BRIDGE_REJECTED:'Bridge 不接受此请求，请核对版本与终端能力',DUPLICATE:'已拦截重复请求',RESTRICTED:'设备保护规则拒绝此命令',
 MODEM_ERROR:'设备返回错误',SCHEMA:'设备响应格式无法识别',TRANSPORT:'连接中断，设备执行状态未确认',
};
const inputLabels={
 READ_ONLY:'已核实的只读命令',CONFIGURATION:'可能改变设备或连接设置。发送前需确认。',
 UNKNOWN:'设备支持和命令语义待核实。发送前需确认。',
 RESTRICTED:'这条命令不适合通过网页终端发送。',INVALID:'请输入一条合法的 AT 命令。',
};
export const AT_WORKSPACE_KEY='lecco.cellular.at-workspace.v1';
export const AT_CUSTOM_KEY='lecco.cellular.at-custom.v1';
const historyLimit=40, transcriptLimit=24, maximumResponse=4096;
const privateLifetime=60000, permissionInterval=8000;
const controlPath='/cgi-bin/luci/lecco_api/precision';
const commandIds=Object.keys(AT_COMMANDS);
const knownId=id=>typeof id==='string'&&Object.hasOwn(AT_COMMANDS,id);

export function formatManualTiming(requestMs, modemMs){
 const total=Number.isFinite(requestMs)&&requestMs>=0?'网页请求 '+Math.round(requestMs)+' ms':'';
 const modem=Number.isSafeInteger(modemMs)&&modemMs>=0&&modemMs<=3000?'Bridge 调用 '+modemMs+' ms':'';
 return [total,modem].filter(Boolean).join(' · ');
}

export function parseManualResult(id,raw){
 const lines=raw.split(/\r?\n/).map(line=>line.trim()).filter(Boolean);
 if(lines.at(-1)!=='OK'||!knownId(id))return [];
 const integer=value=>/^\d+$/.test(value??'');
 const registrationQuery=id==='cereg'||id==='c5greg';
 const prefix='+'+id.toUpperCase()+':';
 const bodies=lines.filter(value=>value.startsWith(prefix)).map(value=>value.slice(prefix.length).trim()).filter(Boolean);
 // A registration notification starts with <stat> without the read reply's <n>,<stat>.
 const replies=registrationQuery?bodies.filter(value=>/^\s*[0-5]\s*,\s*\d+(?:\s*,|\s*$)/.test(value)):bodies;
 if(replies.length!==1)return [];
 const [body]=replies;
 if(['cgmi','cgmm','cgmr','cpin'].includes(id))return [[commandNames[id],body]];
 const fields=body.split(',').map(value=>value.trim());
 if(registrationQuery){
  const eps=id==='cereg';
  const registration=['未注册','已注册','搜索中','注册被拒绝','未知','漫游'];
  const special=eps?{8:'仅限紧急承载',11:'仅限受限本地运营服务（RLOS）'}:
    {8:'仅限紧急服务',12:'灾害漫游',13:'当前 PLMN 处于灾害状态'};
  const state=Number(fields[1]);
  const rows=[['注册状态',registration[state]??special[state]??'设备状态码 '+fields[1]]];
  if(integer(fields[4])){
   // TS 27.007, §10.1.22 (EPS) and §10.1.47 (5GS) have separate AcT domains.
   const code=fields[4];
   const names=eps?{
    7:'E-UTRAN',9:'E-UTRAN（NB-S1）',13:'E-UTRA–NR 双连接（EPS）',
    14:'卫星 E-UTRAN（NB-S1）',15:'卫星 E-UTRAN（WB-S1）',16:'卫星 NG-RAN',
   }:{
    10:'E-UTRA 接入 5GC',11:'NR 接入 5GC',16:'卫星 NG-RAN',
   };
   rows.push(['接入技术码',code],['本次查询的接入技术',names[Number(code)]??'不在此查询的标准值域']);
  }
  return rows;
 }
 if(id==='csq'){
  const signal=Number(fields[0]),rows=[];
  if(integer(fields[0])&&(signal<=31||signal===99)){
   const value=signal===99?'未取得':signal===0?'≤ −113 dBm':signal===31?'≥ −51 dBm':String(-113+2*signal)+' dBm';
   rows.push(['RSSI',value]);
  }
  const ber=Number(fields[1]);
  if(integer(fields[1])&&(ber<=7||ber===99))rows.push(['误码率指标',ber===99?'未取得':fields[1]]);
  return rows;
 }
 if(id==='cfun')return integer(fields[0])?[[commandNames.cfun,fields[0]]]:[];
 if(id==='cops'){
  return ['选择模式码','名称格式码',null,'接入技术码'].flatMap((label,index)=>
   label&&integer(fields[index])?[[label,fields[index]]]:[]);
 }
 if(id!=='cesq'||![6,9].includes(fields.length)||!fields.every(value=>/^\d{1,3}$/.test(value)&&Number(value)<=255))return [];
 const coded=(label,index,start,step,last,unit,topBounded=false)=>{
  if(index>=fields.length)return [label,'本次回执未提供'];
  const value=Number(fields[index]);
  if(value===255)return [label,'未取得'];
  if(value>last)return [label,'非标准量化码（'+fields[index]+'）'];
  if(!value)return [label,'< '+start+' '+unit];
  const low=start+(value-1)*step, high=low+step;
  return [label,value===last&&!topBounded?'≥ '+low+' '+unit:'['+low+', '+high+') '+unit];
 };
 return [coded('LTE RSRP',5,-140,1,97,'dBm'),coded('LTE RSRQ',4,-19.5,.5,34,'dB'),
  coded('NR SS-RSRP',7,-156,1,126,'dBm'),coded('NR SS-RSRQ',6,-43,.5,126,'dB',true),
  coded('NR SS-SINR',8,-23,.5,127,'dB')];
}

export function displayAtParameters(command, id, raw, bodyState){
 if(command==='AT+CCID'&&bodyState==='FILTERED'&&raw.includes('[redacted]')&&
    raw.trim().split(/\r?\n/).at(-1)==='OK')return [['SIM 卡标识（ICCID）','已脱敏']];
 return parseManualResult(id,raw);
}

const safeLabel=(value,max)=>typeof value==='string'?value.trim().replace(/[\u0000-\u001f\u007f]/g,'').slice(0,max):'';
function loadStorage(storage,key,maximum){
 try{
  const raw=storage.getItem(key);
  if(raw==null)return {value:{version:1},writable:true};
  if(raw.length>maximum)return {value:{},writable:false};
  const value=JSON.parse(raw);
  return value?.version===1&&!Array.isArray(value)?{value,writable:true}:{value:{},writable:false};
 }catch{return {value:{},writable:false};}
}
export function readTerminalWorkspace(storage){
 const legacy=loadStorage(storage,AT_WORKSPACE_KEY,8192),custom=loadStorage(storage,AT_CUSTOM_KEY,16384);
 const favorites=[],used=new Set();
 const add=(item,wire)=>{
  const parsed=terminalCommand(wire);
  if(!parsed.remember||used.has(parsed.command)||favorites.length>=40)return;
  used.add(parsed.command);
  favorites.push({command:parsed.command,id:parsed.id,label:safeLabel(item.label,48),category:safeLabel(item.category,24)});
 };
 for(const item of Array.isArray(legacy.value.favorites)?legacy.value.favorites:[])
  if(item&&knownId(item.id))add({...item,category:custom.value.categories?.[item.id]},AT_COMMANDS[item.id]);
 for(const item of Array.isArray(custom.value.favorites)?custom.value.favorites:[])
  if(item)add(item,item.command);
 const order=Array.isArray(custom.value.order)?custom.value.order:[];
 if(order.length){
  const rank=wire=>order.includes(wire)?order.indexOf(wire):order.length;
  favorites.sort((left,right)=>rank(left.command)-rank(right.command));
 }
 const legacyHistory=Array.isArray(legacy.value.history)?legacy.value.history.filter(knownId).map(id=>AT_COMMANDS[id]):[];
 const imported=Array.isArray(custom.value.history)?custom.value.history.filter(wire=>terminalCommand(wire).remember):[];
 const knownHistory=imported.filter(wire=>terminalCommand(wire).id);
 const sameKnownHistory=JSON.stringify(knownHistory)===JSON.stringify(legacyHistory);
 const history=(sameKnownHistory?imported:[...new Set([...legacyHistory,...imported])]).slice(0,historyLimit);
 return {favorites,history,writable:legacy.writable&&custom.writable};
}

export function encodeTerminalWorkspace({favorites,history}){
 const known=favorites.filter(item=>item.id);
 const legacy={version:1,favorites:known.map(({id,label})=>({id,label})),
  history:history.map(wire=>terminalCommand(wire).id).filter(Boolean)};
 const custom={version:1,favorites:favorites.filter(item=>!item.id),
  categories:Object.fromEntries(known.map(({id,category})=>[id,category])),
  history,order:favorites.map(item=>item.command)};
 return [JSON.stringify(legacy),JSON.stringify(custom)];
}

function readReply(payload,id,custom){
 if(payload?.schema!=='LECCO-PRECISION-1')throw Error('SCHEMA');
 if(payload.error&&Object.hasOwn(statusLabels,payload.error.code))return {status:payload.error.code,stage:'ROUTER'};
 const result=payload.data;
 if(payload.action!=='manual-at'||result?.schema!==(custom?'LECCO-MANUAL-AT-2':'LECCO-MANUAL-AT-1')||
    result.id!==id||!Object.hasOwn(statusLabels,result.status))throw Error('SCHEMA');
 if(result.raw!==undefined&&(typeof result.raw!=='string'||result.raw.length>maximumResponse))throw Error('SCHEMA');
 const elapsedMs=Number.isSafeInteger(result.elapsedMs)&&result.elapsedMs>=0&&result.elapsedMs<=3000?result.elapsedMs:null;
 const raw=result.raw??'';
 const stage=custom||result.stage==='MODEM'?result.stage:['OK','MODEM_ERROR'].includes(result.status)?'MODEM':
   ['TIMEOUT','STATE_UNKNOWN'].includes(result.status)?'UNKNOWN':'BRIDGE';
 if(!['BRIDGE','DISPATCH','MODEM','UNKNOWN'].includes(stage))throw Error('SCHEMA');
 const bodyState=custom?result.bodyState:!raw?'EMPTY':/^(OK|ERROR|\+(CME|CMS) ERROR: \d+)$/.test(raw.trim())?'TERMINAL_ONLY':'DATA';
 if(!['EMPTY','DATA','TERMINAL_ONLY','FILTERED'].includes(bodyState))throw Error('SCHEMA');
 const privateRaw=stage==='MODEM'&&['OK','MODEM_ERROR','STATE_UNKNOWN'].includes(result.status)&&
  typeof result.privateRaw==='string'&&result.privateRaw.length<=1023?result.privateRaw:null;
 return {status:result.status,raw,elapsedMs,stage,bodyState,privateRaw};
}

export function renderManualAt(doc,host,{readOnly=isHttpDashboard,request=fetch}={}){
 const el=(tag,value,className)=>{
  const node=doc.createElement(tag);
  if(value)node.textContent=value;
  if(className)node.className=className;
  return node;
 };
 const button=(value,action,title=value)=>{
  const node=el('button',value);node.type='button';node.dataset.atAction=action;
  if(title!==value)node.setAttribute('aria-label',title);
  return node;
 };
 let workspace=null;
 if(!readOnly){
  try{workspace=readTerminalWorkspace(doc.defaultView.localStorage);}catch{workspace={favorites:[],history:[],writable:false};}
 }
 const header=el('div',null,'at-terminal-header');
 header.append(el('h3','AT 调试终端'));
 host.append(header);
 if(readOnly){host.append(managementLink(doc,'signal','在 HTTPS 中打开诊断'));return;}

 const state=el('span','就绪','at-terminal-state');state.dataset.state='idle';header.append(state);
 const authorization=el('div',null,'at-terminal-authorization');
 const permission=el('span','管理权限待检查','state');permission.setAttribute('role','status');
 const access=el('a','管理权限','ui-control-quiet');access.href='#settings/access';
 authorization.append(permission,access);host.append(authorization);
 const hint=el('div',null,'at-terminal-mode');
 const modeToggle=button('高级调试','advanced');modeToggle.className='ui-control-quiet';
 modeToggle.setAttribute('aria-pressed','false');
 hint.append(el('span','↑ ↓ 浏览历史'),modeToggle);
 const status=el('p',null,'at-terminal-feedback');status.setAttribute('role','status');
 const grid=el('div',null,'at-terminal-grid'), consolePane=el('div',null,'at-terminal-console');
 const tools=el('div',null,'at-terminal-toolbar'), outputCaption=el('strong','响应记录');
 const copyAll=button('复制','copy-all','复制全部响应'),exportAll=button('导出','export-all','导出全部响应');
 const clear=button('清空','clear','清空响应记录');
 const responseActions=el('details',null,'at-response-actions');
 const responseMenu=el('summary','操作','ui-control-quiet');
 const responseItems=el('div',null,'at-response-menu');
 responseItems.append(exportAll,clear);responseActions.append(responseMenu,responseItems);
 responseActions.addEventListener('keydown',event=>{
  if(event.key==='Escape'&&responseActions.open){event.preventDefault();closeActions(true);}
 });
 responseActions.addEventListener('focusout',event=>{
  if(event.relatedTarget&&!responseActions.contains(event.relatedTarget))closeActions();
 });
 function closeActions(focus=false){
  if(!responseActions.open)return;
  responseActions.open=false;
  if(focus)responseMenu.focus({preventScroll:true});
 }
 copyAll.classList.add('ui-control-quiet');
 tools.append(outputCaption,copyAll,responseActions);
 const screen=el('div',null,'at-terminal-screen');screen.tabIndex=0;screen.setAttribute('aria-label','响应记录');
 const transcript=el('ol',null,'at-terminal-transcript');transcript.dataset.atTranscript='';
 const empty=el('p','等待发送命令。','at-terminal-empty');
 screen.append(empty,transcript);

 const form=el('form',null,'at-terminal-form');
 const commandLabel=el('label','命令');
 const input=el('input');input.type='text';input.name='atCommand';input.maxLength=80;input.placeholder='AT+CESQ';
 input.autocomplete='off';input.autocapitalize='characters';input.spellcheck=false;input.enterKeyHint='send';
 input.dataset.atCommand='';
 commandLabel.append(input);
 const favorite=button('收藏','favorite');favorite.classList.add('ui-control-quiet');
 const execute=button('发送','send');execute.type='submit';
 form.append(commandLabel,favorite,execute);
 const guidance=el('p',null,'at-terminal-guidance');guidance.dataset.atGuidance='';
 const output=el('section',null,'at-terminal-output');output.append(tools,screen);
 consolePane.append(form,guidance,status,output);

 const workspacePanel=el('details',null,'at-terminal-workspace');
 workspacePanel.open=!doc.defaultView.matchMedia('(max-width: 800px)').matches;
 const libraryToggle=el('summary','命令库');
 const library=el('div',null,'at-terminal-library'),filters=el('div',null,'at-terminal-filters');
 const modes=[['presets','预设'],['favorites','收藏'],['history','历史']];
 const filterButtons=new Map(modes.map(([key,label])=>[key,button(label,'show-'+key)]));
 for(const node of filterButtons.values())filters.append(node);
 const search=el('input');search.type='search';search.placeholder='搜索命令';search.setAttribute('aria-label','搜索命令');
 search.maxLength=80;search.autocomplete='off';search.spellcheck=false;search.dataset.atSearch='';
 const items=el('ul',null,'at-terminal-options');items.dataset.atOptions='';
 const edit=el('form',null,'at-terminal-edit');edit.hidden=true;
 const editLabel=el('label','收藏名称'), editInput=el('input');editInput.type='text';editInput.maxLength=48;
 editInput.name='favoriteLabel';editInput.autocomplete='off';
 editLabel.append(editInput);
 const editCommandLabel=el('label','收藏命令'),editCommand=el('input');
 editCommand.name='favoriteCommand';editCommand.maxLength=80;editCommand.autocomplete='off';editCommand.spellcheck=false;
 editCommandLabel.append(editCommand);
 const categoryLabel=el('label','分类'),category=el('input');
 category.name='favoriteCategory';category.maxLength=24;category.autocomplete='off';
 categoryLabel.append(category);
 const save=button('保存','save-favorite');save.type='submit';
 edit.append(editLabel,editCommandLabel,categoryLabel,save,button('取消','cancel-edit'));
 library.append(filters,search,items,edit);
 workspacePanel.append(libraryToggle,library);
 grid.append(consolePane,workspacePanel);
 const confirm=el('dialog',null,'precision-dialog at-terminal-confirm');
 confirm.setAttribute('aria-labelledby','at-confirm-title');
 const confirmTitle=el('h3','确认发送');confirmTitle.id='at-confirm-title';
 const warning=el('p'),confirmWire=el('code'),confirmActions=el('div',null,'precision-actions');
 const dismiss=button('取消','dismiss-command'),accept=button('确认发送','confirm-command');
 dismiss.autofocus=true;confirmActions.append(dismiss,accept);
 confirm.append(confirmTitle,confirmWire,warning,confirmActions);
 host.append(hint,grid,confirm);
 appendATCatalog(doc,host);

 const entries=[];
 let mode='presets',editing=null,historyIndex=-1,draft='',inFlight=false,latched=false,advanced=false,pending=null;
 let lastSubmission=null;
 const window=doc.defaultView;
 let secret=null, expiryTimer=0, permissionTimer=0, permissionController=null, permissionTask=null, epoch=0;
 const active=()=>host.isConnected&&!doc.hidden&&!host.closest('[hidden]');
 function setPermission(status){
  permission.dataset.state=status;
  permission.textContent={connected:'管理权限已授权',denied:'管理权限未授权',unknown:'管理权限待确认'}[status];
  access.textContent=status==='denied'?'获取管理权限':'管理权限';
 }
 function controlRequest(action,args,signal){
  return request(controlPath,{method:'POST',credentials:'same-origin',cache:'no-store',redirect:'error',
   signal,headers:{'Content-Type':'application/json; profile="lecco-control-1"'},body:JSON.stringify({action,args})});
 }
 function clearPrivate(){
  epoch++;
  window.clearTimeout(expiryTimer);window.clearTimeout(permissionTimer);
  permissionController?.abort();permissionController=null;permissionTask=null;
  if(!secret)return;
  if(secret.visible)doc.getSelection()?.removeAllRanges();
  secret.rawNode.textContent=secret.masked;
  secret.response='';
  secret.controls.remove();
  secret=null;
 }
 async function checkPermission(current=secret){
  if(!active()||current!==secret)return false;
  if(permissionTask?.current===current)return permissionTask.done;
  const controller=new window.AbortController();
  permissionController=controller;
  const checkEpoch=epoch;
  const timer=window.setTimeout(()=>controller.abort(),2200);
  const done=(async()=>{
   let mark='unknown';
   try{
    const response=await controlRequest('manual-at-status',current?{proof:current.proof}:{},controller.signal);
    if(response.status===401||response.status===403)mark='denied';
    else if(response.ok){
     const result=await response.json();
     if(result?.schema==='LECCO-PRECISION-1'&&result.action==='manual-at-status'&&result.data?.authorized===true)mark='connected';
    }
   }catch{}
   if(checkEpoch!==epoch||current!==secret||!active())return false;
   setPermission(mark);
   if(mark!=='connected'&&current)clearPrivate();
   return mark==='connected';
  })().finally(()=>{
   window.clearTimeout(timer);
   if(permissionController===controller){permissionController=null;permissionTask=null;}
  });
  permissionTask={current,done};return done;
 }
 function syncVisibility(){
  if(active())void checkPermission();
  else clearPrivate();
 }
 const visibility=new window.MutationObserver(syncVisibility);
 doc.addEventListener('visibilitychange',syncVisibility);
 doc.addEventListener('lecco-management-logout',()=>{clearPrivate();setPermission('denied');});
 window.addEventListener('pagehide',clearPrivate);
 window.addEventListener('pageshow',syncVisibility);
 window.queueMicrotask(()=>{
  for(const selector of ['[data-view]','[role=tabpanel]']){
   const node=host.closest(selector);
   if(node)visibility.observe(node,{attributes:true,attributeFilter:['hidden']});
  }
  syncVisibility();
 });
 const store=()=>{
  if(!workspace.writable){announce('已保留原有存储，当前编辑仅在本页生效。');return;}
  try{
   const storage=doc.defaultView.localStorage;
   const [legacy,custom]=encodeTerminalWorkspace(workspace);
   storage.setItem(AT_CUSTOM_KEY,custom);
   storage.setItem(AT_WORKSPACE_KEY,legacy);
  }catch{announce('浏览器存储不可用，历史和收藏仅保留至本页关闭。');}
 };
 function announce(text,permission=false){
  status.textContent=text;
  if(permission)setPermission('denied');
 }
 function renderInput(){
  const parsed=terminalCommand(input.value);
  const saved=parsed.command&&workspace.favorites.some(item=>item.command===parsed.command);
  favorite.disabled=!parsed.remember||(!saved&&workspace.favorites.length>=40);
  favorite.textContent=saved?'取消收藏':'收藏';
  favorite.setAttribute('aria-pressed',String(Boolean(saved)));
  execute.disabled=inFlight||latched||!input.value.trim();
  guidance.textContent=input.value?inputLabels[parsed.kind]:'';
  guidance.dataset.state=['RESTRICTED','INVALID'].includes(parsed.kind)&&input.value?'blocked':
   ['CONFIGURATION','UNKNOWN'].includes(parsed.kind)&&input.value?'review':'';
  input.setAttribute('aria-invalid',String(guidance.dataset.state==='blocked'));
 }
 function fill(command){
  input.value=command;historyIndex=-1;draft=input.value;renderInput();input.focus();
 }
 function stopEditing(){editing=null;edit.hidden=true;editInput.value='';}
 function selectMode(next){
  if(mode!==next)stopEditing();
  mode=next;search.value='';renderList();
 }
 function setFavorite(parsed,enabled){
  const wire=parsed.command;
  if(!parsed.remember||!wire)return;
  if(enabled){
   if(workspace.favorites.length>=40)return;
   workspace.favorites.push({id:parsed.id,command:wire,label:'',category:''});
  }else workspace.favorites=workspace.favorites.filter(item=>item.command!==wire);
  if(editing===wire&&!enabled)stopEditing();
  announce(enabled?'已收藏 '+wire+'。':'已取消收藏 '+wire+'。');
  store();renderInput();renderList();
 }
 function renderList(){
  for(const [key,node]of filterButtons)node.setAttribute('aria-pressed',String(key===mode));
  const source=mode==='favorites'?workspace.favorites:mode==='history'?workspace.history.map(command=>({id:terminalCommand(command).id,command})):
   commandIds.map(id=>({id,command:AT_COMMANDS[id]}));
  const lookup=search.value.trim().toLowerCase();
  items.replaceChildren();
  if(mode==='history'&&lookup===''){
   const clearHistory=button('清除历史','clear-history');
   clearHistory.disabled=source.length===0;
   clearHistory.addEventListener('click',()=>{
    workspace.history=[];historyIndex=-1;announce('已清除命令历史。');store();renderList();
   });
   const row=el('li',null,'at-terminal-history-actions');row.append(clearHistory);items.append(row);
  }
  let count=0;
  for(const [index,item]of source.entries()){
   const wire=item.command,description=item.label||commandNames[item.id]||'自定义命令';
   if(lookup&&![wire,description,item.category,commandNames[item.id]].some(value=>value?.toLowerCase().includes(lookup)))continue;
   count++;
   const row=el('li',null,'at-terminal-option');
   if(item.id)row.dataset.atCommandId=item.id;
   row.dataset.atWire=wire;
   const pick=button(null,'recall','填入 '+wire);pick.className='at-terminal-recall';
   pick.append(el('code',wire),el('span',[description,item.category].filter(Boolean).join(' · ')));
   pick.addEventListener('click',()=>fill(wire));row.append(pick);
   if(mode==='favorites'){
    const up=button('↑','move-up','上移 '+wire),down=button('↓','move-down','下移 '+wire);
    up.disabled=index===0;down.disabled=index===source.length-1;
    const move=(delta,direction)=>{
     const next=index+delta;
     [workspace.favorites[index],workspace.favorites[next]]=[workspace.favorites[next],workspace.favorites[index]];
     announce('已调整 '+wire+' 的收藏位置。');store();renderList();
     const moved=[...items.querySelectorAll('[data-at-wire]')].find(entry=>entry.dataset.atWire===wire);
     const control=moved?.querySelector('[data-at-action="'+direction+'"]');
     (control&&!control.disabled?control:moved?.querySelector('[data-at-action="recall"]'))?.focus();
    };
    up.addEventListener('click',()=>move(-1,'move-up'));down.addEventListener('click',()=>move(1,'move-down'));
    const rename=button('编辑','edit-favorite','编辑 '+wire+' 的收藏名称');
    rename.addEventListener('click',()=>{
     editing=wire;editInput.value=item.label;editCommand.value=wire;category.value=item.category??'';
     edit.hidden=false;editInput.focus();editInput.select();
    });
    const remove=button('移除','remove-favorite','移除 '+wire+' 的收藏');
    remove.addEventListener('click',()=>{setFavorite(terminalCommand(wire),false);filterButtons.get('favorites').focus();});
    row.append(up,down,rename,remove);
   }
   items.append(row);
  }
  if(!count)items.append(el('li',lookup?'没有匹配的命令。':mode==='favorites'?'还没有收藏。':'还没有命令历史。','at-terminal-empty'));
 }
 function transcriptText(){
  return entries.map(entry=>[
   '> '+entry.command,entry.when+' · '+statusLabels[entry.status]+' · '+entry.timing,
   entry.raw||'（没有可显示的设备正文）',
   entry.delivery,
   ...entry.parsed.map(([label,value])=>label+' · '+value),
  ].join('\n')).join('\n\n');
 }
 function copyWithSelection(value){
  const field=el('textarea');field.readOnly=true;field.value=value;
  field.className='at-clipboard-buffer';host.append(field);
  const previous=doc.activeElement;
  try{field.select();return doc.execCommand?.('copy')===true;}
  catch{return false;}
  finally{field.value='';field.remove();previous?.focus({preventScroll:true});}
 }
 async function copy(value){
  if(doc.defaultView.navigator.clipboard?.writeText){
   try{await doc.defaultView.navigator.clipboard.writeText(value);announce('已复制。');return;}catch{}
  }
  announce(copyWithSelection(value)?'已复制。':'无法访问剪贴板。');
 }
 function attachPrivate(response,proof,rawNode){
  const controls=el('div',null,'at-terminal-private');
  const reveal=button('显示完整内容','reveal-private'),copyFull=button('复制完整内容','copy-private');
  for(const control of [reveal,copyFull])control.className='ui-control-quiet';
  reveal.setAttribute('aria-pressed','false');
  controls.append(reveal,copyFull);rawNode.before(controls);
  const current={response,proof,rawNode,masked:rawNode.textContent,visible:false,controls};
  secret=current;
  function renderSecret(visible){
   current.visible=visible;
   rawNode.textContent=visible?current.response:current.masked;
   reveal.textContent=visible?'隐藏完整内容':'显示完整内容';
   reveal.setAttribute('aria-pressed',String(visible));
   if(!visible)doc.getSelection()?.removeAllRanges();
  }
  reveal.onclick=async()=>{
   if(current.visible){renderSecret(false);return;}
   if(await checkPermission(current)&&secret===current&&active())renderSecret(true);
  };
  copyFull.onclick=async()=>{
   const clipboard=window.navigator.clipboard;
   const verified=checkPermission(current);
   if(clipboard?.write&&window.ClipboardItem){
    const content=verified.then(allowed=>{
     if(!allowed||secret!==current||!active())throw Error('PERMISSION');
     return new window.Blob([current.response],{type:'text/plain'});
    });
    void content.catch(()=>{});
    try{
     await clipboard.write([new window.ClipboardItem({'text/plain':content})]);
     if(secret===current)announce('已复制完整内容。');
     return;
    }catch{}
   }
   if(await verified&&secret===current&&active())await copy(current.response);
  };
  expiryTimer=window.setTimeout(clearPrivate,privateLifetime);
  async function refreshPermission(){
   if(await checkPermission(current)&&secret===current)
    permissionTimer=window.setTimeout(refreshPermission,permissionInterval);
  }
  permissionTimer=window.setTimeout(refreshPermission,permissionInterval);
 }
 function actionsEnabled(){
  const none=entries.length===0;
  copyAll.disabled=exportAll.disabled=none;clear.disabled=none||inFlight;
  empty.hidden=!none;
 }
 function addEntry(entry,privateResult,proof){
  const nearBottom=screen.scrollHeight-screen.scrollTop-screen.clientHeight<40;
  const row=el('li',null,'at-terminal-entry'),line=el('div',null,'at-terminal-entry-header');
  const code=el('span',statusLabels[entry.status],'at-terminal-outcome');code.dataset.outcome=entry.status;
  line.append(el('code','> '+entry.command),code,el('time',entry.when),el('span',entry.timing));
  row.append(line);
  const raw=el('pre',entry.raw||'（没有可显示的设备正文）');raw.setAttribute('aria-label','设备响应');
  row.append(el('p',entry.delivery,'at-terminal-delivery'),raw);
  if(entry.parsed.length){
   const description=el('dl',null,'at-terminal-parsed');
   for(const [label,value]of entry.parsed)description.append(el('dt',label),el('dd',value));
   row.append(description);
  }
  if(entry.raw){
   const copyResult=button('复制','copy-response','复制当前设备响应');
   copyResult.classList.add('ui-control-quiet');
   copyResult.addEventListener('click',()=>{void copy(entry.raw);});
   line.append(copyResult);
  }
  entries.push(entry);transcript.append(row);
  if(privateResult&&privateResult!==entry.raw&&proof&&active())attachPrivate(privateResult,proof,raw);
  if(entries.length>transcriptLimit){entries.shift();transcript.firstElementChild.remove();}
  if(nearBottom)screen.scrollTop=screen.scrollHeight;
  actionsEnabled();
 }

 for(const [key,filter]of filterButtons)filter.addEventListener('click',()=>selectMode(key));
 search.addEventListener('input',renderList);
 edit.querySelector('[data-at-action="cancel-edit"]').addEventListener('click',()=>{stopEditing();filterButtons.get('favorites').focus();});
 edit.addEventListener('submit',event=>{
  event.preventDefault();
  const item=workspace.favorites.find(item=>item.command===editing),next=terminalCommand(editCommand.value);
  if(!item)return;
  if(!next.remember||workspace.favorites.some(favorite=>favorite!==item&&favorite.command===next.command)){
   announce('请输入尚未收藏且不含设置参数的命令。');editCommand.focus();return;
  }
  Object.assign(item,{command:next.command,id:next.id,label:safeLabel(editInput.value,48),category:safeLabel(category.value,24)});
  stopEditing();announce('已保存收藏。');store();renderList();renderInput();
  [...items.querySelectorAll('[data-at-wire]')].find(row=>row.dataset.atWire===next.command)
   ?.querySelector('[data-at-action="edit-favorite"]')?.focus();
 });
 favorite.addEventListener('click',()=>{
  const parsed=terminalCommand(input.value);
  if(parsed.remember)setFavorite(parsed,!workspace.favorites.some(item=>item.command===parsed.command));
 });
 modeToggle.addEventListener('click',()=>{
  advanced=!advanced;
  modeToggle.setAttribute('aria-pressed',String(advanced));
  announce(advanced?'高级调试已开启。每条自定义命令都需要确认。':'已回到常用查询。');
 });
 function endConfirmation(){
  pending=null;
  if(confirm.open)confirm.close();
  input.focus({preventScroll:true});
 }
 dismiss.addEventListener('click',endConfirmation);
 confirm.addEventListener('cancel',event=>{event.preventDefault();endConfirmation();});
 accept.addEventListener('click',()=>{
  if(!pending||inFlight||latched)return;
  const command=pending;endConfirmation();void send(command);
 });
 execute.addEventListener('pointerdown',event=>{
  if(doc.activeElement===input&&!execute.disabled&&event.button===0)event.preventDefault();
 });
 input.addEventListener('input',()=>{historyIndex=-1;draft=input.value;renderInput();});
 input.addEventListener('keydown',event=>{
  if(event.isComposing||event.keyCode===229){if(event.key==='Enter')event.preventDefault();return;}
  if(!['ArrowUp','ArrowDown'].includes(event.key)||!workspace.history.length||event.altKey||event.ctrlKey||event.metaKey)return;
  event.preventDefault();
  if(event.key==='ArrowUp'){
   if(historyIndex===-1)draft=input.value;
   historyIndex=Math.min(historyIndex+1,workspace.history.length-1);
  }else historyIndex=Math.max(historyIndex-1,-1);
  input.value=historyIndex===-1?draft:workspace.history[historyIndex];
  input.setSelectionRange(input.value.length,input.value.length);renderInput();
 });
 copyAll.addEventListener('click',()=>{if(entries.length)void copy(transcriptText());});
 clear.addEventListener('click',()=>{
  if(inFlight)return;
  closeActions();
  clearPrivate();
  entries.length=0;transcript.replaceChildren();actionsEnabled();announce('已清空响应记录。');input.focus();
 });
 exportAll.addEventListener('click',()=>{
  if(!entries.length)return;
  closeActions(true);
  const window=doc.defaultView;
  const file=new window.Blob([transcriptText()+'\n'],{type:'text/plain;charset=utf-8'});
  const url=window.URL.createObjectURL(file),link=el('a');link.href=url;
  link.download='lecco-at-'+new Date().toISOString().replace(/[:.]/g,'-')+'.txt';
  link.hidden=true;host.append(link);link.click();link.remove();
  window.setTimeout(()=>window.URL.revokeObjectURL(url),1000);
  announce('已导出脱敏后的响应记录。');
 });
 form.addEventListener('submit',event=>{
  event.preventDefault();
  if(inFlight||latched||confirm.open)return;
  const parsed=terminalCommand(input.value);
  if(!parsed.command){announce(inputLabels[parsed.kind]);input.focus();return;}
  if(!parsed.id){
   if(!advanced){announce('发送自定义命令前请开启高级调试。');modeToggle.focus();return;}
   pending=parsed;confirmWire.textContent=parsed.command;
   warning.textContent=inputLabels[parsed.kind]+' 命令执行后可能影响当前连接。';
   confirm.showModal();return;
  }
  void send(parsed);
 });
 async function send(parsed){
  const window=doc.defaultView,clock=window.performance,started=clock.now();
  if(inFlight||latched||lastSubmission?.command===parsed.command&&started-lastSubmission.at<700)return;
  let id=parsed.id,proof=null;
  if(window.crypto?.getRandomValues){
   proof=Array.from(window.crypto.getRandomValues(new Uint8Array(16)),b=>b.toString(16).padStart(2,'0')).join('');
  }
  if(!id){
   if(!proof){announce('无法创建安全的请求标识。');return;}
   id=proof;
  }
  clearPrivate();
  const sendEpoch=epoch;
  lastSubmission={command:parsed.command,at:started};
  const custom=!parsed.id;
  inFlight=true;input.value=parsed.command;historyIndex=-1;draft=input.value;
  if(parsed.remember){workspace.history.unshift(parsed.command);workspace.history.length=Math.min(historyLimit,workspace.history.length);}
  state.textContent='执行中';state.dataset.state='running';renderInput();renderList();actionsEnabled();
  announce('正在执行 '+parsed.command+'。');store();
  const controller=new window.AbortController(),deadline=window.setTimeout(()=>controller.abort(),5200);
  let result,received=false,httpStatus=null;
  try{
   const args=custom?{requestId:id,command:parsed.command,confirmed:true}:{id};
   if(proof)args.proof=proof;
   const response=await controlRequest('manual-at',args,controller.signal);
   received=true;httpStatus=response.status;
   if(response.status===401||response.status===403)result={status:'PERMISSION',stage:'ROUTER'};
   else{
    const body=await response.text();
    if(body.length>32768)throw Error('SCHEMA');
    result=readReply(JSON.parse(body),id,custom);
    if(!response.ok&&result.status==='OK')throw Error('SCHEMA');
   }
  }catch(error){
   result={status:controller.signal.aborted?'TIMEOUT':received?'SCHEMA':'TRANSPORT'};
  }finally{
   window.clearTimeout(deadline);inFlight=false;
  }
  latched=['TIMEOUT','STATE_UNKNOWN','TRANSPORT','SCHEMA'].includes(result.status);
  const raw=result.raw??'';
  const timing=formatManualTiming(clock.now()-started,result.stage==='MODEM'?result.elapsedMs:null);
  const stage={ROUTER:'路由器返回',BRIDGE:'Bridge 返回',DISPATCH:'Bridge 已提交，基带状态待确认',MODEM:'基带已返回',UNKNOWN:'执行阶段未确认'};
  const body={TERMINAL_ONLY:'仅有终态',FILTERED:'部分内容已隐藏',EMPTY:'无响应正文'};
  const delivery=[httpStatus===null?'未取得 HTTP 状态':'HTTP '+httpStatus,stage[result.stage]??stage.UNKNOWN,
   body[result.bodyState]].filter(Boolean).join(' · ');
  const privateResult=sendEpoch===epoch&&active()?result.privateRaw:null;
  if(privateResult)setPermission('connected');
  addEntry({command:parsed.remember||parsed.id?parsed.command:parsed.command.replace(/=.*/,'=[已隐藏]'),
   raw,timing,delivery,when:new Date().toLocaleTimeString('zh-CN',{hour12:false}),status:result.status,parsed:displayAtParameters(parsed.command,parsed.id,raw,result.bodyState)},privateResult,proof);
  state.dataset.state=latched?'paused':result.status==='OK'?'complete':'idle';
  state.textContent=latched?'已暂停':result.status==='OK'?'已完成':'就绪';
  announce(statusLabels[result.status]+'。'+(latched?' 请先核实设备状态。':''),result.status==='PERMISSION');
  renderInput();
 }
 renderList();renderInput();actionsEnabled();
}
