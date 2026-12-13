import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFile} from 'node:fs/promises';
import worker,{canonicalOrigin} from './index.mjs';
import {warmCrmRelease} from '../api/unicare.mjs';
import {installVolumeOnAdminRead,qualifiesVolumeAdminRead} from './crm-volume-live.mjs';
const db=new DatabaseSync(':memory:');
db.exec(await readFile(new URL('../drizzle/0000_unicare.sql',import.meta.url),'utf8'));
const q=(sql,args=[])=>({sql,args,bind:(...v)=>q(sql,v),all:async()=>({results:db.prepare(sql).all(...args)}),first:async()=>db.prepare(sql).get(...args),run:async()=>({meta:db.prepare(sql).run(...args)})});
let adminBatches=0,fail=false,logOutput=[];
const log={info:(_,v)=>logOutput.push(JSON.parse(v)),warn:(_,v)=>logOutput.push(JSON.parse(v))};
const makeBinding=()=>({prepare:q,batch:async stmts=>{
 if(stmts.some(x=>x.args.includes('crm-volume-synthetic-v1'))){
  adminBatches++;
  if(fail)throw Error('sensitive connection details must not leak');
 }
 db.exec('BEGIN');
 try{const out=[];for(const stmt of stmts)out.push(await stmt.run());db.exec('COMMIT');return out;}
 catch(e){db.exec('ROLLBACK');throw e;}
}});
const env={DB:makeBinding(),UNICARE_ADMIN_PASSWORD:crypto.randomUUID(),UNICARE_TEST_PASSWORD:crypto.randomUUID()};
const url=canonicalOrigin+'/api/cms/dashboard', release={production:true,canonical:canonicalOrigin,seed:'dec13-v1'};
const headers={'sec-fetch-site':'same-origin','x-unicare-admin-read':'dashboard'};
const count=()=>db.prepare("SELECT count(*) AS n FROM bookings WHERE id GLOB 'qa-live-*'").get().n;
async function login(username,password){
 const r=await worker.fetch(new Request(canonicalOrigin+'/api/login',{method:'POST',body:JSON.stringify({username,password})}),env);
 assert.equal(r.status,200);return r.headers.get('set-cookie').split(';')[0];
}
async function route(req,opts=release,binding=env.DB){
 return worker.fetch(req,{...env,CRM_VOLUME:qualifiesVolumeAdminRead(req,opts)?()=>installVolumeOnAdminRead(binding,log):null});
}
const admin=await login('demo-admin',env.UNICARE_ADMIN_PASSWORD),patient=await login('demo-patient',env.UNICARE_TEST_PASSWORD);
try{
 assert.equal((await route(new Request(url,{headers}))).status,401);
 assert.equal((await route(new Request(url,{headers:{...headers,cookie:patient}}))).status,403);
 const request=(input=url,h=headers)=>new Request(input,{headers:{cookie:admin,...h}});
 for(const [req,opts] of [[request(),{...release,production:false}],[request(),{...release,seed:'wrong'}],
  [request('https://preview.example.invalid/api/cms/dashboard'),release],[request(url,{}),release],
  [request(url+'?ignored=1'),release],[request(url,{...headers,'sec-fetch-site':'cross-site'}),release]]){
  const res=await route(req,opts);assert.equal(res.status,200);assert.equal((await res.json()).fixture,undefined);
 }
 assert.equal(adminBatches,0);assert.equal(count(),0);
 fail=true;
 const failed=await (await route(request(),release,makeBinding())).json();
 assert.equal(failed.fixture.state,'blocked');assert.equal(failed.sampleReservations,0);
 assert(!JSON.stringify(failed).includes('sensitive connection'));
 assert.equal(count(),0);
 fail=false;
 const newBinding=makeBinding();
 const all=await Promise.all([route(request(),release,newBinding),route(request(),release,newBinding)]);
 for(const r of all){
  assert.equal(r.status,200);assert.match(r.headers.get('cache-control'),/no-store/);
  const data=await r.json();
  assert.deepEqual(data.fixture,{release:'dec13-v1',state:'installed',patients:100,doctors:100,hospitals:20,clinics:50,clinicianRecords:100,reservations:1000});
  assert.equal(data.sampleReservations,1000);
 }
 assert.equal(adminBatches,2);assert.equal(count(),1000); // failed attempt plus one installed batch
 assert.equal((await (await route(request(),release,makeBinding())).json()).fixture.state,'installed');
 assert.equal(adminBatches,2);
 assert.deepEqual(logOutput.map(r=>r.state),['blocked','installed']);
 const seed={VERCEL_ENV:'production',UNICARE_CRM_SEED_ON_DEPLOY:'dec13-v1'};
 const home=new Request(canonicalOrigin+'/');
 const refs=()=>db.prepare("SELECT count(*) AS n FROM records WHERE kind='reference-facility'").get().n;
 const checked=makeBinding();
 for(const [req,prod,config] of [[home,false,seed],[home,true,{...seed,VERCEL_ENV:'preview'}],
  [home,true,{...seed,UNICARE_CRM_SEED_ON_DEPLOY:'wrong'}],[new Request('https://preview.example.invalid/'),true,seed],
  [new Request(canonicalOrigin+'/?query=1'),true,seed],[new Request(canonicalOrigin+'/sitemap.xml'),true,seed],
  [new Request(canonicalOrigin+'/',{method:'HEAD'}),true,seed]]){
  assert.equal(warmCrmRelease(checked,req,prod,config,log),undefined);
 }
 assert.equal(refs(),0);
 const firstWarm=warmCrmRelease(checked,home,true,seed,log);
 assert.equal(warmCrmRelease(checked,home,true,seed,log),firstWarm);
 await firstWarm;
 assert.equal(adminBatches,2);
 assert.equal(refs(),70);
 assert.deepEqual(logOutput.at(-1),{state:'installed',hospitals:20,clinics:50});
 console.log('Production-volume hook: exact gates, admin-only execution, sanitized failures, one atomic batch and stored marker replay passed.');
}finally{db.close();}
