// Presentation only: never resolves a Rule choice into a universal exit or issues requests.
import {describeGroupLayout} from './group-layout.js';
export const modeLabel = mode => ({rule:'规则模式（Rule）',global:'全局模式（Global）',direct:'直连模式（Direct）'}[mode]??'模式未知');
const GROUP_TYPES=new Set(['Selector','URLTest','Fallback','LoadBalance','Relay']);
const LEAF_TYPES=new Set(['Socks5','Http','Shadowsocks','ShadowsocksR','Vmess','Vless','Trojan','Snell','Hysteria','Hysteria2','WireGuard','Tuic','AnyTLS','SSH','SS','SSR']);
const clean = v => typeof v==='string'&&v.length>0&&v.length<=128&&!/[\x00-\x1f\x7f]/.test(v);
const uuid = v => typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[46][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(v);
const identities = new WeakMap();
function computeIdentity(data,name) {
 const descriptor=describeGroupLayout(data).find(d=>d.name===name&&d.type==='Selector');
 if(!descriptor?.id||!Array.isArray(descriptor.group.members)||!descriptor.group.members.length)return null;
 const nodes=new Map((data.nodes??[]).map(n=>[n.name,n]));
 const members=[...new Set(descriptor.group.members)].sort().map(key=>{
  const node=nodes.get(key);
  return node?[key,node.type,uuid(node.proxyId)?node.proxyId:null]:null;
 });
 if(members.includes(null))return null;
 const identity=JSON.stringify([descriptor.id,descriptor.guard,members]);
 return identity.length<=65536?identity:null;
}
export function summaryGroupIdentity(data,name) {
 if(!data||typeof data!=='object')return null;
 if(!identities.has(data))identities.set(data,new Map());
 const values=identities.get(data);
 if(!values.has(name))values.set(name,computeIdentity(data,name));
 return values.get(name);
}
export function projectSelectorSummary(result,{preferredGroup='',preferredIdentity,now=Date.now(),maxAgeMs=15000}={}) {
 const unavailable=(quality,status,reason)=>({quality,status,reason,headline:'—',selection:null,selectionLabel:'当前选择的节点',choices:[],group:null,mode:null,modeText:'模式未知',counts:'',kind:null,scope:'未取得当前可信选择'});
 const code=result?.error?.message??result?.error?.code;
 if(code){const state={PERMISSION:'权限不足',AUTH:'身份认证失败',DISABLED:'Lecco已停用',SCHEMA:'响应无法解析',CLEANUP_FAILED:'会话清理未确认'}[code],hadLast=!!result.last?.data;return unavailable(state?'error':hadLast?'stale':'error',state??(hadLast?'数据已过期':({TIMEOUT:'读取超时',BUSY:'暂时繁忙',RATE_LIMIT:'读取限频'}[code]??'读取失败')),code);}
 if(!result?.data)return unavailable('loading','等待数据','NO_DATA');
 if(!Number.isFinite(result.at)||result.at>now+1000||now-result.at>maxAgeMs||result.sourceSample?.stale||(result.sourceSample?.ageMs??0)>maxAgeMs)return unavailable('stale','数据已过期','STALE_SAMPLE');
 const d=result.data;if(!Array.isArray(d.groups)||!Array.isArray(d.nodes)||!['rule','global','direct'].includes(d.mode)||!Number.isSafeInteger(d.connections)||d.connections<0)return unavailable('error','组结构无法解析','SCHEMA');
 if(d.nodes.some(n=>!n||!clean(n.name))||new Set(d.nodes.map(n=>n.name)).size!==d.nodes.length)return unavailable('error','节点名称不唯一或无效','AMBIGUOUS_NODE');
 const names=new Set(d.groups.map(g=>g.name));if(names.size!==d.groups.length)return unavailable('error','组结构无法解析','DUPLICATE_GROUP');
 const selectors=d.groups.filter(g=>g.type==='Selector'&&clean(g.name));
 const base={quality:'current',status:'运行中',reason:null,headline:'—',selection:null,selectionLabel:'当前选择的节点',choices:selectors.map(g=>g.name),group:null,mode:d.mode,modeText:modeLabel(d.mode),counts:d.groups.length+' 个策略组 · '+d.connections+' 个连接',kind:null,scope:'只表示指定Selector当前选中项，不是全部连接的最终出口'};
 if(!selectors.length)return {...base,quality:'unresolved',status:preferredGroup?'待确认':'没有手动Selector',reason:'NO_SELECTOR'};
 const g=preferredGroup?selectors.find(g=>g.name===preferredGroup):selectors.length===1?selectors[0]:null;
 if(!g)return {...base,quality:'unresolved',status:preferredGroup?'待确认':base.status,
  headline:preferredGroup?'关注组已不可用':'请选择展示策略组',reason:preferredGroup?'GROUP_MISSING':'MULTIPLE_SELECTORS'};
 const identity = summaryGroupIdentity(d,g.name);
 if(preferredGroup&&(!identity||preferredIdentity!==identity))return {
  ...base,quality:'unresolved',status:'待确认',headline:'请重新确认首页展示组',
  reason:'IDENTITY_CONFIRMATION',scope:'原展示偏好已保留。在设置中确认当前策略组后恢复展示。'
 };
 if(!clean(g.selected)||!Array.isArray(g.members)||!g.members.every(clean)||!g.members.includes(g.selected)||g.selected===g.name)return {...base,group:g.name,quality:'unresolved',status:'当前选择无法解析',reason:'MEMBER_UNRESOLVED'};
 const nested=d.groups.find(n=>n.name===g.selected),rawNode=d.nodes.find(n=>n.name===g.selected);
 if(nested&&rawNode&&nested.type!==rawNode.type)return {...base,group:g.name,quality:'unresolved',status:'代理组结构冲突',reason:'GROUP_NODE_MISMATCH'};
 const node=rawNode??nested;
 if(!node)return {...base,group:g.name,quality:'unresolved',status:'当前选择无法解析',reason:'NODE_UNRESOLVED'};
 if(GROUP_TYPES.has(node.type)&&!nested)return {...base,group:g.name,quality:'unresolved',status:'代理组结构无法解析',reason:'GROUP_UNRESOLVED'};
 const kind=nested?'group':node.type==='Direct'?'direct':node.type==='Reject'?'reject':LEAF_TYPES.has(node.type)?'node':'unknown';
 const routing=d.mode==='rule'?'Rule按规则分流，不代表所有连接的唯一代理出口。':d.mode==='direct'?'当前为直连模式，这个组选中项不代表流量经过它。':'只展示指定组选择，不推断每条连接的实际出口。';
 return {...base,group:g.name,headline:g.selected,selection:g.selected,kind,identityConfirmed:uuid(node.proxyId),selectionLabel:kind==='group'?'当前选中的代理组':kind==='node'?(uuid(node.proxyId)?'当前选择的节点':'当前选中项（身份待确认）'):'当前选中项',scope:'Selector：'+g.name+'。'+(kind==='group'?'选中项仍是代理组，未推断最终节点。':kind==='unknown'?'节点类型尚未解析，不推断最终节点。':kind==='node'&&!uuid(node.proxyId)?'节点原生身份未确认；这里只展示本次选中名称。':'')+routing};
}
