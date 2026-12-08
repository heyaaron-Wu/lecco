/* Fixed, authorized leaf-only probe; no native group-delay API or state writes. */
'use strict';
const SCHEMA='LECCO-PROXY-CONTROL-1';
function need(v,s){if(!v)die(s);}
export function probe_leaf(io,req){
 let p=io.get('proxies'),g=p?.proxies?.[req.group],n=p?.proxies?.[req.name];
 need(type(g?.all)=='array'&&length(g.all)<=2048&&index(g.all,req.name)>=0,'MEMBER_NOT_ALLOWED');
 const leaf=['Direct','Socks5','Http','Shadowsocks','ShadowsocksR','Vmess','Vless','Trojan','Snell','Hysteria','Hysteria2','WireGuard','Tuic','AnyTLS','SSH','SS','SSR'];
 need(!req.proxyId||n?.id===req.proxyId,'STATE_CHANGED');
 need(type(n)=='object'&&n.all==null&&index(leaf,n.type)>=0,'LEAF_REQUIRED');
 let before=g,config=io.get('configs');need(type(before?.now)=='string'&&index(g.all,before.now)>=0&&index(['rule','global','direct'],config?.mode)>=0,'SCHEMA');
 let result=null,failed=false;try{result=io.measure(req.group,req.name);}catch(e){failed=true;}
 let post=null,cfgAfter=null;try{post=io.get('proxies');cfgAfter=io.get('configs');}catch(e){die('READBACK_UNAVAILABLE');}let after=post?.proxies?.[req.group],proxyAfter=post?.proxies?.[req.name];need(proxyAfter?.id===n.id&&proxyAfter?.type===n.type&&proxyAfter.all==null&&(proxyAfter?.['provider-name']??null)===(n['provider-name']??null),'STATE_CHANGED');need(after?.now===before.now&&after?.type===before.type&&type(after?.all)=='array'&&length(after.all)<=2048&&index(after.all,req.name)>=0&&cfgAfter?.mode===config.mode,'STATE_CHANGED');
 for(let name,group in p.proxies){if(type(group.all)=='array'){let current=post?.proxies?.[name];need(type(current?.all)=='array'&&current.type===group.type&&current.now===group.now,'STATE_CHANGED');}}
 need(!failed&&type(result)=='object'&&length(keys(result))==1&&type(result.delay)=='int'&&result.delay>=0&&result.delay<=1500,'DELAY_FAILED');
 return {schema:SCHEMA,action:'delay',group:req.group,name:req.name,delayMs:result.delay,selectionUnchanged:true,modeUnchanged:true,conditions:{url:'https://www.gstatic.com/generate_204',timeoutMs:1500,expectedStatus:204},identityConfidence:req.proxyId?'MIHOMO_OBJECT_GENERATION':'TRANSACTION_ONLY',...(req.proxyId?{proxyId:req.proxyId}:{})};
};
