'use strict';
import {selection_snapshot,selection_changes,selection_label,selection_receipt,selection_control_event,join_selection_receipt,selector_event_detail} from 'lecco.selector-observation';
import {create_proxy_control} from 'lecco.proxy-control';
import {append_event} from 'lecco.precision-events';
import * as fs from 'fs';
import {request} from 'lecco.precision-action';
import {validate_offline} from 'lecco.maintenance-backup';

function check(name,value) {
 if(!value)die(name);
 print('PASS ',name,'\n');
}
const wall=1796590000;
function state(t,selected,child,options) {
 options=options??{};
 const packet={sample:{uptimeMs:t*1000-10,startedUptimeMs:t*1000-25,reused:options.reused},data:{mode:options.mode??'rule',version:'alpha-test',
  groups:[{name:'Discussion',type:'Selector',selected,members:options.members??['Leaf','Streaming']},
          {name:'Streaming',type:options.childType??'URLTest',selected:child,members:['Leaf','Other']}],
  nodes:[{name:'Discussion',type:'Selector',proxyId:options.groupId??null},
   {name:'Streaming',type:'URLTest'},{name:'Leaf',type:'Shadowsocks'},{name:'Other',type:'Vmess'}]}};
 return selection_snapshot(packet,t,wall+t);
}
const base=state(20,'Streaming','Leaf');
const external=state(35,'Leaf','Leaf');
const nested=state(35,'Streaming','Other');
check('stable refresh',!length(selection_changes(base,state(35,'Streaming','Leaf'))));
check('one external selection',length(selection_changes(base,external))==1);
const direct=selection_changes(base,external)[0];
check('external source unproven',direct.selection.attribution=='UNATTRIBUTED'&&direct.selection.chainState=='LEAF');
const inner=selection_changes(base,nested)[0];
check('nested automatic group state without attribution',inner.state=='嵌套组选中项变化'&&inner.selection.group=='Streaming'&&
 inner.selection.outer=='Discussion'&&inner.selection.evidence=='AUTOMATIC_GROUP_STATE'&&inner.selection.attribution=='UNATTRIBUTED'&&inner.selection.chain[2]=='Other');
check('group rebuilt baseline',!length(selection_changes(base,state(35,'Leaf','Leaf',{groupId:'e7820b90-2612-4cf3-8a58-bff57e25123b'}))));
check('changed membership is not a node event',!length(selection_changes(base,state(35,'Leaf','Leaf',{members:['Leaf']}))));
check('membership reorder is stable',length(selection_changes(base,state(35,'Leaf','Leaf',{members:['Streaming','Leaf']})))==1);
check('reused sample is ignored',state(35,'Leaf','Leaf',{reused:true})==null);
check('stale gap is not attributed',!length(selection_changes(base,state(111,'Leaf','Leaf'))));
check('failed read resets baseline',!length(selection_changes({state:'UNAVAILABLE'},external)));
check('mode boundary resets baseline',!length(selection_changes(base,state(35,'Leaf','Leaf',{mode:'direct'}))));
check('connection-dependent group not resolved',state(35,'Streaming','Leaf',{childType:'LoadBalance'}).chains['p:Discussion'].status=='CONNECTION_DEPENDENT');
check('configuration-looking labels rejected',selection_label('https://example.com/?token=local')==null&&
 selection_label('Secret=0123456789012')==null&&selection_label('🇭🇰 test')!=null);
const receipt=selection_receipt('Discussion','Streaming','Leaf',30000,wall+30);
const unrelated=selection_receipt('Discussion','Other','Leaf',31000,wall+31);
check('time proximity alone insufficient',join_selection_receipt(direct,[unrelated],base.sample,external.sampleStarted)==null);
check('exact single authorized write receipt',join_selection_receipt(direct,[receipt,unrelated],base.sample,external.sampleStarted)?.event.selection.attribution=='CONFIRMED_LECCO_MANUAL');
check('identical multiple receipts do not attribute the sample',join_selection_receipt(direct,[receipt,receipt],base.sample,external.sampleStarted)==null);
const during=selection_receipt('Discussion','Streaming','Leaf',external.sampleStarted+1,wall+35);
check('overlapping read does not attribute the observation',join_selection_receipt(direct,[during],base.sample,external.sampleStarted)==null);
check('journal event independent of browser refresh',selection_control_event(receipt).selection.evidence=='CONTROL_READBACK');
check('structured fields survive existing backup roundtrip',json(validate_offline('eventArchive',{section:'eventArchive',version:1,
  value:[direct],exportedAt:wall+40,restoreMode:'OFFLINE'})).events[0].selection.chain[1]=='Leaf');
