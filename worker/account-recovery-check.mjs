import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFile} from 'node:fs/promises';
import {createRecoveryHandler} from './account-recovery.mjs';

const origin='https://www.unicareegy.com', endpoint='/api/password-recovery';
const database=new DatabaseSync(':memory:');
database.exec(await readFile(new URL('../drizzle/0000_unicare.sql',import.meta.url),'utf8'));
const q=(sql,args=[])=>({
 sql,args,bind:(...values)=>q(sql,values),
 first:async()=>database.prepare(sql).get(...args)??null,
 run:async()=>({meta:database.prepare(sql).run(...args)})
});
const db={prepare:q,async batch(items){
 database.exec('BEGIN IMMEDIATE');
 try{
  const result=items.map(x=>({meta:database.prepare(x.sql).run(...x.args)}));
  database.exec('COMMIT');return result;
 }catch(e){database.exec('ROLLBACK');throw e;}
}};
const pw='fixture-password-existing',next='fixture-password-replacement';
const hashPassword=async (p,s)=>p+'--'+s;
const add=(id,role)=>database.prepare('INSERT INTO accounts(id,username,role,display,salt,secret) VALUES (?,?,?,?,?,?)').run(id,id,role,id,'old-salt',pw+'--old-salt');
add('demo-demo','patient');add('demo-other','patient');add('demo-patient','patient');add('demo-admin','admin');
database.prepare('INSERT INTO sessions VALUES (?,?,?)').run('session-a','demo-demo',1);
database.prepare('INSERT INTO sessions VALUES (?,?,?)').run('session-b','demo-other',1);
const current=()=>database.prepare('SELECT * FROM accounts WHERE id=?').get('demo-demo');
const config={enabled:'1',secret:'a'.repeat(45),apiKey:'fixture-mail-key'};
const email='verified-demo@example.invalid',other='unverified@example.invalid';
const auth=actor=>({db,actor,hashPassword,production:true,config});
let now=3_000_000,fail=false,mail=[];
const handler=createRecoveryHandler({clock:()=>now,delay:async()=>{},fetcher:async (url,init)=>{
 assert.equal(url,'https://api.resend.com/emails');
 assert.equal(init.headers.authorization,'Bearer fixture-mail-key');
 assert.match(init.headers['idempotency-key'],/^unicare-recovery-[a-f0-9-]{36}$/);
 const obj=JSON.parse(init.body);
 assert.equal(obj.from,'UniCare <info@unicareegy.com>');assert.equal(obj.to.length,1);
 assert.match(obj.html,/UniCare Egypt/);assert.match(obj.html,/unicare-email-header-cover\.png/);
 assert.match(obj.html,/Find Care in One Place/);assert.match(obj.text,/expires in 10 minutes/);
 if(fail)return new Response('',{status:401});
 mail.push({...obj,code:obj.text.match(/^\d{8}$/m)[0]});return Response.json({id:'sent'});
}});
const call=(body,actor,opts={})=>handler(new Request((opts.origin??origin)+endpoint,{method:body?'POST':'GET',headers:{origin:opts.requestOrigin??origin,'content-type':'application/json'},body:body?JSON.stringify(body):undefined}),{...auth(actor),...opts.env});
const begin=(alias='demo-demo',address=email)=>call({action:'reset-start',alias,email:address});
const confirm=(challenge,code,password=next)=>call({action:'reset-confirm',challenge,code,password});
const enroll=(address=email,password=pw)=>call({action:'enroll-start',email:address,password},current());
const verify=(challenge,code,actor=current())=>call({action:'enroll-confirm',challenge,code},actor);
const challenge=async r=>{assert.equal(r.status,202);return (await r.json()).challenge};
assert.equal((await call(null,null,{env:{production:false}})).status,200);
assert.deepEqual(await (await call(null,null,{env:{production:false}})).json(),{enabled:false,eligible:false,verified:false});
assert.equal((await call({action:'reset-start',alias:'demo-demo',email},null,{env:{config:{}}})).status,503);
assert.equal((await call({action:'reset-start',alias:'demo-demo',email},null,{origin:'https://preview.invalid',requestOrigin:'https://preview.invalid'})).status,503);
assert.equal((await call({action:'reset-start',alias:'demo-demo',email},null,{requestOrigin:'https://other.invalid'})).status,403);
assert.equal((await call({action:'enroll-start',email,password:pw})).status,401);
for(const id of ['demo-patient','demo-admin']){
 const seeded=database.prepare('SELECT * FROM accounts WHERE id=?').get(id);
 assert.equal((await call({action:'enroll-start',email,password:pw},seeded)).status,403);
 database.prepare('INSERT INTO recovery_emails VALUES (?,?,?)').run(id,email,now);
 await challenge(await begin(id));
}
await challenge(await begin());assert.equal(mail.length,0);
assert.equal((await enroll(email,'bad-password-wrong')).status,403);
const id=await challenge(await enroll());assert.equal(mail.length,1);
assert.deepEqual(await (await call(null,current())).json(),{enabled:true,eligible:true,verified:false});
assert.equal((await verify(id,mail[0].code,database.prepare('SELECT * FROM accounts WHERE id=?').get('demo-other'))).status,400);
assert.equal((await verify(id,mail[0].code)).status,200);
assert.equal((await verify(id,mail[0].code)).status,400);
assert.deepEqual(await (await call(null,current())).json(),{enabled:true,eligible:true,verified:true});
assert.deepEqual(await (await call(null)).json(),{enabled:true,eligible:false,verified:false});
assert.equal(database.prepare('SELECT address FROM recovery_emails WHERE account_id=?').get('demo-demo').address,email);
const wrong=await begin('demo-none'),found=await begin();
assert.equal(wrong.status,found.status);
const unknown=await wrong.json(),match=await found.json();
assert.equal(unknown.message,match.message);assert.equal(mail.length,2);
const stored=database.prepare('SELECT digest,expires FROM recovery_challenges WHERE id=?').get(match.challenge);
assert.equal(stored.digest.length,64);assert(!stored.digest.includes(mail[1].code));
let bad=mail[1].code==='12345678'?'87654321':'12345678';
for(let i=0;i<5;i++)assert.equal((await confirm(match.challenge,bad)).status,400);
assert.equal((await confirm(match.challenge,mail[1].code)).status,400);
const expired=await challenge(await begin());
now+=10*60_000+1;
assert.equal((await confirm(expired,mail.at(-1).code)).status,400);
const good=await challenge(await begin());const valid=mail.at(-1).code;
const both=await Promise.all([confirm(good,valid),confirm(good,valid)]);
assert.deepEqual(both.map(r=>r.status).sort(),[200,400]);
assert.notEqual(current().salt,'old-salt');
assert.equal(current().secret,await hashPassword(next,current().salt));
assert.deepEqual(database.prepare('SELECT token FROM sessions').all().map(r=>r.token),['session-b']);
assert.equal((await confirm(good,valid)).status,400);
now+=16*60_000;
const previous=await challenge(await enroll(other,next));const previousCode=mail.at(-1).code;
const currentEnrollment=await challenge(await enroll(other,next));const newCode=mail.at(-1).code;
assert.equal((await verify(previous,previousCode)).status,400);
assert.equal((await verify(currentEnrollment,newCode)).status,200);
const before=mail.length;
await challenge(await begin());assert.equal(mail.length,before);
await challenge(await begin('demo-demo',other));assert.equal(mail.length,before+1);
fail=true;const failed=await challenge(await begin('demo-demo',other));assert.equal(database.prepare('SELECT id FROM recovery_challenges WHERE id=?').get(failed),undefined);
console.log('Password recovery: gated origin, verified enrollment, anti-enumeration, OTP expiry, limits, one-use atomic reset, and session revocation passed.');
