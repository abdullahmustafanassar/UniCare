import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFile} from 'node:fs/promises';
import worker from '../dist/server/index.js';
import {handle} from '../api/unicare.mjs';

const d=new DatabaseSync(':memory:');
d.exec(await readFile('drizzle/0000_unicare.sql','utf8'));
const statements=(sql,params=[])=>({bind:(...a)=>statements(sql,a),async first(){return d.prepare(sql).get(...params)},async all(){return {results:d.prepare(sql).all(...params)}},execute(){return {meta:d.prepare(sql).run(...params)}},async run(){return this.execute();}});
let loseBatchReceipt=false;
const DB={prepare:statements,async batch(batch){
 d.exec('BEGIN');let result;try{result=batch.map(s=>s.execute());d.exec('COMMIT');}catch(e){d.exec('ROLLBACK');throw e;}
 if(loseBatchReceipt){loseBatchReceipt=false;throw Error('Lost batch receipt');}return result;
}};
const objects=new Map();let failAfter=-1,putCalls=0,afterPut,afterGet,deleteUnavailable=false,losePutReceipt=false;
const bucket={async get(k){const item=objects.has(k)?{body:objects.get(k)}:null;await afterGet?.();return item;},async put(k,b){if(failAfter===putCalls++)throw Error();objects.set(k,b);if(losePutReceipt){losePutReceipt=false;throw Error('Lost PUT receipt');}await afterPut?.();},async delete(k){if(deleteUnavailable)throw Error();objects.delete(k);}};
const env={DB,PROFILE_FILES_PREVIEW:true,PROFILE_FILES_BUCKET:bucket};
const base='http://127.0.0.1:8100',prefix='/api/profile-files';
const actor=(id,role)=>{
 d.prepare('INSERT INTO accounts(id,username,role,display,salt,secret) VALUES (?,?,?,?,?,?)').run(id,id,role,'Synthetic '+id,'-', '-');
 const token=crypto.randomUUID();
 return crypto.subtle.digest('SHA-256',new TextEncoder().encode(token)).then(bytes=>{
  d.prepare('INSERT INTO sessions VALUES (?,?,?)').run(Buffer.from(bytes).toString('hex'),id,Date.now()+60000);
  return 'uc_session='+token;
 });
};
const req=(path,c,body,origin=base,cfg=env,host=base)=>worker.fetch(new Request(host+path,
 {method:body===undefined?'GET':'POST',headers:{...(c?{cookie:c}:{}),'content-type':'application/json',origin},body:body===undefined?undefined:JSON.stringify(body)}),cfg);
