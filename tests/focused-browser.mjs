import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {mkdtemp, readFile, writeFile} from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';

const fixture = await readFile(new URL('./focused-ui.html', import.meta.url));
const assets = new URL('../luci-app-lecco/htdocs/', import.meta.url);
const browser = process.env.LECCO_TEST_CHROME ?? 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const profile = await mkdtemp(path.join(os.tmpdir(),'lecco-focused-'));
const contentType = {html:'text/html',css:'text/css',js:'text/javascript',svg:'image/svg+xml'};
const report = Promise.withResolvers();
const observed = [];
const server = http.createServer(async (req, res) => {
  const requested = new URL(req.url, 'http://localhost').pathname;
  if (observed.length<50) observed.push(req.method+' '+requested);
  try {
    if (requested === '/report' && req.method === 'POST') {
      let text = '';
      for await (const chunk of req.setEncoding('utf8')) {
        text += chunk;
        if (text.length > 12000) {res.writeHead(413).end();return;}
      }
      report.resolve(JSON.parse(text));
      res.writeHead(204).end();
      return;
    }
    if (requested === '/check') {
      res.setHeader('content-type','text/html; charset=utf-8');
      res.end(fixture);
      return;
    }
    const staticPath = /^\/luci-static\/resources\/lecco\/[\w.-]+$/.test(requested);
    if (!staticPath && !/^\/[\w.-]+$/.test(requested)) {res.writeHead(404).end();return;}
    const route = (staticPath?'':'lecco/')+requested.slice(1);
    const bytes = await readFile(new URL(route, assets));
    res.setHeader('content-type',(contentType[requested.split('.').at(-1)] ?? 'application/octet-stream')+'; charset=utf-8');
    res.end(bytes);
  } catch {res.writeHead(404).end();}
});
server.listen(0,'127.0.0.1');
await once(server,'listening');
const instance = spawn(browser,[
    '--headless=new','--disable-gpu','--no-first-run','--no-default-browser-check',
    '--disable-background-networking','--disable-component-update','--disable-sync','--no-proxy-server',
    '--host-resolver-rules=EXCLUDE 127.0.0.1, MAP * ~NOTFOUND',
    '--user-data-dir='+profile,
    'http://127.0.0.1:'+server.address().port+'/check',
  ],{windowsHide:true,stdio:['ignore','ignore','pipe']});
let browserLog = '';
instance.stderr.on('data',chunk=>{browserLog=(browserLog+chunk).slice(-1600);});
instance.once('error',report.reject);
instance.once('close',code=>report.reject(Error('Browser exited '+code+' without results')));
const timer = setTimeout(() => report.reject(Error('Browser did not finish focused checks: '+observed.join(', ')+'\n'+browserLog)),20000);
try {
  const results = await report.promise;
  await writeFile(new URL('../evidence/FOCUSED-BROWSER.json',import.meta.url),JSON.stringify(results,null,2)+'\n');
  console.log(JSON.stringify(results));
  assert.deepEqual(Object.keys(results).sort(), ['1440-light','320-dark','390-light']);
  assert.ok(Object.values(results).every(row=>row.ok));
} finally {
  clearTimeout(timer);
  instance.kill();
  server.closeAllConnections();
  server.close();
}
