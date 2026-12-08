'use strict';
// RX/TX and totals remain decimal strings, including values above 2^53.
export const MAX_BYTES = 393216, MAX_DAYS = 3660;
const ZERO = '0', OFFSET = 28800;
const MAX_SAMPLE_SECONDS = 15, RECOVERY_INTERVALS = 3;
function aligned(delta) { return delta>=-2&&delta<=2; }
function valid_wall(wall) { return wall>=1704067200&&wall<4102416000; }
export function decimal(v) { return type(v)=='string' && match(v,/^(0|[1-9][0-9]{0,29})$/); };
function order(a,b) { return length(a)==length(b) ? (a==b?0:a>b?1:-1) : length(a)-length(b); }
function arithmetic(a,b,subtract) {
 let i=length(a)-1,j=length(b)-1,carry=0,out='';
 for(;i>=0||j>=0||carry;i--,j--) {
  let x=(i>=0?ord(a,i)-48:0)+(j>=0?(ord(b,j)-48)*(subtract?-1:1):0)+carry;
  carry=x<0?-1:x>=10?1:0;
  out=sprintf('%d',x-carry*10)+out;
 }
 return replace(out,/^0+/,'')||ZERO;
};
export function add_bytes(a,b) { return arithmetic(a,b,false); };
export function counter(v) { return decimal(v)&&order(v,'18446744073709551615')<=0; };
export function byte_delta(a,b) { return counter(a)&&counter(b)&&order(b,a)>=0?arithmetic(b,a,true):null; };
export function day_of(wall) { return int((wall+OFFSET)/86400); };
export function accept_clock(anchor,mono,wall) {
 if(!valid_wall(wall))return false;
 return !anchor||(mono>=anchor.mono&&aligned((wall-anchor.wall)-(mono-anchor.mono)));
};
export function advance_clock(clock,mono,wall) {
 if(!valid_wall(wall)) {
  clock.probe=null;
  return 'QUARANTINE';
 }
 const current={mono,wall};
 if(accept_clock(clock.anchor,mono,wall)) {
  clock.anchor=current;
  clock.probe=null;
  return 'TRUSTED';
 }
 const probe=clock.probe;
 if(!probe||mono<=probe.last.mono||mono-probe.last.mono>MAX_SAMPLE_SECONDS||wall<=probe.last.wall||
    !accept_clock(probe.last,mono,wall)||!accept_clock(probe.first,mono,wall)) {
  clock.probe={first:current,last:current,intervals:0};
  return 'QUARANTINE';
 }
 probe.last=current;
 if(++probe.intervals<RECOVERY_INTERVALS)return 'QUARANTINE';
 // A stable new clock segment supplies a counter baseline. Its first
 // counters cannot be joined to any sample preceding the discontinuity.
 clock.anchor=current;
 clock.probe=null;
 return 'REBASED';
};
export function month_of(day) {
 // Civil Gregorian month, independent of host TZ and DST.
 let x=day+719468,era=int(x/146097),d=x-era*146097;
 let y=int((d-int(d/1460)+int(d/36524)-int(d/146096))/365),year=era*400+y;
 let m=int((5*(d-(365*y+int(y/4)-int(y/100)))+2)/153);
 let month=m+(m<10?3:-9);
 return sprintf('%04d-%02d',year+(month<=2?1:0),month);
};
function uint(x,max) { return type(x)=='int'&&x>=0&&x<=max; }
function pair(x) { return type(x)=='array'&&length(x)==2&&decimal(x[0])&&decimal(x[1]); }
function accrue(to,rx,tx) { to[0]=add_bytes(to[0],rx);to[1]=add_bytes(to[1],tx); }
export function new_ledger() {
 return {version:1,seq:0,since:null,savedAt:null,clean:false,gaps:0,
         total:[ZERO,ZERO],unassigned:[ZERO,ZERO],days:[],monthBoundary:{}};
};
function note_gap(s) { if(s.gaps<2147483647)s.gaps++; }
export function mark_gap(s) { note_gap(s); };
export function account(s,old,sample) {
 if(!sample||!sample.device) return 'NO_UPLINK';
 if(!old||!old.device||sample.identity!=old.identity) return 'BASELINE';
 let elapsed=sample.mono-old.mono,wall=sample.wall-old.wall;
 if(elapsed<1||elapsed>MAX_SAMPLE_SECONDS||wall<1||!aligned(wall-elapsed)) return 'CLOCK_OR_DELAY';
 let rx=byte_delta(old.rx,sample.rx),tx=byte_delta(old.tx,sample.tx);
 if(rx==null||tx==null)return 'COUNTER_RESET_OR_WRAP';
 if(!decimal(add_bytes(s.total[0],rx))||!decimal(add_bytes(s.total[1],tx)))return 'LEDGER_LIMIT';
 let day=day_of(sample.wall),prev=day_of(old.wall);
 let rows=s.days,row=rows[length(rows)-1];
 if(day<prev)return 'CLOCK_OR_DELAY';
 if(row&&row[0]>day) {
  // A corrected date can precede an existing durable day. Count only the
  // observed interval and leave the existing day/month records untouched.
  accrue(s.total,rx,tx);accrue(s.unassigned,rx,tx);
  return 'CALENDAR_BEHIND';
 }
 if(day!=prev) {
  accrue(s.total,rx,tx);accrue(s.unassigned,rx,tx);
  let month=month_of(day);
  if(month==month_of(prev)) {
   if(!s.monthBoundary[month])s.monthBoundary[month]=[ZERO,ZERO];
   accrue(s.monthBoundary[month],rx,tx);
  }
  return (rx==ZERO&&tx==ZERO)?'OK':'DAY_BOUNDARY';
 }
 if(!row||row[0]!=day) {
  if(length(rows)>=MAX_DAYS)return 'LEDGER_LIMIT';
  row=[day,ZERO,ZERO];push(rows,row);
 }
 row[1]=add_bytes(row[1],rx);row[2]=add_bytes(row[2],tx);accrue(s.total,rx,tx);
 if(s.since==null)s.since=old.wall;
 return 'OK';
};
function checksum(raw) {
 let a=1,b=0;
 for(let i=0;i<length(raw);i++){a=(a+ord(raw,i))%65521;b=(b+a)%65521;}
 return sprintf('%04x%04x',b,a);
};
export function encode(s) { let raw=sprintf('%J',s);return checksum(raw)+'\n'+raw; };
export function decode(record) {
 if(type(record)!='string'||length(record)>MAX_BYTES||substr(record,8,1)!='\n')return null;
 let raw=substr(record,9);
 if(substr(record,0,8)!=checksum(raw))return null;
 let s;
 try{s=json(raw);}catch(e){return null;}
 if(type(s)!='object'||s.version!=1||!uint(s.seq,2147483647)||s.seq==0||
    !uint(s.savedAt,4102444800)||(s.since!=null&&!uint(s.since,4102444800))||
    type(s.clean)!='bool'||!uint(s.gaps,2147483647)||!pair(s.total)||!pair(s.unassigned)||
    type(s.days)!='array'||length(s.days)>MAX_DAYS||type(s.monthBoundary)!='object'||
    length(keys(s.monthBoundary))>1210)return null;
 let previous=0, check=[...s.unassigned];
 for(let row in s.days) {
  if(type(row)!='array'||length(row)!=3||!uint(row[0],47481)||row[0]<=previous||
     !decimal(row[1])||!decimal(row[2]))return null;
  previous=row[0];accrue(check,row[1],row[2]);
 }
 let splitTotal=[ZERO,ZERO];
 for(let month in keys(s.monthBoundary)){
  if(!match(month,/^20[0-9]{2}-(0[1-9]|1[0-2])$/)||!pair(s.monthBoundary[month]))return null;
  accrue(splitTotal,...s.monthBoundary[month]);
 }
 if(check[0]!=s.total[0]||check[1]!=s.total[1]||
    order(splitTotal[0],s.unassigned[0])>0||order(splitTotal[1],s.unassigned[1])>0)return null;
 return s;
};
export function project_usage(s,wall) {
 let today=day_of(wall),month=month_of(today),days=[],months={...s.monthBoundary},count=0,week=[ZERO,ZERO];
 // Add to fresh pairs so projection never mutates persisted month offsets.
 for(let key in keys(months))months[key]=[...months[key]];
 for(let row in s.days) {
  let m=month_of(row[0]);if(!months[m])months[m]=[ZERO,ZERO];
  accrue(months[m],row[1],row[2]);
  if(row[0]>=today-366&&row[0]<=today)push(days,row);
  if(row[0]>=today-6&&row[0]<=today){count++;accrue(week,row[1],row[2]);}
 }
 return {day:today,month,days,months,total:s.total,unassigned:s.unassigned,week,weekDays:count,
         since:s.since,savedAt:s.savedAt,gaps:s.gaps};
};