const status=async(n,...args)=>{const r=await req(...args);assert.equal(r.status,n,r.status!==n?await r.text():undefined);return r;};
assert.equal((await handle(new Request('https://www.unicareegy.com'+prefix))).status,404);
await status(404,prefix,null,undefined,base,{...env,PRODUCTION:true,DB:null});
await status(404,prefix,null,undefined,base,env,'https://preview.example.test');
await status(404,prefix,null,undefined,base,{...env,PROFILE_FILES_BUCKET:null,DB:null});
await status(401,prefix);
const [patient,other,doctor,facility,employee,admin,insurer,stranger]=await Promise.all([
 ['pfpatient','patient'],['pfother','patient'],['pfdoctor','doctor'],['pffacility','facility'],['pfemployee','employee'],['pfadmin','admin'],['pfinsurer','insurer'],['pfstranger','facility']
].map(a=>actor(...a)));
const put=d.prepare('INSERT INTO records VALUES (?,?,?)');
put.run('doctor','PFD',JSON.stringify({active:true,account:'pfdoctor',facility:'PFF'}));
put.run('facility','PFF',JSON.stringify({active:true}));
put.run('manager','pffacility',JSON.stringify({facility:'PFF'}));
d.prepare('INSERT INTO slots VALUES (?,?,?,?)').run('pfslot','PFD','2025-11-01','10:00');
d.prepare('INSERT INTO bookings VALUES (?,?,?,?,?)').run('pfvisit','pfpatient','pfslot','Attended',JSON.stringify({doctor:'PFD',facility:'PFF'}));
const pdf=await (await status(200,prefix+'/template',patient)).arrayBuffer(),sample=Buffer.from(pdf).toString('base64');
assert.equal(Buffer.from(pdf).subarray(0,5).toString(),'%PDF-');
const files=[{name:'sample-first.pdf',category:'report',data:sample},{name:'sample-second.pdf',category:'lab',data:sample}];
const body={files},delegated={...body,visit:'pfvisit'},grant={visit:'pfvisit',role:'doctor',allow:true};
const listed=async c=>(await (await status(200,prefix,c)).json());
assert.deepEqual((await listed(patient)).visits,['pfvisit']);
assert.deepEqual((await listed(doctor)).visits,[]);
await status(403,prefix,doctor,delegated);
await status(403,prefix,insurer,delegated);
await status(403,prefix,patient,body,'https://external.example');
await status(404,prefix+'/grant',other,grant);
await status(403,prefix+'/grant',admin,grant);
for(const c of [patient,other,doctor,facility,employee,admin,insurer])await status(201,prefix,c,body);
assert.equal((await listed(employee)).items.length,2);
assert.equal((await (await status(200,'/api/profile',employee)).json()).documentPilot,true);
await status(400,prefix,patient,{files:[{...files[0],data:btoa('Unrecognized file')}]});
await status(400,prefix,patient,{files:[{...files[0],name:'unsafe.pdf'}]});
await status(413,prefix,patient,{files:[{...files[0],data:'x'.repeat(14000)}]});
await status(200,prefix+'/grant',patient,grant);
assert.deepEqual((await listed(doctor)).visits,['pfvisit']);
await status(201,prefix,doctor,delegated);
await status(400,prefix,doctor,{visit:'pfvisit',files:[{...files[0],category:'credential'}]});
await status(403,prefix,facility,delegated);
await status(200,prefix+'/grant',patient,{...grant,role:'facility'});
await status(201,prefix,facility,delegated);
await status(403,prefix,stranger,delegated);
const docs=(await listed(patient)).items;assert.equal(docs.length,6);
assert.equal((await listed(doctor)).items.length,2);
assert.equal((await listed(admin)).items.length,2);
assert.deepEqual(Object.keys(docs[0]).sort(),['category','created','id','name']);
const key=prefix+'/download?id='+docs[0].id;
await status(404,key,doctor);await status(404,key,admin);await status(404,key,other);
const download=await status(200,key,patient);
assert.match(download.headers.get('cache-control'),/no-store/);
assert.match(download.headers.get('content-disposition'),/^attachment/);
assert.deepEqual(Buffer.from(await download.arrayBuffer()),Buffer.from(pdf));
await status(200,prefix+'/grant',patient,{...grant,allow:false});
await status(403,prefix,doctor,delegated);assert.deepEqual((await listed(doctor)).visits,[]);
const before=objects.size;
failAfter=putCalls+1;
await status(503,prefix,patient,body);
assert.equal(objects.size,before);assert.equal((await listed(patient)).items.length,6);
await status(200,prefix+'/grant',patient,grant);
afterPut=async()=>{d.prepare("DELETE FROM records WHERE kind='profile-file-grant' AND id='pfvisit-doctor'").run();};
await status(403,prefix,doctor,delegated);
assert.equal(objects.size,before);assert.equal((await listed(patient)).items.length,6);
afterPut=null;
assert.equal(d.prepare("SELECT count(*) AS n FROM audit WHERE event='sample profile document uploaded'").get().n,objects.size);
console.log('Private R2 fixture: production gate, all profile roles, explicit visit grants, cross-account isolation, exact PDFs, bounded batch, audit, and failure cleanup passed.');

