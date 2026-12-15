import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {Readable} from 'node:stream';
import {EventEmitter} from 'node:events';
import {frame,fresh,handler} from './service.mjs';
const stamp='ClamAV 1.4.4/28000/Mon Dec 14 12:00:00 2026', now=Date.parse('2026-12-15T12:00:00Z');
const bytes=Buffer.from('%PDF-1.4 synthetic only');
const hash=createHash('sha256').update(bytes).digest('hex'),token='s'.repeat(32);
const raw=Buffer.concat(frame(bytes));
assert.equal(raw.subarray(0,10).toString(),'zINSTREAM\0');
assert.equal(raw.readUInt32BE(10),bytes.length);assert.deepEqual(raw.subarray(14,-4),bytes);assert.equal(raw.readUInt32BE(raw.length-4),0);
assert.equal(frame(Buffer.alloc(70000))[3].readUInt32BE(),4464);
assert.equal(fresh(stamp,now),true);
assert.equal(fresh(stamp,now+73*3600000),false);
assert.equal(fresh(stamp,now-30*3600000),false);
assert.equal(fresh('ClamAV 1.4.4',now),false);
async function run({verdict='stream: OK',version=stamp,headers={},timeout=false}={}){
  const scan=handler({token,clock:()=>now,deadlineMs:30,engine:async(_path,verb,file,signal)=>{
    if(verb==='VERSION')return version;
    assert.deepEqual(file,bytes);
    if(timeout)await new Promise((_,reject)=>signal.addEventListener('abort',()=>reject(Error('deadline')),{once:true}));
    return verdict;
  }});
  const req=Object.assign(Readable.from([bytes]),{url:'/scan',method:'POST',complete:true,headers:{
    'content-type':'application/octet-stream','content-length':String(bytes.length),authorization:'Bearer '+token,'x-content-sha256':hash,...headers
  }});
  const res=new EventEmitter();
  res.writeHead=(code,out)=>{res.code=code;res.headers=out;return res;};
  res.end=()=>{res.writableEnded=true;};
  await scan(req,res);
  if(res.code!==204)assert.equal(res.headers['x-scan-verdict'],undefined);
  return res;
}
const clean=await run();
assert.equal(clean.code,204);assert.equal(clean.headers['x-content-sha256'],hash);
assert.equal((await run({headers:{authorization:'Bearer wrong'}})).code,401);
assert.equal((await run({headers:{'x-content-sha256':'0'.repeat(64)}})).code,400);
assert.equal((await run({headers:{'content-length':String(9*1024*1024)}})).code,413);
assert.equal((await run({headers:{'content-length':String(bytes.length-1)}})).code,413);
assert.equal((await run({headers:{'content-length':String(bytes.length+1)}})).code,400);
assert.equal((await run({headers:{'content-encoding':'gzip'}})).code,400);
for(const name of ['Heuristics.Encrypted.PDF','Heuristics.Limits.Exceeded','Synthetic'])assert.equal((await run({verdict:'stream: '+name+' FOUND'})).code,422);
assert.equal((await run({verdict:'stream: ERROR'})).code,503);
assert.equal((await run({version:'ClamAV 1.4.4/27900/Mon Dec 7 12:00:00 2026'})).code,503);
assert.equal((await run({timeout:true})).code,503);
console.log('13 scanner request scenarios and 9 framing/freshness assertions passed with synthetic inputs.');
