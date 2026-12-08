export const LAN_KEY='lecco.lan-devices.annotations.v1';
const SEEN_KEY='lecco.lan-devices.seen.v1', LIMIT=128;
const LABELS={online:'在线（设备关联）',recent:'近期或曾经出现',lease:'有租约',unknown:'未知'};
const rank={unknown:0,lease:1,recent:2,online:3};
const seconds=value=>Number.isInteger(value)&&value>=1704067200&&value<4102444800?value:null;
const field=(v,max)=>typeof v==='string'&&v.length<=max&&!/[\u0000-\u001f\u007f]/.test(v)?v:null;
const mac=value=>typeof value==='string'&&/^([0-9a-f]{2}:){5}[0-9a-f]{2}$/i.test(value)&&value!=='00:00:00:00:00:00'?value.toLowerCase():null;
function address(value){
 if(typeof value!=='string'||value.length>39)return null;
 if(/^(\d{1,3}\.){3}\d{1,3}$/.test(value)&&value.split('.').every(v=>+v<=255))return value;
 if(value.includes(':')&&/^[0-9a-f:]+$/i.test(value))try{return new URL('http://['+value+']/').hostname.slice(1,-1);}catch{}
 return null;
}

export function mergeLanDevices(rows,annotations={}){
 const items=new Map(),owners=new Map();
 for(const source of Array.isArray(rows)?rows.slice(0,256):[]){
  if(!source||typeof source!=='object'||Array.isArray(source))continue;
  const hardware=mac(source.mac),ips=[address(source.ip),address(source.ipv6)].filter(Boolean);
  if(!hardware&&!ips.length)continue;
  const key=hardware?'mac:'+hardware:'ip:'+ips[0];
  if(!items.has(key)){
   if(items.size>=LIMIT)continue;
   items.set(key,{key,mac:hardware,hostname:null,ipv4:[],ipv6:[],sources:[],state:'unknown',firstSeen:null,lastActive:null,
    randomizedPossible:!!hardware&&(parseInt(hardware.slice(0,2),16)&2)!==0,addressConflict:false,annotation:annotations[key]??null});
  }
  const entry=items.get(key);
  entry.hostname??=field(source.hostname,128);
  const origin=field(source.source,64);
  if(origin&&!entry.sources.includes(origin))entry.sources.push(origin);
  const state=source.observation==='ASSOCIATED'?'online':source.observation==='NEIGHBOUR_RECORD'?'recent':source.observation==='LEASE_ONLY'?'lease':'unknown';
  if(rank[state]>rank[entry.state])entry.state=state;
  const seen=seconds(source.observedAt),active=seconds(source.activeAt);
  if(seen!=null)entry.firstSeen=Math.min(entry.firstSeen??seen,seen);
  if(active!=null)entry.lastActive=Math.max(entry.lastActive??active,active);
  for(const ip of ips){
   const bucket=ip.includes(':')?entry.ipv6:entry.ipv4;
   if(!bucket.includes(ip))bucket.push(ip);
   if(!owners.has(ip))owners.set(ip,new Set());
   if(hardware)owners.get(ip).add(key);
  }
 }
 for(const list of owners.values())if(list.size>1)for(const owner of list)items.get(owner).addressConflict=true;
 return [...items.values()];
}

function parseItems(items){
 if(!items||typeof items!=='object'||Array.isArray(items)||Object.keys(items).length>256)throw Error('ANNOTATIONS_SCHEMA');
 const result=Object.create(null);
 for(const [key,value] of Object.entries(items)){
  if(!(key.startsWith('mac:')&&mac(key.slice(4))===key.slice(4)||key.startsWith('ip:')&&address(key.slice(3))===key.slice(3))||
    !value||Object.keys(value).some(k=>!['name','note','category','favorite'].includes(k))||typeof value.favorite!=='boolean'||
    field(value.name,64)==null||field(value.category,32)==null||field(value.note??'',160)==null)throw Error('ANNOTATIONS_SCHEMA');
  result[key]={name:value.name,note:value.note??'',category:value.category,favorite:value.favorite};
 }
 return result;
}
export function readLanAnnotations(storage){
 const raw=storage.getItem(LAN_KEY);
 if(raw==null)return Object.create(null);
 if(raw.length>65536)throw Error('ANNOTATIONS_SIZE');
 const v=JSON.parse(raw);
 if(v?.version!==1||Object.keys(v).length!==2)throw Error('ANNOTATIONS_SCHEMA');
 return parseItems(v.items);
}
export function writeLanAnnotations(storage,items){
 const next=parseItems(items),raw=JSON.stringify({version:1,items:next});
 if(raw.length>65536)throw Error('ANNOTATIONS_SIZE');
 storage.setItem(LAN_KEY,raw);
 return next;
}
export function buildLanDeviceTransfer(items){
 return JSON.stringify({format:'LECCO-LAN-DEVICE-ANNOTATIONS-1',items:parseItems(items)});
}
export function parseLanDeviceTransfer(raw){
 if(typeof raw!=='string'||raw.length>65536)throw Error('TRANSFER_SIZE');
 const value=JSON.parse(raw);
 if(value?.format!=='LECCO-LAN-DEVICE-ANNOTATIONS-1'||Object.keys(value).length!==2)throw Error('TRANSFER_SCHEMA');
 return parseItems(value.items);
}