// Deletion uses the same signed-in Worker entry point as the wizard.
const own=docs[0].id,cross=docs[1].id;
for(const c of [doctor,other,admin])await status(404,prefix+'/delete',c,{id:own});
await status(403,prefix+'/delete',patient,{id:own},'https://external.example');
await status(404,prefix+'/delete',patient,{id:'invalid'});
deleteUnavailable=true;
const pending=await status(202,prefix+'/delete',patient,{id:own});
assert.deepEqual(await pending.json(),{ok:false,pending:true});
assert.equal(objects.has('synthetic/'+own),true);
await status(404,key,patient);
assert.equal((await listed(patient)).items.some(i=>i.id===own),false);
assert.deepEqual((await listed(patient)).pendingDeletes,[own]);
assert.deepEqual((await listed(other)).pendingDeletes,[]);
const tombstone=JSON.parse(d.prepare("SELECT data FROM records WHERE kind='profile-file' AND id=?").get(own).data);
assert.deepEqual(Object.keys(tombstone).sort(),['deleted','deletion','owner']);
deleteUnavailable=false;
await status(200,prefix+'/delete',patient,{id:own});
await status(200,prefix+'/delete',patient,{id:own});
assert.equal(objects.has('synthetic/'+own),false);
assert.deepEqual((await listed(patient)).pendingDeletes,[]);
assert.equal(d.prepare("SELECT count(*) AS n FROM audit WHERE event='sample profile document deletion requested' AND subject=?").get(own).n,1);
afterGet=async()=>{await status(200,prefix+'/delete',patient,{id:cross});};
await status(404,prefix+'/download?id='+cross,patient);
afterGet=null;
assert.equal(objects.has('synthetic/'+cross),false);
console.log('Owner-only deletion passed: cross-account and cross-origin denied, failed storage deletion immediately hides the file, authenticated retry removes bytes, repeat deletion is safe, audit is deduplicated, and a racing download rechecks visibility.');

if(process.env.UC_BROWSER_DRIVER&&process.env.UC_CHROMIUM_BIN){
 const {chromium}=await import(process.env.UC_BROWSER_DRIVER);
 const browser=await chromium.launch({executablePath:process.env.UC_CHROMIUM_BIN});
 try{
  const c=await browser.newContext({viewport:{width:390,height:844}});
  await c.addCookies([{name:'uc_session',value:patient.split('=')[1],url:base}]);
  await c.route('**/*',async route=>{
   const r=route.request();
   if(!r.url().startsWith(base+'/'))return route.abort();
   const request=new Request(r.url(),{method:r.method(),headers:await r.allHeaders(),body:r.postDataBuffer()??undefined});
   const response=await worker.fetch(request,env);
   await route.fulfill({status:response.status,headers:Object.fromEntries(response.headers),body:Buffer.from(await response.arrayBuffer())});
  });
  for(const [path,remove,cleanup,deleted] of [
   ['/profile','Delete test file','Retry file cleanup','Test file deleted.'],
   ['/ar/profile','حذف الملف التجريبي','إعادة محاولة إزالة الملف','تم حذف الملف التجريبي.']
  ]){
   const page=await c.newPage();await page.goto(base+path);
   await page.locator('[data-profile-tab="documents"]').click();
   const files=page.locator('[data-pf-files]');
   await files.getByRole('button',{name:remove}).first().waitFor();
   const initialCount=await files.getByRole('button',{name:remove}).count();
   page.once('dialog',dialog=>dialog.dismiss());
   await files.getByRole('button',{name:remove}).first().click();
   assert.equal(await files.getByRole('button',{name:remove}).count(),initialCount);
   deleteUnavailable=true;
   page.once('dialog',dialog=>dialog.accept());
   await files.getByRole('button',{name:remove}).first().click();
   const retry=files.getByRole('button',{name:cleanup});
   await retry.waitFor();
   assert.equal(await files.getByRole('button',{name:remove}).count(),initialCount-1);
   deleteUnavailable=false;
   await retry.click();
   await page.locator('[data-pf-status]').getByText(deleted,{exact:true}).waitFor();
   await retry.waitFor({state:'detached'});
   await page.close();
  }
  console.log('Chromium passed English and Arabic mobile profile: canceled deletion, hidden file after failed storage cleanup, and successful retry.');
 }finally{deleteUnavailable=false;await browser.close();}
}

