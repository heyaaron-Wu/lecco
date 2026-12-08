'use strict';

export const EVENT_LIMIT=30;

export function retain_events(rows) {
 return slice(rows, length(rows)>EVENT_LIMIT?length(rows)-EVENT_LIMIT:0);
};

export function append_event(rows, event) {
 // Observer state transitions handle repeated faults and preserve recoveries.
 // Suppress an exact duplicate as well, including duplicate upstream observations.
 for(let prior in rows)
  if(prior.kind===event.kind&&prior.state===event.state&&prior.source===event.source&&
     prior.observedAt===event.observedAt&&prior.detail===event.detail)return false;
 const severity=event.severity??(index(['已恢复','走时恢复','目标探测恢复','已连接','已取得'],event.state)>=0?'INFO':
  index(['已断开','无默认路由'],event.state)>=0?'FAULT':
  index(['代理选择','蜂窝小区','蜂窝制式','系统服务'],event.kind)>=0?'INFO':'WARNING');
 push(rows,{...event,severity});
 if(length(rows)>EVENT_LIMIT)shift(rows);
 return true;
};
