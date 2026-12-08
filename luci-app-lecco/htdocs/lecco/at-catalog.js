import {AT_COMMANDS} from './at-commands.js';

export const AT_STANDARD='https://www.etsi.org/deliver/etsi_ts/127000_127099/127007/18.07.00_60/ts_127007v180700p.pdf';
const tested={
 cesq:'已有实机查询结果。量化码只代表当次采样。',
 cereg:'已有实机查询结果。仅在 EPS 值域内解释接入技术。',
 c5greg:'已有实机查询结果。仅代表查询时的 5GS 注册状态。',
 cgmr:'实机返回 OK，未返回修订正文。',
 csq:'实机返回 OK，RSSI 和误码率均未取得。',
};
const returns={
 cesq:'信号质量量化码，未测得时使用标准保留值',
 cereg:'EPS 注册状态，位置和接入技术字段取决于报告模式',
 c5greg:'5GS 注册状态和可选的区域、小区及接入技术字段',
 cgmr:'终端设备报告的修订标识，可能没有正文',
 csq:'RSSI 量化码和误码率',
 cgmi:'终端设备报告的制造商',
 cgmm:'终端设备报告的型号',
 cfun:'当前功能级别',
 cpin:'SIM 需要的 PIN 状态，禁止提交 PIN',
 cops:'当前运营商选择模式及接入技术，运营商名已脱敏',
};

export const AT_CATALOG=Object.freeze(Object.entries(AT_COMMANDS).map(([id,command])=>Object.freeze({
 id,command,parameters:'无',response:returns[id],source:'3GPP TS 27.007 V18.7.0',
 firmware:tested[id]??'已通过隔离执行验证，通信壳固件支持待验证',
 impact:'固定只读查询 · 仅手动执行',
})));

export function appendATCatalog(doc,host){
 const el=(tag,text)=>Object.assign(doc.createElement(tag),text==null?{}:{textContent:text});
 const disclosure=el('details');
 disclosure.className='at-command-reference';
 disclosure.append(el('summary','命令参考'));
 const source=el('a','3GPP TS 27.007 V18.7.0');
 source.href=AT_STANDARD;source.target='_blank';source.rel='noopener noreferrer';
 disclosure.append(el('p','以下为已收录的常用查询。自定义命令需在高级调试中确认，固件支持以实际回执为准。'),source);
 const list=el('dl');
 for(const item of AT_CATALOG){
  const name=el('dt'),description=el('dd');
  name.append(el('code',item.command));
  description.append(el('span',item.response),el('small',item.parameters+'参数 · '+item.impact+' · '+item.firmware));
  list.append(name,description);
 }
 disclosure.append(list);host.append(disclosure);
}