// Drive the internal scheduler while exercising the same signed-in wizard URLs.
const old=(await listed(other)).items[0].id, fresh=(await listed(other)).items[1].id;
const createdBefore=new Date(Date.now()-25*3600000).toISOString();
d.prepare("UPDATE records SET data=json_set(data,'$.created',?) WHERE kind='profile-file' AND id=?").run(createdBefore,old);
objects.set('unrelated/'+old,new Uint8Array([1]));
assert.deepEqual((await listed(other)).items.map(x=>x.id),[fresh]);
await status(404,prefix+'/download?id='+old,other);
await status(404,prefix+'/maintenance',other,{});
const event={cron:'fixture test only'},maintenance={...env,PROFILE_FILES_MAINTENANCE_PREVIEW:true};
for(const cfg of [env,{...maintenance,PRODUCTION:true},{...maintenance,PROFILE_FILES_PREVIEW:false}]){
 await worker.scheduled(event,cfg);assert.ok(objects.has('synthetic/'+old));
}
const state=id=>JSON.parse(d.prepare("SELECT data FROM records WHERE kind='profile-file' AND id=?").get(id).data);
deleteUnavailable=true;
await worker.scheduled(event,maintenance);
assert.deepEqual(Object.keys(state(old)).sort(),['deleted','deletion','owner','retryAfter']);
assert.equal(state(old).deletion,'pending');
assert.ok(objects.has('synthetic/'+old));assert.ok((await listed(other)).pendingDeletes.includes(old));
assert.ok(!(await listed(patient)).pendingDeletes.includes(old));
await status(404,prefix+'/download?id='+old,other);
deleteUnavailable=false;
await worker.scheduled(event,maintenance);
assert.ok(objects.has('synthetic/'+old),'scheduled retries honor backoff');
d.prepare("UPDATE records SET data=json_set(data,'$.retryAfter',0) WHERE kind='profile-file' AND id=?").run(old);
await worker.scheduled(event,maintenance);await worker.scheduled(event,maintenance);
assert.equal(state(old).deletion,'purged');
assert.ok(!objects.has('synthetic/'+old));
assert.ok(!(await listed(other)).pendingDeletes.includes(old));
assert.ok(objects.has('synthetic/'+fresh));assert.ok(objects.has('unrelated/'+old));
assert.equal(d.prepare("SELECT count(*) AS n FROM audit WHERE id=?").get('profile-file-expiry:'+old).n,1);
const staleIds=Array.from({length:27},()=>crypto.randomUUID());
for(const id of staleIds){
 put.run('profile-file',id,JSON.stringify({owner:'pfother',created:createdBefore}));
 objects.set('synthetic/'+id,new Uint8Array([2]));
}
await worker.scheduled(event,maintenance);
assert.equal(staleIds.filter(id=>objects.has('synthetic/'+id)).length,2);
assert.equal((await listed(other)).items.length,1);
await worker.scheduled(event,maintenance);
assert.equal(staleIds.filter(id=>objects.has('synthetic/'+id)).length,0);
console.log('Synthetic fixture expiry passed: immediate access cutoff, preview-only scheduler, bounded work, force-failure retry/backoff, exact key scope and single audit event.');

const keysBefore=new Set(objects.keys());
losePutReceipt=true;deleteUnavailable=true;
await status(503,prefix,other,{files:[files[0]]});
const abandonedKey=[...objects.keys()].find(k=>!keysBefore.has(k));
assert.ok(abandonedKey?.startsWith('synthetic/'));
const abandonedId=abandonedKey.split('/')[1];
assert.equal(state(abandonedId).abandoned,true);
assert.equal(state(abandonedId).deletion,'pending');
assert.ok(!(await listed(other)).pendingDeletes.includes(abandonedId));
await status(404,prefix+'/download?id='+abandonedId,other);
deleteUnavailable=false;
await worker.scheduled(event,maintenance);
assert.ok(!objects.has(abandonedKey));assert.equal(state(abandonedId).deletion,'purged');
const docsBefore=new Set((await listed(other)).items.map(x=>x.id));
loseBatchReceipt=true;
await status(503,prefix,other,{files:[files[0]]});
const committed=(await listed(other)).items.find(x=>!docsBefore.has(x.id));
assert.ok(committed);assert.ok(objects.has('synthetic/'+committed.id));
await worker.scheduled(event,maintenance);
assert.equal((await status(200,prefix+'/download?id='+committed.id,other)).headers.get('content-type'),'application/pdf');
console.log('Synthetic upload rollback passed: missing PUT receipt yields retryable hidden maintenance, and lost DB receipt preserves committed files.');

