import assert from 'node:assert/strict';
import {articles} from '../public/blog-seed.mjs';
import {DatabaseSync} from 'node:sqlite';
import {handle, normalizeVercelURL, migrate, rotateDemoAdmin, previewTursoCredentials} from '../api/unicare.mjs';
import {sqliteAdapter} from './turso.mjs';
import worker from './index.mjs';

assert.equal(normalizeVercelURL('https://demo.example/api/unicare?__uc_path=%2Fapi%2Farticle&id=A01').href,'https://demo.example/api/article?id=A01');
assert.equal(normalizeVercelURL('https://demo.example/api/unicare?__uc_path=%2F%2Fbad.example'),null);
assert.equal(normalizeVercelURL('https://demo.example/api/unicare?__uc_path=%2F..%2Fapi'),null);
delete process.env.TURSO_DATABASE_URL;delete process.env.TURSO_AUTH_TOKEN;
const rq=(p,method='GET',body,headers={})=>new Request('https://demo.example'+p,{method,headers,...(body===undefined?{}:{body})});
const html=await handle(rq('/api/unicare?__uc_path=/'));
assert.equal(html.status,200);assert.match(await html.text(),/<title>UniCare<\/title>/);
assert.equal((await handle(rq('/api/unicare?__uc_path=/app.mjs'))).status,200);
const catalog=await handle(rq('/api/unicare?__uc_path=/api/catalog'));
const fallback=await catalog.json();assert.equal(fallback.databaseConfigured,false);assert.equal(fallback.articles.length,articles.length);assert.equal(fallback.facilities.length,10);
assert.equal((await handle(rq('/api/unicare?__uc_path=/api/login','POST','{}',{'content-type':'application/json'}))).status,503);
assert.equal((await handle(rq('/api/unicare?__uc_path=/api/article&id=A01'))).status,200);

// Preview must never use integration credentials shared with Production.
const genericEnv={TURSO_DATABASE_URL:'libsql://production.invalid',TURSO_AUTH_TOKEN:'production-fixture'};
const stagingEnv={...genericEnv,UNICARE_PREVIEW_TURSO_DATABASE_URL:'libsql://staging.invalid',UNICARE_PREVIEW_TURSO_AUTH_TOKEN:'staging-fixture'};
assert.deepEqual(previewTursoCredentials(stagingEnv),{TURSO_DATABASE_URL:'libsql://staging.invalid',TURSO_AUTH_TOKEN:'staging-fixture'});
assert.equal(previewTursoCredentials(genericEnv),null);
assert.equal(previewTursoCredentials({...stagingEnv,UNICARE_PREVIEW_TURSO_DATABASE_URL:'https://production.invalid'}),null);
assert.equal(previewTursoCredentials({...stagingEnv,UNICARE_PREVIEW_TURSO_AUTH_TOKEN:genericEnv.TURSO_AUTH_TOKEN}),null);
assert.equal(previewTursoCredentials({...stagingEnv,UNICARE_PREVIEW_TURSO_DATABASE_URL:'not-a-url'}),null);
const originalVercelEnv=process.env.VERCEL_ENV;
process.env.VERCEL_ENV='preview';
Object.assign(process.env,genericEnv);
const {handle:previewHandle}=await import('../api/unicare.mjs?test-preview-isolation');
const previewLogin=await previewHandle(rq('/api/unicare?__uc_path=/api/login','POST','{}',{'content-type':'application/json'}));
assert.equal(previewLogin.status,503);
assert.match((await previewLogin.json()).error,/^Connect a Turso database/);
assert.equal((await (await previewHandle(rq('/api/unicare?__uc_path=/api/catalog'))).json()).databaseConfigured,false);
delete process.env.TURSO_DATABASE_URL;
delete process.env.TURSO_AUTH_TOKEN;
if(originalVercelEnv===undefined)delete process.env.VERCEL_ENV;else process.env.VERCEL_ENV=originalVercelEnv;
console.log('Vercel Preview ignored shared Turso credentials; fallback and sign-in gate passed.');

