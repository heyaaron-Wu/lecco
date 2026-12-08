'use strict';
import {byte_delta} from 'lecco.usage-ledger';

const MAX=1000000000000;

export function uplink_rate(old,point){
 if(!point)return {code:'NO_UPLINK'};
 if(!old||old.identity!=point.identity)return {code:'BASELINE'};
 let elapsed=point.mono-old.mono;
 if(elapsed<250||elapsed>2500)return {code:'SAMPLE_DELAY'};
 let rx=byte_delta(old.rx,point.rx),tx=byte_delta(old.tx,point.tx);
 if(rx==null||tx==null)return {code:'COUNTER_RESET_OR_WRAP'};
 // Bound the deltas before converting. Both multiplication and rounding
 // remain exact at the configured bound, even for uint64 kernel totals.
 if(+rx>MAX||+tx>MAX)return {code:'LIMIT'};
 let down=int((+rx*1000)/elapsed),up=int((+tx*1000)/elapsed);
 if(down>MAX||up>MAX)return {code:'LIMIT'};
 return {up,down,rx,tx};
};