const cfg={...env,PROFILE_FILES_MIME_PREVIEW:true};
await status(404,prefix,null,undefined,base,{...cfg,PRODUCTION:true,DB:null});
await status(404,prefix,null,undefined,base,cfg,'https://preview.example.test');
assert.equal((await(await status(200,prefix,patient,undefined,base,cfg)).json()).mimePreview,true);
const jpg64="/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/2wBDAQkJCQwLDBgNDRgyIRwhMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjL/wAARCAABAAEDASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwD3GiiitBH/2Q==";
const png64="iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGP48OEXAAWuAtsvac4rAAAAAElFTkSuQmCC";
const one=(name,data,visit)=>({files:[{name,data,category:'report'}],...(visit?{visit}:{})});
const seen=new Map();
for(const [name,data,mime] of [['type-fixture.pdf',sample,'application/pdf'],['type-fixture.PNG',png64,'image/png'],['type-fixture.jpg',jpg64,'image/jpeg'],['type-fixture.jpeg',jpg64,'image/jpeg']]){
 const b=one(name,data);
 await status(201,prefix,patient,b,base,cfg);
 const row=(await listed(patient)).items.find(x=>x.name===name);
 assert.ok(row);
 seen.set(row.id,name);
 const resource=prefix+'/download?id='+row.id;
 await status(404,resource,other,undefined,base,cfg);
 const downloaded=await status(200,resource,patient,undefined,base,cfg);
 assert.equal(downloaded.headers.get('content-type'),mime);
 assert.equal(downloaded.headers.get('x-content-type-options'),'nosniff');
 assert.match(downloaded.headers.get('content-disposition'),/^attachment/);
 assert.deepEqual(Buffer.from(await downloaded.arrayBuffer()),Buffer.from(data,'base64'));
}
const typedDenied=one('typed-denied.jpg',png64);
const sizeWithTyped=objects.size;
await status(415,prefix,patient,typedDenied,base,cfg);
await status(413,prefix,patient,one('too-large.png','A'.repeat(3*1024*1024)),base,cfg);
assert.equal(objects.size,sizeWithTyped);
const typedVisit=one('type-visit.png',png64,'pfvisit');
await status(403,prefix,doctor,typedVisit,base,cfg);
await status(200,prefix+'/grant',patient,grant,base,cfg);
try{
 await status(201,prefix,doctor,typedVisit,base,cfg);
 const row=(await listed(patient)).items.find(x=>x.name==='type-visit.png');
 assert.ok(row);
 seen.set(row.id,row.name);
 await status(404,prefix+'/download?id='+row.id,doctor,undefined,base,cfg);
}finally{await status(200,prefix+'/grant',patient,{...grant,allow:false},base,cfg);}
for(const id of seen.keys()){
 await status(200,prefix+'/delete',patient,{id},base,cfg);
 assert.equal(objects.has('synthetic/'+id),false);
}
assert.equal((await listed(patient)).items.some(x=>seen.has(x.id)),false);
console.log('MIME-only preview accepts PDF, PNG, JPG and JPEG; verified visit authorization, private download headers and exact bytes, rejection and cleanup.');