const connection=new DatabaseSync(':memory:');
let beforeBookingWrite;
function execute({sql,args}){if(sql.startsWith('UPDATE OR IGNORE bookings'))beforeBookingWrite?.();const s=connection.prepare(sql);if(/^\s*(select|pragma)/i.test(sql))return {rows:s.all(...args),rowsAffected:0};return {rows:[],rowsAffected:Number(s.run(...args).changes)};}
const DB=sqliteAdapter({async execute(q){return execute(q)},async batch(q,mode){assert.equal(mode,'write');return q.map(execute)}});
await migrate(DB);
const env={DB,UNICARE_ADMIN_PASSWORD:'fixture-long-admin-password',UNICARE_TEST_PASSWORD:'fixture-long-other-password'};
const dbCatalog=await worker.fetch(rq('/api/catalog'),env);
assert.equal(dbCatalog.status,200);
assert.equal((await dbCatalog.json()).doctors.length,20);
const login=await worker.fetch(rq('/api/login','POST',JSON.stringify({username:'demo-admin',password:env.UNICARE_ADMIN_PASSWORD}),{'content-type':'application/json','origin':'https://demo.example'}),env);
assert.equal(login.status,200);
const cookie=login.headers.get('set-cookie').split(';')[0];
const cms=await worker.fetch(rq('/api/cms?kind=article','GET',undefined,{cookie}),env);
assert.equal((await cms.json()).rows.length,articles.length);
const newAdminPassword='fixture-rotated-admin-password';
const patientBefore=await DB.prepare("SELECT salt,secret FROM accounts WHERE id='demo-patient'").first();
const signIn=password=>worker.fetch(rq('/api/login','POST',JSON.stringify({username:'demo-admin',password}),{'content-type':'application/json','origin':'https://demo.example'}),env);
await rotateDemoAdmin(DB,{UNICARE_ADMIN_PASSWORD_VERSION:'2',UNICARE_ADMIN_PASSWORD:newAdminPassword});
assert.equal((await worker.fetch(rq('/api/cms?kind=article','GET',undefined,{cookie}),env)).status,401);
assert.equal((await signIn(env.UNICARE_ADMIN_PASSWORD)).status,401);
const rotated=await signIn(newAdminPassword);
assert.equal(rotated.status,200);
const rotatedCookie=rotated.headers.get('set-cookie').split(';')[0];
await rotateDemoAdmin(DB,{UNICARE_ADMIN_PASSWORD_VERSION:'2',UNICARE_ADMIN_PASSWORD:newAdminPassword});
await rotateDemoAdmin(DB,{UNICARE_ADMIN_PASSWORD_VERSION:'1',UNICARE_ADMIN_PASSWORD:env.UNICARE_ADMIN_PASSWORD});
assert.equal((await worker.fetch(rq('/api/cms?kind=article','GET',undefined,{cookie:rotatedCookie}),env)).status,200);
assert.deepEqual(await DB.prepare("SELECT salt,secret FROM accounts WHERE id='demo-patient'").first(),patientBefore);
console.log('Vercel routing, read-only fallback, migration, database login and CMS checks passed.');
const accountPath='/api/profile-detail?account=demo-patient';
const adminGet=path=>worker.fetch(rq(path,'GET',undefined,{cookie:rotatedCookie}),env);
const adminPatch=data=>worker.fetch(rq(accountPath,'POST',JSON.stringify(data),{cookie:rotatedCookie,origin:'https://demo.example','content-type':'application/json'}),env);
const detail=await (await adminGet(accountPath)).json();
assert.equal(detail.coverage.company,'Golden Delta Demo Assurance');
assert.ok(detail.documents.length && detail.documents.every(d=>!('content' in d)&&!('id' in d)));
assert.ok(!('allergies' in detail.values));
assert.equal((await adminGet('/api/document?id=seed-doc')).status,403);
assert.equal((await adminPatch({allergies:'Sample allergy flag'})).status,400);
assert.equal((await adminPatch({contact:'arbitrary input'})).status,400);
assert.equal((await adminPatch({plan:'0'})).status,200);
// Replay the profile migration with previously saved records and a booking in place.
await DB.prepare("INSERT INTO bookings VALUES ('fixture-booking','demo-patient','fixture-slot','Cancelled','{}')").run();
await DB.prepare("DELETE FROM records WHERE kind='internal' AND id='sample-profiles-v1'").run();
const restarted=(await import('./index.mjs?profile-migration-replay')).default;
await restarted.fetch(rq('/api/catalog'),env);
assert.equal((await (await adminGet(accountPath)).json()).coverage.company,'Blue Nile Demo Insurance');
assert.deepEqual(await DB.prepare("SELECT salt,secret FROM accounts WHERE id='demo-patient'").first(),patientBefore);
assert.equal((await DB.prepare("SELECT count(*) AS n FROM documents WHERE id='seed-doctor-credential'").first()).n,1);
assert.equal((await DB.prepare("SELECT state FROM bookings WHERE id='fixture-booking'").first()).state,'Cancelled');
console.log('Synthetic profiles, restricted document metadata, assignment updates and idempotent migration passed.');

