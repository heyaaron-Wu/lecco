import{createSettingsFeedback}from'./settings-feedback.js';
import{createSettingsDisclosures}from'./settings-disclosure.js';
import{REACHABILITY_TARGETS,validateReachabilityTargets}from'./reachability.js';
import{orderedGroupDescriptors,moveGroupPreference,reorderGroupPreference,toggleGroupHidden}from'./group-layout.js';
export function createSettingsCenter(host,{prefs,commit,onChange=()=>{}}){
 const d=host.ownerDocument,make=(tag,text,cls)=>{const n=d.createElement(tag);if(text!==undefined)n.textContent=text;if(cls)n.className=cls;return n;};
 const disclosure=createSettingsDisclosures(host),notices=createSettingsFeedback(host);let navEpoch=0;
 let data=null,groupSignature='',dragged=null;const feedback=host.querySelector('#settings-feedback');
 const save=(kind,message='显示偏好已保存到当前浏览器。',where=feedback)=>{const saved=commit()!==false;onChange(kind);notices.show(where,saved?message:'偏好未写入，设置仅本次有效。',saved?'success':'warning');return saved;};
 function checkbox(parent,label,checked,change){const row=make('label',undefined,'setting-check'),n=make('input');n.type='checkbox';n.checked=checked;n.addEventListener('change',()=>change(n.checked));row.append(n,make('span',label));parent.append(row);return n;}
 const home=host.querySelector('#settings-home-content');
 checkbox(home,'首页显示 OpenClash 摘要',prefs.homeCards.clash,v=>{prefs.homeCards.clash=v;save('display');});
 checkbox(home,'首页显示蜂窝信号摘要',prefs.homeCards.cellular,v=>{prefs.homeCards.cellular=v;save('display');});
 const firstLabel=make('label','首页服务摘要顺序','setting-field'),firstSelect=make('select');for(const[v,t]of [['clash','OpenClash在前'],['cellular','蜂窝网络在前']])firstSelect.append(Object.assign(make('option',t),{value:v}));firstSelect.value=prefs.homeCards.first;firstSelect.addEventListener('change',()=>{prefs.homeCards.first=firstSelect.value;save('display');});firstLabel.append(firstSelect);home.append(firstLabel);
 const wanSection=host.querySelector('#settings-wan-content');
 const wan=make('label','接口显示名称','setting-field'),wanName=make('input');wanName.type='text';wanName.maxLength=32;wanName.value=prefs.wan.name;wanName.placeholder='WAN接口';wanName.setAttribute('aria-label','WAN显示名称');wanName.addEventListener('change',()=>{prefs.wan.name=wanName.value.trim();save('display');});wan.append(wanName);wanSection.append(wan);
 const monitor=make('label','监测来源','setting-field'),monitorSelect=make('select');monitorSelect.append(Object.assign(make('option','wan · 当前只读来源'),{value:'wan'}));monitorSelect.value='wan';monitor.append(monitorSelect);wanSection.append(monitor,make('p','只调整显示，不修改网络。其他接口尚未接入，不能在此伪装成已监测。','setting-help'));
 checkbox(wanSection,'在WAN卡片中提供接口技术详情',prefs.wan.showTechnical,v=>{prefs.wan.showTechnical=v;save('display');});
 const radio=host.querySelector('#settings-cellular-fields');for(const [key,label]of [['band','频段'],['rsrp','接收信号 RSRP'],['rsrq','信号质量 RSRQ（原值）'],['sinr','信号与干扰 SINR（原值）'],['arfcn','信道编号 ARFCN'],['pci','小区标识 PCI']])checkbox(radio,label,prefs.cellularDisplay.important.includes(key),v=>{prefs.cellularDisplay.important=v?[...new Set([...prefs.cellularDisplay.important,key])]:prefs.cellularDisplay.important.filter(x=>x!==key);save('cellular');});
 checkbox(host.querySelector('#settings-cellular-content'),'默认展开无线频段与标识',prefs.cellularDisplay.showRadioDetails,v=>{prefs.cellularDisplay.showRadioDetails=v;save('cellular');});
 const targets=host.querySelector('#settings-targets');
 const openTargets=new Set();
 function renderTargets(focusId){
  const anchor=focusId&&[...targets.children].find(n=>n.dataset.targetSlot===focusId),oldTop=anchor?.getBoundingClientRect().top,pageY=d.defaultView.scrollY;
  targets.replaceChildren();const values=prefs.reachabilityTargets;
  for(const[i,t]of values.entries()){
   const row=make('details',undefined,'setting-target-row setting-item');row.dataset.targetSlot=t.id;row.open=openTargets.has(t.id)||t.id===focusId;
   const summary=make('summary'),copy=make('span',undefined,'setting-item-copy'),title=make('strong',t.name),hint=make('small',new URL(t.url).hostname),badge=make('span',t.hidden?'已隐藏':'显示中','setting-item-badge');copy.append(title,hint);summary.append(copy,badge);
   row.addEventListener('toggle',()=>{if(row.open)openTargets.add(t.id);else openTargets.delete(t.id);});
   const body=make('div',undefined,'setting-item-body');
   const nameField=make('label','显示名称','setting-field'),name=make('input');name.type='text';name.value=t.name;name.maxLength=40;name.setAttribute('aria-label','检测名称 '+t.id);nameField.append(name);
   const presetField=make('label','目标预设','setting-field'),resource=make('select');resource.setAttribute('aria-label','HTTPS检测资源 '+t.id);
   for(const x of REACHABILITY_TARGETS){const o=make('option',x.name+' · '+new URL(x.url).hostname);o.value=x.id;resource.append(o);}resource.append(Object.assign(make('option','自定义HTTPS网址'),{value:'custom'}));resource.value=t.preset??REACHABILITY_TARGETS.find(v=>v.url===t.url)?.id??'custom';presetField.append(resource);
   const urlField=make('label','实际检测URL','setting-field target-url-field'),url=make('input');url.type='url';url.maxLength=1024;url.value=t.url;url.spellcheck=false;url.setAttribute('aria-label','实际检测URL '+t.id);urlField.append(url);
   const actual=make('small','当前目标：'+t.url,'setting-help target-actual-url'),local=make('p','','setting-help target-feedback');local.setAttribute('role','status');
   function apply(next,message){const checked=validateReachabilityTargets(next);if(!checked.ok){notices.show(local,checked.error,'error');url.setAttribute('aria-invalid','true');return false;}url.removeAttribute('aria-invalid');prefs.reachabilityTargets=checked.targets;save('reachability',message,local);const now=prefs.reachabilityTargets.find(v=>v.id===t.id);title.textContent=now.name;hint.textContent=new URL(now.url).hostname;badge.textContent=now.hidden?'已隐藏':'显示中';actual.textContent='当前目标：'+now.url;return true;}
   name.addEventListener('change',()=>{const next=prefs.reachabilityTargets.map(v=>({...v}));next.find(v=>v.id===t.id).name=name.value;apply(next,'名称已保存；检测网址未改变。');});
   resource.addEventListener('change',()=>{if(resource.value==='custom'){url.focus({preventScroll:true});url.select();notices.hint(local,'输入公开HTTPS网址后保存。');return;}const selected=REACHABILITY_TARGETS.find(v=>v.id===resource.value);const next=prefs.reachabilityTargets.map(v=>({...v})),current=next.find(v=>v.id===t.id);current.preset=selected.id;current.url=selected.url;if(apply(next,'预设网址已保存；未开始检测。'))url.value=selected.url;});
   const controls=make('div',undefined,'setting-row-actions target-actions'),saveURL=make('button','保存网址');saveURL.type='button';saveURL.className='primary';saveURL.setAttribute('aria-label','保存检测网址 '+t.id);
   function saveURLValue(){const next=prefs.reachabilityTargets.map(v=>({...v})),current=next.find(v=>v.id===t.id);current.url=url.value.trim();delete current.preset;if(apply(next,'网址已保存；未开始检测。')){url.value=prefs.reachabilityTargets.find(v=>v.id===t.id).url;resource.value=prefs.reachabilityTargets.find(v=>v.id===t.id).preset??'custom';}}
   saveURL.addEventListener('click',saveURLValue);url.addEventListener('keydown',e=>{if(e.key==='Enter'&&!e.isComposing){e.preventDefault();saveURLValue();}});controls.append(saveURL);
   checkbox(controls,'显示',!t.hidden,v=>{apply(prefs.reachabilityTargets.map(x=>x.id===t.id?{...x,hidden:!v}:x),'显示偏好已保存。');});
   for(const[label,delta]of[['上移',-1],['下移',1]]){const b=make('button',delta<0?'↑':'↓');b.type='button';b.title=label;b.disabled=i+delta<0||i+delta>=values.length;b.setAttribute('aria-label',label+'检测目标 '+t.name);b.addEventListener('click',()=>{const next=prefs.reachabilityTargets.slice();[next[i],next[i+delta]]=[next[i+delta],next[i]];if(apply(next,'目标顺序已保存。'))renderTargets(t.id);});controls.append(b);}
   const close=make('button','收起');close.type='button';close.addEventListener('click',()=>{row.open=false;summary.focus({preventScroll:true});});controls.append(close);
   body.append(nameField,presetField,urlField,controls,actual,local);row.append(summary,body);targets.append(row);
  }
  if(focusId){const row=[...targets.children].find(n=>n.dataset.targetSlot===focusId);if(oldTop!==undefined&&row)d.defaultView.scrollTo({top:Math.max(0,pageY+row.getBoundingClientRect().top-oldTop),behavior:'instant'});row?.querySelector('summary')?.focus({preventScroll:true});}
 }
 host.querySelector('#targets-reset').addEventListener('click',()=>{prefs.reachabilityTargets=REACHABILITY_TARGETS.map(x=>({...x}));save('reachability','已恢复默认资源；冷却时间保留。');renderTargets();});renderTargets();
 const list=host.querySelector('#settings-group-layout');
 function focusGroup(id,selector='button:last-child'){[...list.children].find(n=>n.dataset.groupLayoutId===id)?.querySelector(selector)?.focus({preventScroll:true});}
 function renderGroups(){list.replaceChildren();if(!data){list.append(make('p','等待读取策略组；不会为设置额外发起请求。','setting-help'));return;}
  const all=orderedGroupDescriptors(data,prefs.proxyLayout,{includeHidden:true});groupSignature=JSON.stringify(all.map(g=>[g.id,g.name,g.type]));for(const [i,g]of all.entries()){
   const row=make('div',undefined,'setting-group-row');row.dataset.groupLayoutId=g.id??'';
   const handle=make('button','↕','group-drag-handle');handle.type='button';handle.draggable=!!g.id;handle.disabled=!g.id;handle.setAttribute('aria-label','拖动排序 '+g.name);handle.title='桌面拖动；也可使用上下移动';handle.addEventListener('dragstart',e=>{dragged=g.id;e.dataTransfer?.setData('text/plain',g.id);if(e.dataTransfer)e.dataTransfer.effectAllowed='move';});handle.addEventListener('dragend',()=>{dragged=null;});
   row.addEventListener('dragover',e=>{if(dragged&&g.id)e.preventDefault();});row.addEventListener('drop',e=>{e.preventDefault();if(!dragged||!g.id)return;prefs.proxyLayout=reorderGroupPreference(data,prefs.proxyLayout,dragged,g.id);dragged=null;save('groups','策略组显示顺序已更新，实际节点选择不变。');renderGroups();focusGroup(g.id);});
   const title=make('div',undefined,'setting-group-name');title.append(make('strong',g.name),make('small',g.type+(g.id?(g.hidden?' · 已隐藏':' · 显示中'):' · 身份不唯一，偏好未应用'),'setting-help'));
   const actions=make('div',undefined,'setting-row-actions');const check=checkbox(actions,'显示',!g.hidden,v=>{prefs.proxyLayout=toggleGroupHidden(prefs.proxyLayout,g.id,!v);save('groups',g.name+(v?' 已重新显示。':' 已隐藏；搜索仍可找到。'));renderGroups();focusGroup(g.id,'input');});check.disabled=!g.id;
   for(const [label,delta]of [['上移',-1],['下移',1]]){const b=make('button',delta<0?'↑':'↓');b.type='button';b.title=label;b.disabled=!g.id||i+delta<0||i+delta>=all.length;b.setAttribute('aria-label',label+'策略组 '+g.name);b.addEventListener('click',()=>{prefs.proxyLayout=moveGroupPreference(data,prefs.proxyLayout,g.id,delta);save('groups','策略组显示顺序已更新，实际节点选择不变。');renderGroups();focusGroup(g.id);});actions.append(b);}
   row.append(handle,title,actions);list.append(row);
  }
 }
 host.querySelector('#groups-reset').addEventListener('click',()=>{prefs.proxyLayout={order:[],hidden:[]};save('groups','已恢复全部策略组的默认顺序和显示，实际节点选择不变。');renderGroups();});renderGroups();
 function itemEditor(parent,title,summary,nodes){const item=make('details',undefined,'setting-item'),head=make('summary'),copy=make('span',undefined,'setting-item-copy'),body=make('div',undefined,'setting-item-body');copy.append(make('strong',title),make('small',summary));head.append(copy);body.append(...nodes);item.append(head,body);parent.append(item);return item;}
 const homeNodes=[...home.children];itemEditor(home,'首页卡片','内容与显示顺序',homeNodes.slice(0,3));itemEditor(home,'WAN显示','名称、来源与技术详情',homeNodes.slice(3));
 const clashSection=host.querySelector('#settings-clash .settings-section-body'),selectorLabel=host.querySelector('#clash-summary-group-label');if(selectorLabel){const item=itemEditor(clashSection,'首页展示组','只改变摘要，不切换节点',[selectorLabel,selectorLabel.nextElementSibling]);clashSection.insertBefore(item,clashSection.firstChild);}
 const pluginForm=host.querySelector('#plugin-form');if(pluginForm){const parent=pluginForm.parentNode,item=itemEditor(parent,'新增或编辑快捷入口','仅保存本浏览器链接',[pluginForm,pluginForm.nextElementSibling,pluginForm.nextElementSibling.nextElementSibling]);item.id='plugin-entry-editor';parent.insertBefore(item,parent.firstChild);}
 const nav=host.querySelector('.settings-nav');nav?.addEventListener('click',async e=>{const b=e.target.closest('[data-settings-section]');if(!b)return;const section=host.querySelector('#'+b.dataset.settingsSection),epoch=++navEpoch;if(section){await disclosure.setOpen(section,true);if(epoch!==navEpoch||section.dataset.expanded!=='true')return;section.scrollIntoView({block:'start',behavior:d.defaultView.matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'});section.querySelector('summary')?.focus({preventScroll:true});}});
 return{settle(){disclosure.settle();notices.clearSuccess();},clearSuccess:notices.clearSuccess,notify:notices.show,destroy(){notices.destroy();disclosure.destroy();},updateMihomo(value){data=value;const all=orderedGroupDescriptors(data,prefs.proxyLayout,{includeHidden:true}),signature=JSON.stringify(all.map(g=>[g.id,g.name,g.type]));if(signature!==groupSignature){groupSignature=signature;renderGroups();}},refreshGroups:renderGroups};
}