const canonical='https://www.unicareegy.com';
const production={DB,PRODUCTION:true,PROFILE_FILES_LIVE:true,PROFILE_FILES_BUCKET:bucket};
await status(404,prefix,patient,undefined,canonical,production,'https://wrong.example');
await status(401,prefix,null,undefined,canonical,production,canonical);
const check=one('production-synthetic.png',png64);
await status(403,prefix,patient,check,'https://wrong.example',production,canonical);
await status(201,prefix,patient,check,canonical,production,canonical);
const listedLive=await (await status(200,prefix,patient,undefined,canonical,production,canonical)).json();
const rowLive=listedLive.items.find(x=>x.name==='Document.png');
assert.ok(rowLive&&objects.has('production/'+rowLive.id));
const downloadLive=prefix+'/download?id='+rowLive.id;
await status(404,downloadLive,other,undefined,canonical,production,canonical);
const bytesLive=await status(200,downloadLive,patient,undefined,canonical,production,canonical);
assert.deepEqual(Buffer.from(await bytesLive.arrayBuffer()),Buffer.from(png64,'base64'));
const originalBytes=objects.get('production/'+rowLive.id);
objects.set('production/'+rowLive.id,Buffer.alloc(Buffer.from(png64,'base64').length,1));
await status(410,downloadLive,patient,undefined,canonical,production,canonical);
objects.set('production/'+rowLive.id,originalBytes);
const settings=await (await status(200,'/api/profile',patient,undefined,canonical,production,canonical)).json();
assert.equal(settings.documentPilot,true);assert.equal(settings.liveDocumentUploads,true);
await status(404,prefix+'/template',patient,undefined,canonical,production,canonical);
await status(200,prefix+'/delete',patient,{id:rowLive.id},canonical,production,canonical);
assert.equal(objects.has('production/'+rowLive.id),false);
console.log('Canonical production worker branch exercised with fictional accounts and mock storage only: protected upload, exact bytes, cross-account denial and deletion.');
const liveGrant=(role,allow)=>status(200,prefix+'/grant',patient,{visit:'pfvisit',role,allow},canonical,production,canonical);
for(const [role,provider] of [['doctor',doctor],['facility',facility]]){
 await liveGrant(role,false);
 await status(403,prefix,provider,{...check,visit:'pfvisit'},canonical,production,canonical);
 await liveGrant(role,true);
 await status(201,prefix,provider,{...check,visit:'pfvisit'},canonical,production,canonical);
 const d=(await (await status(200,prefix,patient,undefined,canonical,production,canonical)).json()).items.find(x=>objects.has('production/'+x.id));
 assert.ok(d);await status(404,prefix+'/download?id='+d.id,provider,undefined,canonical,production,canonical);
 await status(200,prefix+'/delete',patient,{id:d.id},canonical,production,canonical);
 await liveGrant(role,false);
}
assert.equal([...objects.keys()].some(k=>k.startsWith('production/')),false);
console.log('Doctor and facility production uploads require current patient permission, are owner-readable only, and are removed after verification.');

