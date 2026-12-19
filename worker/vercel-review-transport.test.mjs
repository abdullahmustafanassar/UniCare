import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {createServer} from 'node:http';
import {DatabaseSync} from 'node:sqlite';
import {test} from 'node:test';
import {sqliteAdapter} from './turso.mjs';

// Run with node --experimental-test-module-mocks --test worker/vercel-review-transport.test.mjs.
// The real Node HTTP adapter handles every request; only the remote database binding is replaced.
test('Preview HTTP reviewer requires an assigned plan and stops approving after unlink',async t=>{
 const db=new DatabaseSync(':memory:'); t.after(()=>db.close());
 const staging='libsql://staging.invalid';
 const adminPassword=randomUUID(),demoPassword=randomUUID();
 const isolatedToken=randomUUID();
 const variables={VERCEL_ENV:'preview',UNICARE_PREVIEW_TURSO_DATABASE_URL:staging,
  UNICARE_PREVIEW_TURSO_AUTH_TOKEN:isolatedToken,UNICARE_ADMIN_PASSWORD:adminPassword,
  UNICARE_TEST_PASSWORD:demoPassword,
  TURSO_DATABASE_URL:'libsql://production.invalid',TURSO_AUTH_TOKEN:randomUUID()};
 for(const [k,v] of Object.entries(variables)){
  const old=process.env[k];process.env[k]=v;t.after(()=>{if(old===undefined)delete process.env[k];else process.env[k]=old;});
 }
 function execute({sql,args}){
  const s=db.prepare(sql);
  return /^\s*(SELECT|PRAGMA)/i.test(sql)?{rows:s.all(...args),rowsAffected:0}:{rows:[],rowsAffected:Number(s.run(...args).changes)};
 }
 const adapter=sqliteAdapter({async execute(q){return execute(q)},async batch(q){return q.map(execute)}});
 let databaseCalls=0;
 t.mock.module('./turso.mjs',{exports:{hostedDatabase(input){
  databaseCalls++;
  assert.equal(input.TURSO_DATABASE_URL,staging);
  assert.equal(input.TURSO_AUTH_TOKEN,isolatedToken);
  return adapter;
 }}});
 const {default:vercel}=await import('../api/unicare.mjs');
 let serverError;
 const server=createServer((req,res)=>void vercel(req,res).catch(error=>{serverError=error;res.statusCode=500;res.end();}));
 await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});
 t.after(()=>new Promise(resolve=>server.close(resolve)));
 const base='http://127.0.0.1:'+server.address().port;
 const call=async (route,{session,body,origin=base}={})=>{
  const result=await fetch(base+'/api/unicare?__uc_path='+encodeURIComponent(route),{
   method:body===undefined?'GET':'POST',
   headers:{...(session?{cookie:session}:{}),...(body===undefined?{}:{'content-type':'application/json',origin})},
   ...(body===undefined?{}:{body:JSON.stringify(body)})
  });
  if(serverError)throw serverError;
  return result;
 };
 const login=async (username,password)=>{
  const response=await call('/api/login',{body:{username,password}});
  assert.equal(response.status,200);
  const cookie=response.headers.get('set-cookie');
  assert.match(cookie,/HttpOnly/i);
  return cookie.split(';')[0];
 };
 assert.equal((await call('/api/bookings')).status,401);
 const reviewer=await login('demo-insurance',demoPassword);
 const admin=await login('demo-admin',adminPassword);
 const fixture='transport-approval-fixture';
 const insert=db.prepare("INSERT INTO bookings VALUES (?,?,?,'Confirmed',?)");
 const row={doctor:'DR1',facility:'UC01',doctorName:'Sample clinician',facilityName:'Sample clinic',
  date:'2099-01-01',time:'10:00',plan:'Sample plan',planId:'0',
  status:'Preauthorization required',approval:'Pending',claim:'Not submitted'};
 insert.run(fixture,'demo-patient','transport-slot',JSON.stringify(row));
 insert.run('transport-unscoped-fixture','transport-other-patient','transport-other-slot',JSON.stringify(row));
 const scope=plan=>call('/api/cms/insurance-reviewer',{session:admin,body:{account:'demo-insurance',plan}});
 const queue=async()=>{const response=await call('/api/bookings',{session:reviewer});assert.equal(response.status,200);return (await response.json()).bookings;};
 const approve=(id,origin=base)=>call('/api/booking-action',{session:reviewer,body:{id,action:'approve'},origin});
 assert.deepEqual(await queue(),[]);
 assert.equal((await approve(fixture)).status,404);
 assert.equal((await scope('0')).status,200);
 assert.deepEqual((await queue()).map(x=>x.id),[fixture]);
 assert.equal((await approve('transport-unscoped-fixture')).status,404);
 assert.equal((await approve(fixture,'https://unrelated.invalid')).status,403);
 assert.equal((await approve(fixture)).status,200);
 assert.equal((await queue())[0].approval,'Approved');
 assert.equal((await scope(null)).status,200);
 assert.deepEqual(await queue(),[]);
 assert.equal((await approve(fixture)).status,404);
 assert.equal(databaseCalls,1);
});
