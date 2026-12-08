import {uplink_rate} from 'lecco.traffic-rate';
import {account,add_bytes,new_ledger} from 'lecco.usage-ledger';
import {counter_break,decode_boundary,segment_break,rate_parity} from 'lecco.usage-boundary';

const wall=1739140000;
function point(device,identity,second,rx,tx){return {device,identity,mono:second,wall:wall+second,rx,tx};}
function precise(p){return {...p,mono:p.mono*1000};}
const old=point('usb0','usb0/5',10,'18446744073709550000','9007199254740999');
const mid=point('usb0','usb0/5',11,'18446744073709550579','9007199254741122');
const end=point('usb0','usb0/5',12,'18446744073709550879','9007199254741566');
const ledger=new_ledger();
const first=uplink_rate(precise(old),precise(mid)),second=uplink_rate(precise(mid),precise(end));
if(first.down!=579||first.up!=123||second.down!=300||second.up!=444)die('PARITY_DIRECTIONS');
if(account(ledger,old,end)!='OK'||ledger.total[0]!=add_bytes('579','300')||ledger.total[1]!=add_bytes('123','444'))
 die('PARITY_LEDGER');
const previous=slice(ledger.total,0,2);
const replug={...end,identity:'usb0/8',mono:13,wall:wall+13,rx:'2',tx:'3'};
const reset={...replug,identity:end.identity};
const alternate={...end,device:'usb1',identity:'usb1/9',mono:13,wall:wall+13,rx:'18446744073709551500',tx:'0'};
const jobs=[[null,'NO_UPLINK','NO_UPLINK'],[replug,'BASELINE','BASELINE'],
 [reset,'COUNTER_RESET_OR_WRAP','COUNTER_RESET_OR_WRAP'],[alternate,'BASELINE','BASELINE']];
for(let job in jobs){
 let p=job[0],chart=job[1],collect=job[2];
 if(uplink_rate(precise(end),p?precise(p):null).code!=chart||account(ledger,end,p)!=collect||
    ledger.total[0]!=previous[0]||ledger.total[1]!=previous[1])die('PARITY_DISCONTINUITY');
}
const recovered={...replug,mono:14,wall:wall+14,rx:'20',tx:'9'};
const rate=uplink_rate(precise(replug),precise(recovered));
if(rate.down!=18||rate.up!=6||account(ledger,replug,recovered)!='OK'||ledger.total[0]!='897'||ledger.total[1]!='573')
 die('PARITY_RECOVERY');
let physical={...precise(end),ifindex:'5',readThroughMono:12010};
let frame={version:1,worker:1000,at:12020,segment:0,breakReason:null,point:physical,
 frames:[[10,10000,11000,first.rx,first.tx],[11,11000,12000,second.rx,second.tx]]};
let base=decode_boundary(sprintf('%J',{...frame,at:10020,point:{...precise(old),ifindex:'5',readThroughMono:10010},frames:[]}),12020);
let head=decode_boundary(sprintf('%J',frame),18520);
if(!base||!head||decode_boundary(sprintf('%J',frame),18521)||decode_boundary(sprintf('%J',frame),12019))
 die('BOUNDARY_FRESHNESS');
if(base.sample.mono!=10||head.sample.mono!=12||head.sample.monoMs!=12000||head.sample.readThroughMonoMs!=12010)
 die('BOUNDARY_EXACT_TIMESTAMPS');
let parity=rate_parity(base.sample,head.sample);
if(!parity?.matches||parity.frames!=2||parity.delta[0]!='879'||parity.delta[1]!='567')die('EXACT_COMMITTED_DELTAS');
if(rate_parity(base.sample,{...head.sample,frames:[frame.frames[1]]})||
   rate_parity(base.sample,{...head.sample,worker:2000})||rate_parity(base.sample,{...head.sample,segment:1}))
 die('PARITY_WITHOUT_COMPLETE_CONTINUOUS_EVIDENCE');
if(counter_break(precise(end),null)!='NO_UPLINK'||counter_break(precise(end),precise(reset))!='COUNTER_RESET_OR_WRAP'||
   counter_break(precise(end),precise(replug))!='SOURCE_CHANGED'||counter_break(precise(end),{...physical,mono:28000})!='CLOCK_OR_DELAY'||
   segment_break(base.sample,{...head.sample,segment:1,breakReason:'NO_UPLINK'})!='NO_UPLINK'||
   segment_break(base.sample,{...head.sample,worker:2000})!='CLOCK_OR_DELAY')die('BOUNDARY_LINEAGE');
print('PARITY_ALIGNED_BIDIRECTIONAL_PASS\n');