// Model an already-due visit to exercise settlement without moving the system clock.
const receiptFixture={currency:'EGP',base:30000,eligible:30000,percent:80,insurer:24000,extra:0,due:6000,at:'2020-01-01T10:00:00Z'};
const visit={doctor:'DR1',facility:'UC01',doctorName:'Fixture clinician',facilityName:'Fixture clinic',date:'2020-01-02',time:'10:00',plan:'Synthetic plan',status:'In network',approval:'Approved',claim:'Not submitted',receipt:receiptFixture};
await DB.prepare("INSERT INTO bookings VALUES ('past-fixture','demo-patient','past-fixture-slot','Confirmed',?)").bind(JSON.stringify(visit)).run();
const visitAction=(id,action)=>worker.fetch(rq('/api/booking-action','POST',JSON.stringify({id,action}),{cookie:rotatedCookie,origin:'https://demo.example','content-type':'application/json'}),env);
for(const action of ['attend','claim','settle','collect'])assert.equal((await visitAction('past-fixture',action)).status,200,action);
assert.equal((await visitAction('past-fixture','collect')).status,409);
await DB.prepare("INSERT INTO bookings VALUES ('missed-fixture','demo-patient','missed-fixture-slot','Confirmed',?)").bind(JSON.stringify(visit)).run();
assert.equal((await visitAction('missed-fixture','no-show')).status,200);
const adminBookings=await (await adminGet('/api/bookings')).json(),finished=adminBookings.bookings.find(b=>b.id==='past-fixture'),missed=adminBookings.bookings.find(b=>b.id==='missed-fixture');
assert.deepEqual(finished.receipt,receiptFixture);assert.equal(finished.claim,'Paid (demo)');assert.equal(finished.financial.paid,6000);assert.equal(missed.financial.target,0);
const slotInsert=DB.prepare('INSERT INTO slots VALUES (?,?,?,?)');
for(const doctor of ['DR1','DR2','DR3'])await slotInsert.bind('overlap-'+doctor,doctor,'2099-01-01','11:15').run();
await DB.prepare("UPDATE records SET data=json_set(data,'$.account','demo-doctor') WHERE kind='doctor' AND id='DR3'").run();
const addVisit=DB.prepare("INSERT OR IGNORE INTO bookings VALUES (?,?,?,'Confirmed',?)");
assert.equal((await addVisit.bind('a','p1','overlap-DR1',JSON.stringify(visit)).run()).meta.changes,1);
assert.equal((await addVisit.bind('b','p1','overlap-DR2',JSON.stringify(visit)).run()).meta.changes,0);
assert.equal((await addVisit.bind('c','p2','overlap-DR3',JSON.stringify(visit)).run()).meta.changes,0);
console.log('Attendance, no-show, simulated settlement and overlapping patient/clinician checks passed.');

