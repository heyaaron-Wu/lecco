'use strict';

// Names are presentation labels, not credentials or connection metadata.
export function selection_label(value) {
 return type(value)=='string'&&length(value)>0&&length(value)<=96&&
  !match(value,/[[:cntrl:]?=&@]|:\/\/|[0-9]{12}|[0-9a-fA-F]{32}/)?value:null;
};
const GROUP_TYPES=['Selector','URLTest','Fallback','LoadBalance','Relay'];
const MAX_DEPTH=8;
export const OBSERVATION_BYTES=131072;
export const RECEIPT_LIMIT=8;

function stable_id(value) {
 return type(value)=='string'&&match(value,/^[0-9a-f]{8}-[0-9a-f]{4}-[46][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/)?value:null;
}

function selected_chain(groups,nodes,name) {
 let chain=[],seen={},key,group;
 for(let i=0;i<MAX_DEPTH;i++){
  key='p:'+name;
  if(seen[key])return {labels:chain,status:'UNRESOLVED'};
  seen[key]=true;
  push(chain,name);
  group=groups[key];
  if(!group)return {labels:chain,status:nodes[key]&&index(GROUP_TYPES,nodes[key].type)<0?'LEAF':'UNRESOLVED'};
  if(index(['LoadBalance','Relay'],group.type)>=0)return {labels:chain,status:'CONNECTION_DEPENDENT'};
  if(!group.selected)return {labels:chain,status:'UNRESOLVED'};
  name=group.selected;
 }
 return {labels:chain,status:'UNRESOLVED'};
}

export function selection_snapshot(packet, mono, wall) {
 const sample=packet?.sample, data=packet?.data;
 if(sample?.reused===true||sample?.stale===true||type(sample?.uptimeMs)!='int'||
    type(sample.startedUptimeMs)!='int'||sample.startedUptimeMs<0||sample.startedUptimeMs>sample.uptimeMs||
    sample.uptimeMs>mono*1000+999||
    mono*1000-sample.uptimeMs>5000||type(data?.groups)!='array'||length(data.groups)>64||
    type(data?.nodes)!='array'||length(data.nodes)>2048)return null;
 let nodes={},groups={};
 for(let node in data.nodes)if(selection_label(node.name))nodes['p:'+node.name]={id:stable_id(node.proxyId),type:node.type};
 for(let group in data.groups){
  if(index(GROUP_TYPES,group.type)<0||!selection_label(group.name)||type(group.members)!='array')continue;
  let members=filter(group.members,member=>nodes['p:'+member]!=null), name=group.name, key='p:'+name;
  if(length(members)!=length(group.members))continue;
  let selected=selection_label(group.selected);
  if(selected&&index(members,selected)<0)selected=null;
  groups[key]={name,type:group.type,selected,id:nodes[key]?.id,members:sort(members)};
 }
 let view={mono,at:wall,sample:sample.uptimeMs,sampleStarted:sample.startedUptimeMs,state:'CURRENT',groups,chains:{},mode:data.mode,coreVersion:data.version};
 for(let key,group in groups)if(group.type=='Selector')view.chains[key]=selected_chain(groups,nodes,group.name);
 return length(sprintf('%J',view))<=OBSERVATION_BYTES?view:null;
};

function same_group(before,after) {
 return before&&after&&before.type===after.type&&before.id===after.id&&
  sprintf('%J',before.members)===sprintf('%J',after.members);
}

function data(kind,group,before,after,chain,observedAt) {
 return {kind:'代理选择',state:kind,source:'Mihomo 原生状态读回',observedAt,
  detail:group.name+'：'+before+' → '+after,
  selection:{group:group.name,groupType:group.type,before,after,chain:chain.labels,
   chainState:chain.status,attribution:'UNATTRIBUTED',evidence:'SAMPLED_STATE'}};
}

export function selection_changes(previous, current) {
 if(previous?.state!='CURRENT'||current?.state!='CURRENT'||
    type(previous.groups)!='object'||type(current.groups)!='object'||
    type(previous.sample)!='int'||current.sample<=previous.sample||current.sample-previous.sample>90000||
    current.at<previous.at||current.mode!==previous.mode||current.coreVersion!==previous.coreVersion)return [];
 let changes=[];
 for(let key,group in current.groups){
  const old=previous.groups[key],chain=current.chains[key],oldChain=previous.chains[key];
  if(group.type!='Selector'||!old?.selected||!group.selected||!chain||!oldChain)continue;
  if(old.selected===group.selected&&chain.status===oldChain.status&&sprintf('%J',chain.labels)===sprintf('%J',oldChain.labels))continue;
  if(!same_group(old,group))continue;
  if(old.selected!==group.selected){
   push(changes,data('外层选中项变化',group,old.selected,group.selected,chain,current.at));
   continue;
  }
  // A lower group changed in the same continuous outer selection. A load balancer,
  // relay or incomplete graph cannot prove an effective exit for a given connection.
  for(let name in slice(chain.labels,1)){
   const edge='p:'+name, before=previous.groups[edge], after=current.groups[edge];
   if(index(oldChain.labels,name)<0||!same_group(before,after))break;
   if(before.selected&&after.selected&&before.selected!==after.selected&&
      index(['Selector','URLTest','Fallback'],after.type)>=0){
    let change=data('嵌套组选中项变化',after,before.selected,after.selected,chain,current.at);
    change.selection.outer=group.name;
    if(index(['URLTest','Fallback'],after.type)>=0)change.selection.evidence='AUTOMATIC_GROUP_STATE';
    push(changes,change);
    break;
   }
  }
 }
 return changes;
};

export function selection_receipt(group, before, after, mono, at) {
 if(!selection_label(group)||!selection_label(before)||!selection_label(after)||before===after)return null;
 return {group,before,after,mono,at};
};

export function selection_control_event(receipt) {
 let group={name:receipt.group,type:'Selector'};
 let event=data('管理操作已读回',group,receipt.before,receipt.after,
  {labels:[receipt.group,receipt.after],status:'UNRESOLVED'},receipt.at);
 event.source='Lecco 管理写入与原生读回';
 event.selection.attribution='CONFIRMED_LECCO_MANUAL';
 event.selection.evidence='CONTROL_READBACK';
 return event;
};

// A receipt proves its own write. A matching sampled state can enrich that event,
// while a different transition in the same time window stays unattributed.
export function join_selection_receipt(change, receipts, minMono, maxMono) {
 const c=change.selection;
 if(c.groupType!='Selector'||change.state!='外层选中项变化')return null;
 const matches=filter(receipts,r=>r.mono>minMono&&r.mono<=maxMono&&r.group===c.group&&
  r.before===c.before&&r.after===c.after);
 if(length(matches)!=1)return null;
 const event=selection_control_event(matches[0]);
 event.selection.chain=c.chain;
 event.selection.chainState=c.chainState;
 return {receipt:matches[0],event};
};

export function selector_event_detail(value) {
 if(type(value)!='object'||!selection_label(value.group)||!selection_label(value.before)||!selection_label(value.after)||
    value.before===value.after||index(['Selector','URLTest','Fallback'],value.groupType)<0||
    index(['LEAF','CONNECTION_DEPENDENT','UNRESOLVED'],value.chainState)<0||
    index(['UNATTRIBUTED','CONFIRMED_LECCO_MANUAL'],value.attribution)<0||
    index(['SAMPLED_STATE','AUTOMATIC_GROUP_STATE','CONTROL_READBACK'],value.evidence)<0||
    (value.attribution==='CONFIRMED_LECCO_MANUAL')!==(value.evidence==='CONTROL_READBACK')||
    type(value.chain)!='array'||!length(value.chain)||length(value.chain)>MAX_DEPTH||
    length(filter(value.chain,v=>!selection_label(v)))||(value.outer!=null&&!selection_label(value.outer)))return null;
 return {group:value.group,groupType:value.groupType,before:value.before,after:value.after,chain:value.chain,
  chainState:value.chainState,attribution:value.attribution,evidence:value.evidence,...(value.outer?{outer:value.outer}:{})};
};

