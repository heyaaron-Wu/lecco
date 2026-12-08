import{validateGroupLayout}from'./group-layout.js';
const fields=new Set(['band','rsrp','rsrq','sinr','arfcn','pci']);
export function displayPreferences(raw={}){return{
 schema:2,theme:['system','light','dark'].includes(raw.theme)?raw.theme:'system',
 homeCards:{clash:raw.homeCards?.clash!==false,cellular:raw.homeCards?.cellular!==false,first:raw.homeCards?.first==='cellular'?'cellular':'clash'},
 wan:{name:typeof raw.wan?.name==='string'?raw.wan.name.trim().replace(/[\x00-\x1f\x7f]/g,'').slice(0,32):'WAN接口',monitor:'wan',showTechnical:raw.wan?.showTechnical!==false},
 proxyLayout:validateGroupLayout(raw.proxyLayout),
 cellularDisplay:{important:[...new Set(Array.isArray(raw.cellularDisplay?.important)?raw.cellularDisplay.important.filter(v=>fields.has(v)):['band','rsrp','sinr'])].slice(0,6),showRadioDetails:raw.cellularDisplay?.showRadioDetails!==false}
};}
export function wanPresentation(raw,name='WAN接口'){const label=name||'WAN接口';const map={WAN_DOWN:['接口未连接','当前 OpenWrt 的 WAN 接口没有建立连接，不一定代表整个网络无法访问互联网。'],WAN_UP:['接口已连接','接口已建立连接；网站可达性需要单独检测。'],UNKNOWN:['接口状态未知','目前不能确认该接口状态。']};const [state,explanation]=map[raw]??map.UNKNOWN;return{label,state,headline:label+state,explanation,raw};}