// Fire the same authenticated endpoints used by Accounts CMS and Reservations.
const insurerReq=(path,c,body,origin='https://demo.example')=>worker.fetch(rq(path,body===undefined?'GET':'POST',
 body===undefined?undefined:JSON.stringify(body),{...(c?{cookie:c}:{}),...(origin?{origin}:{}),'content-type':'application/json'}),env);
const insurerAssert=async(status,...args)=>{const r=await insurerReq(...args);assert.equal(r.status,status,r.status===status?'':await r.text());return r;};
const sampleReviewer=connection.prepare("SELECT salt,secret FROM accounts WHERE id='demo-insurance'").get();
connection.prepare("INSERT INTO accounts(id,username,role,display,salt,secret) VALUES ('other-demo-reviewer','other-demo-reviewer','insurer','Other demo reviewer',?,?)").run(sampleReviewer.salt,sampleReviewer.secret);
const reviewLogin=async username=>(await insurerAssert(200,'/api/login',null,{username,password:env.UNICARE_TEST_PASSWORD})).headers.get('set-cookie').split(';')[0];
const reviewer0=await reviewLogin('demo-insurance'),reviewer1=await reviewLogin('other-demo-reviewer');
const changeScope=(c,account,plan,origin)=>insurerReq('/api/cms/insurance-reviewer',c,{account,plan},origin);
const reviewQueue=async c=>(await (await insurerAssert(200,'/api/bookings',c)).json()).bookings;
const reviewAction=(status,c,id,action,origin)=>insurerAssert(status,'/api/booking-action',c,{id,action},origin);
const insertReview=connection.prepare("INSERT INTO bookings VALUES (?,'demo-patient',?,?,?)");
for(const [id,planId,state,approval,claim,status] of [
 ['review-0','0','Confirmed','Pending','Not submitted','Preauthorization required'],
 ['review-1','1','Attended','Approved','Submitted','In network'],
 ['review-self','0','Confirmed','Pending','Not submitted','Self-pay'],
 ['review-out','1','Attended','Approved','Submitted','Out of network'],
 ['review-legacy',undefined,'Attended','Approved','Submitted','In network'],
 ['qa-live-review','0','Attended','Approved','Submitted','In network']
])insertReview.run(id,id+'-slot',state,JSON.stringify({...visit,planId,approval,claim,status}));
// A normal booking with a matching plan is still outside the synthetic review queue.
connection.prepare("INSERT INTO bookings VALUES ('review-regular-patient','regular-patient-fixture','review-regular-slot','Confirmed',?)")
 .run(JSON.stringify({...visit,planId:'0',approval:'Pending',claim:'Not submitted',status:'Preauthorization required'}));
