import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFile} from 'node:fs/promises';
import worker from './index.mjs';

const origin='https://unicare.local',db=new DatabaseSync(':memory:');
db.exec(await readFile(new URL('../drizzle/0000_unicare.sql',import.meta.url),'utf8'));
const stmt=(sql,args=[])=>({
 sql,args,bind:(...values)=>stmt(sql,values),
 async first(){return db.prepare(sql).get(...args)??null;},
 async all(){return {results:db.prepare(sql).all(...args)};},
 async run(){return {meta:db.prepare(sql).run(...args)};}
});
const adapter={prepare:stmt,async batch(statements){
 db.exec('BEGIN IMMEDIATE');
 try{
  const results=statements.map(({sql,args})=>{
   const prep=db.prepare(sql);
   return prep.columns().length?{results:prep.all(...args)}:{meta:prep.run(...args)};
  });
  db.exec('COMMIT');return results;
 }catch(e){db.exec('ROLLBACK');throw e;}
}};
const env={DB:adapter,UNICARE_ADMIN_PASSWORD:'archive-fixture-admin-password',UNICARE_TEST_PASSWORD:'archive-fixture-user-password'};
const req=(path,body,cookie,requestOrigin=origin)=>worker.fetch(new Request(origin+path,{method:'POST',
 headers:{...(requestOrigin?{origin:requestOrigin}:{}),...(cookie?{cookie}:{}),'content-type':'application/json'},
 body:JSON.stringify(body)}),env);
async function login(username,password){
 const response=await req('/api/login',{username,password});
 assert.equal(response.status,200);
 return response.headers.get('set-cookie').split(';')[0];
}
const admin=await login('demo-admin',env.UNICARE_ADMIN_PASSWORD);
const patient=await login('demo-patient',env.UNICARE_TEST_PASSWORD);
const beforeDocuments=db.prepare('SELECT * FROM documents ORDER BY id').all();
const beforeSlots=db.prepare("SELECT * FROM slots WHERE doctor='DR1' ORDER BY id").all();
const bulk=(kind,ids,cookie=admin,requestOrigin=origin,action='archive')=>req('/api/cms/bulk',{kind,action,ids},cookie,requestOrigin);
const get=(kind,id)=>JSON.parse(db.prepare('SELECT data FROM records WHERE kind=? AND id=?').get(kind,id).data);
const put=(kind,id,data)=>db.prepare('INSERT INTO records VALUES (?,?,?)').run(kind,id,JSON.stringify(data));
const audit=()=>db.prepare("SELECT actor,event,subject FROM audit WHERE event LIKE 'archived %' ORDER BY rowid").all().map(x=>({...x}));
assert.equal((await bulk('article',['A01'],null)).status,401);
assert.equal((await bulk('article',['A01'],patient)).status,403);
assert.equal((await bulk('article',['A01'],admin,'https://untrusted.invalid')).status,403);
assert.equal((await bulk('article',['A01'],admin,null)).status,403);
for(const kind of ['account','page','audit','claim','insurer','contact','private-profile']){
 assert.equal((await bulk(kind,['A01'])).status,400);
}
for(const ids of [[],['A01','A01'],['A01','incorrect id'],[123],Array.from({length:51},(_,i)=>'r'+i)]){
 assert.equal((await bulk('article',ids)).status,400);
}
assert.equal((await bulk('article',['A01'],admin,origin,'delete')).status,400);
assert.equal((await bulk('article',['A01','not-present'])).status,404);
assert.equal(get('article','A01').active,true);
assert.deepEqual(audit(),[]);
const before=get('article','A01');
let result=await bulk('article',['A01','A02']);
assert.equal(result.status,200);
assert.deepEqual(await result.json(),{ok:true,archived:2});
assert.deepEqual(get('article','A01'),{...before,active:false});
assert.equal(get('article','A02').active,false);
assert.deepEqual(audit(),[{actor:'demo-admin',event:'archived article selection',subject:'["A01","A02"]'}]);
result=await bulk('article',['A01','A02']);
assert.deepEqual(await result.json(),{ok:true,archived:0});
assert.equal(audit().length,1);
put('social','link-x',{network:'X',url:'https://x.com/fictional_test',active:true});
put('social','link-in',{network:'LinkedIn',url:'https://www.linkedin.com/company/fictional-test',active:true});
assert.deepEqual(await (await bulk('social',['link-x','link-in'])).json(),{ok:true,archived:2});
assert.equal(get('social','link-x').url,'https://x.com/fictional_test');

put('facility','EMPTY',{name:'Sample Facility',active:true});
const slot=db.prepare("SELECT id FROM slots WHERE doctor='DR1' LIMIT 1").get().id;
const booking=JSON.stringify({doctor:'DR1',facility:'UC01',claim:'Not submitted',receipt:{currency:'EGP',due:10000}});
db.prepare("INSERT INTO bookings VALUES ('check-booking','demo-patient',?,'Confirmed',?)").run(slot,booking);
assert.equal((await bulk('doctor',['DR2','DR1'])).status,409);
assert.equal(get('doctor','DR2').active,true);
assert.equal((await bulk('facility',['EMPTY','UC01'])).status,409);
assert.equal(get('facility','EMPTY').active,true);
db.prepare("UPDATE bookings SET state='Attended', data=json_set(data,'$.claim','Submitted') WHERE id='check-booking'").run();
assert.equal((await bulk('doctor',['DR1'])).status,409);
db.prepare("UPDATE bookings SET data=json_set(data,'$.claim','Paid (demo)') WHERE id='check-booking'").run();
assert.deepEqual(await (await bulk('doctor',['DR1','DR2'])).json(),{ok:true,archived:2});
assert.equal(get('doctor','DR1').account,'demo-doctor');
assert.deepEqual(JSON.parse(db.prepare("SELECT data FROM bookings WHERE id='check-booking'").get().data),
 {...JSON.parse(booking),claim:'Paid (demo)'});
const manager=await req('/api/manager-setup',{facility:'UC01',username:'demo-org-archive-test'},admin);
assert.equal(manager.status,201,await manager.text());
assert.equal((await bulk('facility',['EMPTY','UC01'])).status,409);
db.prepare("UPDATE accounts SET active=0 WHERE id='demo-org-archive-test'").run();
assert.deepEqual(await (await bulk('facility',['EMPTY','UC01'])).json(),{ok:true,archived:2});
assert.equal(get('facility','UC01').active,false);
assert.equal(get('page','home').active,true);
assert.equal(db.prepare("SELECT active FROM accounts WHERE id='demo-admin'").get().active,1);
assert.deepEqual(db.prepare('SELECT * FROM documents ORDER BY id').all(),beforeDocuments);
assert.deepEqual(db.prepare("SELECT * FROM slots WHERE doctor='DR1' ORDER BY id").all(),beforeSlots);
const edit={kind:'doctor',id:'DR1',active:true,fields:{display:'Restored sample',facility:'UC01',account:'demo-doctor'}};
assert.equal((await req('/api/cms',edit,admin)).status,409);
const restore={kind:'facility',id:'UC01',active:true,fields:{name:'Restored sample facility',type:'Clinic'}};
assert.equal((await req('/api/cms',restore,admin)).status,200);
assert.equal((await req('/api/cms',edit,admin)).status,200);
assert.equal(get('doctor','DR1').active,true);
console.log('CRM bulk archive: authorized same-origin POST, limits, atomic conflict, idempotence, reversibility and retained histories passed.');
