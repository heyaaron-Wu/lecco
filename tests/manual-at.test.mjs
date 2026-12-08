import assert from 'node:assert/strict';
import {test} from 'node:test';
import {parseManualResult} from '../luci-app-lecco/htdocs/lecco/manual-at.js';
import {AT_COMMANDS,classifyAT,terminalCommand} from '../luci-app-lecco/htdocs/lecco/at-commands.js';
import {AT_CATALOG} from '../luci-app-lecco/htdocs/lecco/at-catalog.js';

test('typed commands resolve to the same ten fixed canonical IDs as presets', () => {
 assert.equal(Object.keys(AT_COMMANDS).length,10);
 for(const [id,command] of Object.entries(AT_COMMANDS))
  assert.deepEqual(classifyAT(' '+command.toLowerCase()+' '),{kind:'READ_ONLY',id,command});
});

test('network configuration and unconfirmed meanings remain distinct', () => {
 for(const command of ['AT+CFUN=1','AT+COPS=0','AT+CPIN=1234','ATZ','ATE0','ATD123'])
  assert.deepEqual(classifyAT(command),{kind:'CONFIGURATION'});
 for(const command of ['AT+CGSN','AT+VENDOR?','AT+COPS=?','AT+CFUN','AT'])
  assert.deepEqual(classifyAT(command),{kind:'UNKNOWN'});
});

test('multiline, chained, and malformed text never produces an executable ID', () => {
 for(const command of ['AT+CSQ\nAT+CPIN?','AT+CSQ;ATZ','AT+CSQ\\r','AT +CSQ','ＡＴ＋ＣＳＱ','A'.repeat(81),null])
  assert.deepEqual(classifyAT(command),{kind:'INVALID'});
});

test('CESQ preserves quantization intervals and marks unavailable fields', () => {
 const values=Object.fromEntries(parseManualResult('cesq','+CESQ: 99,99,255,255,26,42,255,90,61\nOK'));
 assert.equal(values['LTE RSRP'],'[-99, -98) dBm');
 assert.equal(values['NR SS-RSRP'],'[-67, -66) dBm');
 assert.equal(values['NR SS-RSRQ'],'未取得');
 assert.equal(values['NR SS-SINR'],'[7, 7.5) dB');
 assert.deepEqual(parseManualResult('cesq','+CESQ: 99,99,bad,255,26,42\nOK'),[]);
});

test('registration is explicit; sanitized cell identifiers are never interpreted', () => {
 assert.deepEqual(parseManualResult('c5greg','+C5GREG: 2,5,"[redacted]","[redacted]",11\nOK'),
  [['注册状态','漫游'],['接入技术码','11'],['本次查询的接入技术','NR 接入 5GC']]);
 assert.deepEqual(parseManualResult('cereg','+CEREG: 2,1\nERROR'),[]);
});

test('CGMR describes the reported revision without assigning its component', () => {
 assert.deepEqual(parseManualResult('cgmr','+CGMR: TEST_R1.2.3\nOK'),[['设备所报修订','TEST_R1.2.3']]);
 assert.deepEqual(parseManualResult('cgmr','unlabeled\nOK'),[]);
});

test('expanded queries retain reported fields and do not interpret redacted operator text', () => {
 assert.deepEqual(parseManualResult('csq','+CSQ: 21,99\nOK'),[['RSSI','-71 dBm'],['误码率指标','未取得']]);
 assert.deepEqual(parseManualResult('cfun','+CFUN: 1\nOK'),[['当前功能级别','1']]);
 assert.deepEqual(parseManualResult('cops','+COPS: 0,2,"[redacted]",11\nOK'),
  [['选择模式码','0'],['名称格式码','2'],['接入技术码','11']]);
 assert.deepEqual(parseManualResult('unknown','vendor proprietary data\nOK'),[]);
 assert.deepEqual(parseManualResult('cpin','+CPIN: READY\nERROR'),[]);
});


test('advanced commands retain argument case, require explicit dispatch, and classify sensitive values',()=>{
 assert.deepEqual(terminalCommand('at+vendor_info?'),{kind:'UNKNOWN',command:'AT+VENDOR_INFO?',remember:true});
 assert.deepEqual(terminalCommand('at+vendor_set="MiXeD Case",3'),{kind:'CONFIGURATION',command:'AT+VENDOR_SET="MiXeD Case",3',remember:false});
 assert.deepEqual(terminalCommand('AT+CCID'),{kind:'UNKNOWN',command:'AT+CCID',remember:false});
 for(const input of ['AT+FAKE=1;AT+CSQ','AT+X?\r\nAT+CSQ','AT+X=$TOKEN','AT+X="end"BEGIN'])
  assert.equal(terminalCommand(input).kind,'INVALID');
 for(const input of ['AT+PRIVSHELL=1','AT+CFUN=0','AT+CPIN="1234"','AT+CMGS=1','ATZ'])
  assert.equal(terminalCommand(input).kind,'RESTRICTED');
});

