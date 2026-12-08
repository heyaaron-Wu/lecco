'use strict';
// Isolated producer fixture for the real product CGI and HTTPS transport.
import * as fs from 'fs';
const dir='/tmp/lecco-traffic-v116';
if(!fs.lstat(dir)&&!fs.mkdir(dir,0o700))die('FIXTURE_DIR');
function now(){return int(+split(fs.readfile('/proc/uptime',128),' ')[0]*1000);}
function commit(name,raw){
 let p=dir+'/'+name,t=p+'.fixture-new';
 if(fs.lstat(t))fs.unlink(t);
 let f=fs.open(t,'wx',0o600);
 if(!f||f.write(raw)!=length(raw)||!f.close()||!fs.rename(t,p))die('FIXTURE_WRITE');
}
let epoch=now(),seq=0,rows=[];
while(seq<150){
 let time=now(),next=epoch+seq*1000;
 if(time<next){sleep(next-time);continue;}
 seq++;
 let up=1024+seq,down=2048+seq;
 push(rows,sprintf('%d,%d,%d,%d',seq,time,up,down));
 if(length(rows)>10)shift(rows);
 commit('history','1\n'+join('\n',rows)+'\n');
 commit('snapshot',sprintf('1\n%d\n%d\n%d\n%d\n%d\n%d\n%d\n',time,time,seq,epoch,up,down,time));
 commit('commit',sprintf('%d\n%d\n',seq,time));
}