assert.deepEqual(await reviewQueue(reviewer0),[]);
await reviewAction(404,reviewer0,'review-0','approve');
assert.equal((await changeScope(reviewer0,'demo-insurance','0')).status,403);
assert.equal((await changeScope(rotatedCookie,'demo-insurance','0','https://wrong.example')).status,403);
assert.equal((await changeScope(rotatedCookie,'demo-insurance','0',null)).status,403);
assert.equal((await changeScope(rotatedCookie,'demo-patient','0')).status,404);
assert.equal((await changeScope(rotatedCookie,'demo-insurance','x')).status,400);
assert.equal((await changeScope(rotatedCookie,'demo-insurance','0')).status,200);
assert.equal((await changeScope(rotatedCookie,'demo-insurance','0')).status,200);
assert.equal((await changeScope(rotatedCookie,'other-demo-reviewer','1')).status,200);
const scopedAccounts=(await (await adminGet('/api/cms?kind=account')).json()).rows;
assert.equal(scopedAccounts.find(x=>x.id==='demo-insurance').reviewPlan,'0');
assert.equal(scopedAccounts.find(x=>x.id==='other-demo-reviewer').reviewPlan,'1');
assert.equal(connection.prepare("SELECT count(*) AS n FROM audit WHERE subject='demo-insurance' AND event='assigned demo insurance reviewer to plan 0'").get().n,1);
assert.deepEqual((await reviewQueue(reviewer0)).map(x=>x.id),['review-0']);
assert.deepEqual((await reviewQueue(reviewer1)).map(x=>x.id),['review-1']);
await reviewAction(404,reviewer1,'review-0','approve');
await reviewAction(404,reviewer0,'review-regular-patient','approve');
await reviewAction(404,reviewer0,'review-1','settle');
await reviewAction(404,reviewer1,'review-legacy','settle');
await reviewAction(404,reviewer0,'qa-live-review','settle');
await reviewAction(403,reviewer0,'review-0','approve',null);
await reviewAction(409,reviewer0,'review-0','collect');
beforeBookingWrite=()=>connection.prepare("DELETE FROM records WHERE kind='insurance-reviewer' AND id='demo-insurance'").run();
await reviewAction(409,reviewer0,'review-0','approve');
beforeBookingWrite=null;
assert.equal(connection.prepare("SELECT json_extract(data,'$.approval') AS approval FROM bookings WHERE id='review-0'").get().approval,'Pending');
assert.equal((await changeScope(rotatedCookie,'demo-insurance','0')).status,200);
await reviewAction(200,reviewer0,'review-0','approve');
await reviewAction(200,reviewer1,'review-1','settle');
assert.equal((await reviewQueue(reviewer0))[0].approval,'Approved');
assert.equal((await reviewQueue(reviewer1))[0].claim,'Paid (demo)');
await insurerAssert(403,'/api/lookup',reviewer0,{id:'UC-DEMO-0001'}); // no consent
connection.prepare("UPDATE accounts SET lookup=1 WHERE id='demo-patient'").run();
await insurerAssert(200,'/api/lookup',reviewer0,{id:'UC-DEMO-0001'});
await insurerAssert(403,'/api/lookup',reviewer1,{id:'UC-DEMO-0001'});
connection.prepare("UPDATE records SET data=json_set(data,'$.active',json('false')) WHERE kind='insurer' AND id='1'").run();
assert.deepEqual(await reviewQueue(reviewer1),[]);
assert.equal((await changeScope(rotatedCookie,'other-demo-reviewer','1')).status,409);
assert.equal((await changeScope(rotatedCookie,'demo-insurance',null)).status,200);
assert.deepEqual(await reviewQueue(reviewer0),[]);
await reviewAction(404,reviewer0,'review-0','deny');
console.log('Demo reviewer workflow passed: CMS assignment, isolation, revoked scope at update, prior approval, simulated settlement, consented lookup, inactive plans, and unlink.');

// Exercise the actual Node adapter with no Turso connection or live requests.
const {default:nodeAdapter}=await import('../api/unicare.mjs');
process.env.VERCEL_ENV='production';
process.env.UNICARE_AVATAR_LIVE=process.env.UNICARE_CMS_COVER_LIVE='1';
const rawRequest=async(path,body,host='www.unicareegy.com',asStream=false)=>{
 const res={statusCode:200,setHeader(){},end(){}};
 const req={url:'/api/unicare?__uc_path='+encodeURIComponent(path),method:'POST',
  headers:{host,'x-forwarded-proto':'https',origin:'https://'+host,'content-type':'application/octet-stream'},
  ...(asStream?{async *[Symbol.asyncIterator](){yield body.subarray(0,25000);yield body.subarray(25000);}}:{body})};
 await nodeAdapter(req,res);return res.statusCode;
};
for(const path of ['/api/profile-avatar','/api/cms-cover']){
 assert.equal(await rawRequest(path,Buffer.alloc(131072)),503);
 assert.equal(await rawRequest(path,Buffer.alloc(131072),'www.unicareegy.com',true),503);
 assert.equal(await rawRequest(path,Buffer.alloc(131073)),413);
 assert.equal(await rawRequest(path,{unexpected:true}),415);
 assert.equal(await rawRequest(path,Buffer.alloc(1024),'preview.example'),404);
}
delete process.env.VERCEL_ENV;delete process.env.UNICARE_AVATAR_LIVE;delete process.env.UNICARE_CMS_COVER_LIVE;