let rejected=false;
try{validate_offline('eventArchive',{section:'eventArchive',version:1,
 value:[{...direct,selection:{...direct.selection,token:'synthetic'}}],exportedAt:wall+40,restoreMode:'OFFLINE'});}catch(e){rejected=true;}
check('backup rejects extra nested fields',rejected&&!selector_event_detail({...direct.selection,chain:['https://example.com/secret']}));
let rows=[];
for(let i=0;i<34;i++)append_event(rows,{...direct,observedAt:wall+i});
check('event cap',length(rows)==30&&rows[0].observedAt==wall+4);
check('identical event dedup',!append_event(rows,{...direct,observedAt:wall+33}));
let uncertain=[],notes=[],writes=[],current='Streaming',rejectWrite=false;
const g=()=>({type:'Selector',now:current,all:['Streaming','Leaf']});
const run=create_proxy_control({enabled:()=>true,authorized:()=>true,acquire:()=>()=>{},
 get:(op)=>op=='proxies'?{proxies:{Discussion:g()}}:g(),
 write:(op,group,target)=>{push(writes,target);if(rejectWrite)return 503;current=target;return 204;},
 noteSelection:(group,before,after)=>push(notes,[group,before,after]),
 noteSelectionFailure:(group,target,result)=>push(uncertain,[group,target,result])});
check('read paths cause no control receipts',!run({action:'status'}).error&&!length(notes)&&!length(writes));
check('same node causes no control receipt',run({action:'select',group:'Discussion',name:'Streaming'}).noop===true&&!length(notes)&&!length(writes));
check('verified native write only creates receipt',!run({action:'select',group:'Discussion',name:'Leaf'}).error&&
 length(notes)==1&&notes[0][1]=='Streaming'&&notes[0][2]=='Leaf');
rejectWrite=true;
check('failed write no confirmed receipt',run({action:'select',group:'Discussion',name:'Streaming'}).error&&length(notes)==1);
check('only the refused execution is recorded as unconfirmed',length(uncertain)==1&&uncertain[0][0]=='Discussion'&&uncertain[0][2]=='UPSTREAM');
const body=sprintf('%J',{action:'streaming-unlock',args:{}});
let invoked=0;
let env={HTTPS:'on',SERVER_PORT:'443',SERVER_ADDR:'192.0.2.1',HTTP_HOST:'192.0.2.1',
 HTTP_ORIGIN:'https://192.0.2.1',HTTP_SEC_FETCH_SITE:'same-origin',REQUEST_METHOD:'POST',
 CONTENT_TYPE:'application/json; profile="lecco-control-1"',CONTENT_LENGTH:sprintf('%d',length(body)),
 HTTP_COOKIE:'sysauth_https=aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',REMOTE_ADDR:'192.0.2.2'};
const discovery={enabled:()=>true,authorize:()=>true,streaming:()=>{invoked++;return {state:'AVAILABLE'};}};
check('dashboard action remains HTTPS only',request({...env,HTTPS:'off'},body,discovery).error.code=='PERMISSION'&&invoked==0);
check('dashboard action requires an authorized session',request(env,body,{...discovery,authorize:()=>false}).error.code=='PERMISSION'&&invoked==0);
check('management status is read once on explicit action',request(env,body,discovery).data.state=='AVAILABLE'&&invoked==1);
const large={sample:{startedUptimeMs:39000,uptimeMs:39500},data:{mode:'rule',version:'alpha-test',groups:[],nodes:[]}};
let members=[];
for(let i=0;i<119;i++){let name='Sample node '+i;push(large.data.nodes,{name,type:'Shadowsocks'});push(members,name);}
for(let i=0;i<24;i++){
 let name='Observed group '+i;
 push(large.data.nodes,{name,type:'Selector'});
 push(large.data.groups,{name,type:'Selector',selected:members[0],members});
}
function uptime(){return +split(fs.readfile('/proc/uptime',128),' ')[0];}
let started=uptime(),snapshot;
for(let i=0;i<5;i++)snapshot=selection_snapshot(large,40,wall+40);
let elapsed=uptime()-started;
let bytes=length(sprintf('%J',snapshot));
check('24 groups and 119 members per group fit bounded observation',length(keys(snapshot.groups))==24&&bytes<=131072);
print('METRIC snapshot_fixture_bytes=',bytes,' loops=5 elapsed_seconds=',elapsed,'\n');
print('SELECTOR_NATIVE_PASS\n');