// Make both requests finish writing bytes before either publishes its manifest.
const capDocs=Array.from({length:49},()=>crypto.randomUUID());
const statusLive=(code,path,c,b)=>status(code,path,c,b,canonical,production,canonical);
const capCheck=(c,b)=>req(prefix,c,b,canonical,production,canonical);
const countOwned=d.prepare("SELECT count(*) AS n FROM records WHERE kind='profile-file' AND json_extract(data,'$.owner')=? AND coalesce(json_extract(data,'$.deletion'),'')<>'purged'");
const capPatient=await actor('pfcap','patient'),capVisit='pfcapvisit';
d.prepare('INSERT INTO slots VALUES (?,?,?,?)').run('pfcapslot','PFD','2025-11-01','11:00');
d.prepare('INSERT INTO bookings VALUES (?,?,?,?,?)').run(capVisit,'pfcap','pfcapslot','Attended',JSON.stringify({doctor:'PFD',facility:'PFF'}));
const capGrant=(role,allow)=>statusLive(200,prefix+'/grant',capPatient,{visit:capVisit,role,allow});
for(const [i,id] of capDocs.entries())put.run('profile-file',id,JSON.stringify({owner:'pfcap',name:'Fixture.pdf',category:'report',created:new Date().toISOString(),...(i===0?{deletion:'pending'}:{})}));
await capGrant('doctor',true);
await capGrant('facility',true);
for(const rival of [[capPatient,check],[doctor,{...check,visit:capVisit}],[facility,{...check,visit:capVisit}]]){

 const priorAudit=d.prepare("SELECT count(*) AS n FROM audit WHERE event='profile document uploaded'").get().n;
 let arrived=0,release;
 const both=new Promise(r=>{release=r;});
 const waitForBoth=AbortSignal.timeout(4000);
 afterPut=async()=>{
  if(++arrived===2)release();
  await Promise.race([both,new Promise((_,reject)=>waitForBoth.addEventListener('abort',()=>reject(Error('Both test uploads did not reach storage.')),{once:true}))]);
 };
 const responses=await Promise.all([capCheck(capPatient,check),capCheck(...rival)]);
 afterPut=null;
 assert.equal(arrived,2);
 assert.deepEqual(responses.map(r=>r.status).sort(),[201,409]);
 assert.equal(countOwned.get('pfcap').n,50);
 assert.equal(d.prepare("SELECT count(*) AS n FROM audit WHERE event='profile document uploaded'").get().n,priorAudit+1);
 const keys=[...objects.keys()].filter(k=>k.startsWith('production/'));
 assert.equal(keys.length,1);
 const winner=keys[0].split('/').at(-1);
 await statusLive(200,prefix+'/download?id='+winner,capPatient);
 for(const c of [doctor,facility,patient])await statusLive(404,prefix+'/download?id='+winner,c);
 await statusLive(200,prefix+'/delete',capPatient,{id:winner});
 assert.equal(countOwned.get('pfcap').n,49);
 assert.ok(!objects.has(keys[0]));
}
await capGrant('doctor',false);
await capGrant('facility',false);
for(const id of capDocs)d.prepare("DELETE FROM records WHERE kind='profile-file' AND id=?").run(id);
assert.equal([...objects.keys()].some(k=>k.startsWith('production/')),false);
console.log('Concurrent owner and delegated uploads cannot exceed the final document slot; losing writes are not audited as uploads and their objects are cleaned.');
// Exercise authenticated production-mode deletion with the real budget adapter,
// but local SQLite, a virtual R2 transport, and fictional profile data only.
const {meteredProfileBucket}=await import('./profile-private-r2.mjs');
const virtualR2=new Map();
let deleteCalls=0;
const metered=meteredProfileBucket(DB,{
 async put(id,bytes){virtualR2.set(id,bytes);},
 async get(id){return virtualR2.has(id)?{body:virtualR2.get(id)}:null;},
 async delete(id){deleteCalls++;if(deleteUnavailable)throw Error('Synthetic R2 outage.');virtualR2.delete(id);}
},{ops:1});
const meteredEnv={...production,PROFILE_FILES_BUCKET:metered};
await status(201,prefix,patient,check,canonical,meteredEnv,canonical);
const [meteredId]=virtualR2.keys();
assert.ok(meteredId);
const meteredDownload=prefix+'/download?id='+meteredId;
await status(429,meteredDownload,patient,undefined,canonical,meteredEnv,canonical);
await status(404,prefix+'/delete',other,{id:meteredId},canonical,meteredEnv,canonical);
assert.equal(deleteCalls,0);
deleteUnavailable=true;
try{
 const response=await status(202,prefix+'/delete',patient,{id:meteredId},canonical,meteredEnv,canonical);
 assert.deepEqual(await response.json(),{ok:false,pending:true});
 assert.equal(virtualR2.has(meteredId),true);
 assert.ok(d.prepare("SELECT 1 FROM records WHERE kind='profile-r2-reservation' AND id=?").get(meteredId));
 await status(404,meteredDownload,patient,undefined,canonical,meteredEnv,canonical);
}finally{deleteUnavailable=false;}
await status(200,prefix+'/delete',patient,{id:meteredId},canonical,meteredEnv,canonical);
assert.equal(virtualR2.size,0);
assert.equal(d.prepare("SELECT 1 FROM records WHERE kind='profile-r2-reservation' AND id=?").get(meteredId),undefined);
await status(200,prefix+'/delete',patient,{id:meteredId},canonical,meteredEnv,canonical);
assert.equal(deleteCalls,2);
assert.equal(d.prepare('SELECT count(*) AS n FROM audit WHERE id=?').get('profile-file-delete:'+meteredId).n,1);
assert.equal(d.prepare("SELECT data FROM records WHERE kind='profile-r2-ops'").get().data,'1');
console.log('With the production document counter exhausted: owner hide/retry/purge, reserved bytes, exact-key ownership, idempotency and unchanged quota verified.');