function retainObserved(storage,rows){
 try{
  const original=storage.getItem(SEEN_KEY),previous=original?JSON.parse(original):{};
  if(!previous||Array.isArray(previous)||Object.keys(previous).length>256)return;
  const next={...previous};
  for(const row of rows){
   const old=previous[row.key];
   row.firstSeen=seconds(old?.firstSeen)===null?row.firstSeen:Math.min(old.firstSeen,row.firstSeen??old.firstSeen);
   row.lastActive=seconds(old?.lastActive)===null?row.lastActive:Math.max(old.lastActive,row.lastActive??old.lastActive);
   if(row.firstSeen)next[row.key]={firstSeen:row.firstSeen,lastActive:row.lastActive};
  }
  const current=new Set(rows.map(row=>row.key));
  const trim=Object.fromEntries(Object.entries(next).sort(([ak,a],[bk,b])=>Number(current.has(bk))-Number(current.has(ak))||(b.lastActive??b.firstSeen)-(a.lastActive??a.firstSeen)).slice(0,256));
  const raw=JSON.stringify(trim);
  if(raw!==original&&storage.getItem(SEEN_KEY)===original)storage.setItem(SEEN_KEY,raw);
 }catch{}
}

export function attachLanDevices(container,formatTime){
 const doc=container.ownerDocument;
 let storage;
 try{storage=doc.defaultView.localStorage;}catch{}
 const el=(tag,value)=>Object.assign(doc.createElement(tag),value==null?{}:{textContent:value});
 let items=[],snapshot=null,editing=null,pendingPaint=false,annotationsReadable=false;
 const expanded=new Set();
 const search=el('input');search.type='search';search.placeholder='搜索名称、地址或分类';
 const searchLabel=el('label','搜索设备');searchLabel.append(search);
 const filter=el('select');filter.append(new Option('全部',''),new Option('收藏','favorite'),new Option('近期出现','recent'),
  new Option('有租约','lease'),new Option('在线','online'));
 const filterLabel=el('label','筛选');filterLabel.append(filter);
 const toolbar=el('div');toolbar.className='precision-actions lan-device-toolbar';toolbar.append(searchLabel,filterLabel);
 const notice=el('p');notice.className='precision-note';notice.setAttribute('role','status');
 const list=el('div');list.className='maintenance-device-list';
 const dialog=el('dialog');dialog.className='precision-dialog lan-device-dialog';
 dialog.setAttribute('aria-labelledby','lan-device-dialog-title');
 function endEdit(){
  if(!editing)return;
  const {key,opener}=editing;
  editing=null;
  if(dialog.open)dialog.close();
  if(pendingPaint)paint();
  const record=[...list.querySelectorAll('[data-device-key]')].find(node=>node.dataset.deviceKey===key);
  (opener.isConnected?opener:record?.querySelector('.lan-device-edit')??search).focus({preventScroll:true});
 }
 dialog.addEventListener('cancel',event=>{event.preventDefault();endEdit();});
 function read(){
  try{return readLanAnnotations(storage);}catch{
   notice.textContent='本机备注不可读，设备列表仍可查看。';
   return null;
  }
 }
 function paint(){
  if(editing)return;
  pendingPaint=false;
  const next=doc.createDocumentFragment();
  const query=search.value.trim().toLowerCase(),tag=filter.value;
  const visible=items.filter(r=>{
   const a=r.annotation;
   return (!tag||tag==='favorite'&&a?.favorite||tag===r.state)&&
    [a?.name,a?.category,a?.note,r.hostname,r.mac,...r.ipv4,...r.ipv6].some(v=>typeof v==='string'&&v.toLowerCase().includes(query));
  });
  for(const r of visible.sort((a,b)=>Number(!!b.annotation?.favorite)-Number(!!a.annotation?.favorite))){
   const panel=el('details');panel.className='maintenance-device';
   panel.open=expanded.has(r.key);panel.dataset.deviceKey=r.key;
   panel.addEventListener('toggle',()=>{if(panel.isConnected){
    if(panel.open)expanded.add(r.key);
    else expanded.delete(r.key);
   }});
   const label=r.annotation?.name||r.hostname||r.mac||r.ipv4[0]||r.ipv6[0];
   const summary=el('summary'),name=el('span',label),state=el('span',LABELS[r.state]);
   name.className='lan-device-name';
   state.className='lan-device-state';state.dataset.state=r.state;
   if(r.annotation?.favorite||r.annotation?.category){
    const meta=el('small',[r.annotation.favorite?'已收藏':'',r.annotation.category].filter(Boolean).join(' · '));
    meta.className='lan-device-meta';name.append(meta);
   }
   summary.append(name,state);panel.append(summary);
   const info=el('dl');info.className='lan-device-facts';
   for(const [family,values] of [['IPv4',r.ipv4],['IPv6',r.ipv6]]){
    if(!values.length)continue;
    const addresses=el('dd');addresses.className='lan-device-addresses';
    for(const value of values)addresses.append(el('code',value));
    info.append(el('dt',family),addresses);
   }
   for(const [name,value] of [['MAC',r.mac],
    ['来源',r.sources.join(' · ')],['首次发现',formatTime(r.firstSeen)],['最近活动',formatTime(r.lastActive)],
    ['分类',r.annotation?.category],['备注',r.annotation?.note]])if(value)info.append(el('dt',name),el('dd',value));
   panel.append(info);
   if(r.addressConflict||r.randomizedPossible){
    const note=el('p',[r.addressConflict?'同一地址由多个 MAC 声明':'',r.randomizedPossible?'本地管理 MAC，可能随设备设置变化':''].filter(Boolean).join(' · '));
    note.className='lan-device-note';panel.append(note);
   }
   const edit=el('button','编辑备注');edit.type='button';edit.className='lan-device-edit';
   edit.setAttribute('aria-label','编辑备注：'+label);
   edit.disabled=!annotationsReadable;
   edit.onclick=()=>begin(r,edit,label);
   const footer=el('div');footer.className='lan-device-footer';footer.append(edit);
   panel.append(footer);next.append(panel);
  }
  if(!visible.length){
   const empty=el('p','暂无符合条件的设备记录。');
   empty.className='lan-device-empty';next.append(empty);
  }
  list.replaceChildren(next);
 }
 function begin(row,opener,deviceName){
  if(editing||dialog.open)return;
  let old;try{old=storage.getItem(LAN_KEY);}catch{return;}
  const itemsBefore=read();if(!itemsBefore)return;
  const header=el('div');header.className='lan-editor-header';
  const title=el('h2','编辑备注');title.id='lan-device-dialog-title';
  const device=el('p',deviceName);device.className='lan-editor-device';
  header.append(title,device);
  const form=el('form');form.className='precision-form lan-device-form';
  const inputs={};
  for(const [key,label,max] of [['name','名称',64],['category','分类',32],['note','备注',160]]){
   const wrap=el('label',label),input=el(key==='note'?'textarea':'input');
   wrap.dataset.field=key;
   if(key==='note')input.rows=3;
   else input.type='text';
   input.name=key;input.maxLength=max;input.value=row.annotation?.[key]??'';
   input.autocomplete='off';
   wrap.append(input);form.append(wrap);inputs[key]=input;
  }
  const options=el('div');options.className='lan-editor-actions';
  const favoriteLabel=el('label','收藏'),favorite=el('input');
  favorite.type='checkbox';favorite.name='favorite';favorite.checked=row.annotation?.favorite===true;
  favoriteLabel.prepend(favorite);favoriteLabel.className='lan-editor-favorite';
  const buttons=el('div');buttons.className='precision-actions';
  const cancel=el('button','取消'),save=el('button','保存');
  cancel.type='button';save.type='submit';save.className='lan-editor-save';buttons.append(cancel,save);
  const feedback=el('p');feedback.className='lan-editor-feedback';feedback.setAttribute('role','alert');feedback.hidden=true;
  options.append(favoriteLabel,buttons);form.append(feedback,options);
  editing={key:row.key,opener};dialog.replaceChildren(header,form);dialog.showModal();inputs.name.focus({preventScroll:true});
  cancel.onclick=endEdit;
  form.onsubmit=event=>{
   event.preventDefault();
   try{
    if(storage.getItem(LAN_KEY)!==old)throw Error('CONFLICT');
    const next={name:inputs.name.value.trim(),note:inputs.note.value.trim(),category:inputs.category.value.trim(),favorite:favorite.checked};
    const saved=writeLanAnnotations(storage,{...itemsBefore,[row.key]:next});
    for(const item of items)item.annotation=saved[item.key]??null;
    notice.textContent='已保存备注。';pendingPaint=true;endEdit();
   }catch(error){
    feedback.hidden=false;
    feedback.textContent=error.message==='CONFLICT'?'备注已在另一页面更新。请取消后重新编辑。':'备注未保存，原有数据仍保留。';
   }
  };
 }
 search.oninput=filter.onchange=paint;
 list.addEventListener('focusout',()=>queueMicrotask(()=>{
  if(pendingPaint&&!list.contains(doc.activeElement))paint();
 }));
 container.append(toolbar,notice,list,dialog);
 return {search,setSearch(value){search.value=value;paint();},update(data){
  if(snapshot===data)return;snapshot=data;
  const annotations=read();
  annotationsReadable=annotations!==null;
  items=mergeLanDevices(data.rows??data.devices,annotations??{});
  const currentKeys=new Set(items.map(item=>item.key));
  for(const key of expanded)if(!currentKeys.has(key))expanded.delete(key);
  if(storage)retainObserved(storage,items);
  if(annotations!==null)notice.textContent=(data.state==='UNAVAILABLE'?'设备来源暂不可用。':data.limited?'设备记录已到采集上限。':'')+
   '租约与邻居记录不等同于在线。未取得可靠的单设备流量计量。';
  if(editing||list.contains(doc.activeElement))pendingPaint=true;
  else paint();
 }};
}
