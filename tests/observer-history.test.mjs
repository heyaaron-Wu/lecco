import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
const root=new URL('../luci-app-lecco/root/usr/share/ucode/lecco/',import.meta.url);
const source=name=>fs.readFileSync(new URL(name,root),'utf8');
test('observer stays bounded and sources gap counts only from accounting',()=>{
 const observer=source('precision-observer.uc');
 assert.match(observer,/MAX_SERVING=96/);
 assert.match(observer,/const gaps=usage.data\?\.gaps,lastGap=seen.gaps/);
 assert.match(observer,/lastGap!=null&&gaps>lastGap/);
 assert.match(source('precision-events.uc'),/EVENT_LIMIT=30/);
});
test('observer requires consecutive failures and uses explicit registration evidence',()=>{
 const observer=source('precision-observer.uc');
 assert.match(observer,/failures\[kind\]==2/);
 assert.match(observer,/cell.registration=='unregistered'/);
 assert.match(observer,/OBSERVATION_NOT_GLOBAL_ID/);
 assert.match(source('precision-observe.uc'),/bridge.cellState=='CURRENT'/);
});