test('EPS and 5GS interpret AcT using separate domains without inferring deployment mode',()=>{
 const response=id=>id==='cereg'?'+CEREG: 2,1,"[redacted]","[redacted]",11\nOK':'+C5GREG: 2,1,"[redacted]","[redacted]",11\nOK';
 assert.deepEqual(Object.fromEntries(parseManualResult('cereg',response('cereg'))),{
  '注册状态':'已注册','接入技术码':'11','本次查询的接入技术':'不在此查询的标准值域'});
 assert.deepEqual(Object.fromEntries(parseManualResult('c5greg',response('c5greg'))),{
  '注册状态':'已注册','接入技术码':'11','本次查询的接入技术':'NR 接入 5GC'});
 assert.deepEqual(parseManualResult('c5greg','+C5GREG: 2,1\nOK'),[['注册状态','已注册']]);
 assert.equal(Object.fromEntries(parseManualResult('cereg','+CEREG: 2,1,,,13\nOK'))['本次查询的接入技术'],'E-UTRA–NR 双连接（EPS）');
});

test('registration ignores unsolicited notices and leaves ambiguous query replies raw',()=>{
 const response='+C5GREG: 1\n+C5GREG: 5,"[redacted]","[redacted]",11\n+C5GREG: 2,5,,,11\nOK';
 assert.equal(Object.fromEntries(parseManualResult('c5greg',response))['注册状态'],'漫游');
 assert.deepEqual(parseManualResult('cereg','+CEREG: 2,1\n+CEREG: 2,5\nOK'),[]);
 assert.deepEqual(parseManualResult('cereg','+CEREG: 3\nOK'),[]);
 assert.deepEqual(parseManualResult('c5greg','+C5GREG: 2,12,,,11\n+CME ERROR: 4'),[]);
});

test('registration distinguishes scoped satellite, emergency and restricted states',()=>{
 const value=(id,state,act)=>Object.fromEntries(parseManualResult(id,`+${id.toUpperCase()}: 2,${state},,,${act}\nOK`));
 assert.deepEqual(value('cereg',8,16),{
  '注册状态':'仅限紧急承载','接入技术码':'16','本次查询的接入技术':'卫星 NG-RAN'});
 assert.equal(value('c5greg',8,16)['注册状态'],'仅限紧急服务');
 assert.equal(value('cereg',11,7)['注册状态'],'仅限受限本地运营服务（RLOS）');
 assert.equal(value('c5greg',11,11)['注册状态'],'设备状态码 11');
 assert.equal(value('c5greg',12,11)['注册状态'],'灾害漫游');
 assert.equal(value('c5greg',13,11)['注册状态'],'当前 PLMN 处于灾害状态');
});

test('signal results separate omitted NR metrics, unavailable values and invalid quantization codes',()=>{
 const signal=raw=>Object.fromEntries(parseManualResult('cesq','+CESQ: '+raw+'\nOK'));
 assert.equal(signal('99,99,255,255,26,42')['NR SS-RSRP'],'本次回执未提供');
 assert.equal(signal('99,99,255,255,255,255,255,127,127')['NR SS-RSRQ'],'未取得');
 assert.equal(signal('99,99,255,255,255,255,255,127,127')['NR SS-RSRP'],'非标准量化码（127）');
 assert.equal(signal('99,99,255,255,255,255,255,127,127')['NR SS-SINR'],'≥ 40 dB');
 assert.equal(signal('99,99,255,255,255,255,0,71,73')['NR SS-RSRQ'],'< -43 dB');
 assert.equal(Object.fromEntries(parseManualResult('csq','+CSQ: 099,099\nOK'))['误码率指标'],'未取得');
 assert.deepEqual(parseManualResult('csq','+CSQ: 99,99\nOK'),[['RSSI','未取得'],['误码率指标','未取得']]);
});

test('command catalog distinguishes successful transport from measured signal or firmware revision',()=>{
 assert.match(AT_CATALOG.find(row=>row.id==='csq').firmware,/RSSI 和误码率均未取得/);
 assert.match(AT_CATALOG.find(row=>row.id==='cgmr').firmware,/未返回修订正文/);
 assert.deepEqual(parseManualResult('cgmr','OK'),[]);
});
