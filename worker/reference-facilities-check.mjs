import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFile} from 'node:fs/promises';
import worker from './index.mjs';

const db=new DatabaseSync(':memory:');
db.exec(await readFile(new URL('../drizzle/0000_unicare.sql',import.meta.url),'utf8'));
const q=(sql,args=[])=>({bind:(...v)=>q(sql,v),all:async()=>({results:db.prepare(sql).all(...args)}),first:async()=>db.prepare(sql).get(...args),run:async()=>({meta:db.prepare(sql).run(...args)})});
const env={DB:{prepare:q,batch:async stmts=>Promise.all(stmts.map(x=>x.run()))},UNICARE_ADMIN_PASSWORD:'reference-test-admin-password',UNICARE_TEST_PASSWORD:'reference-test-user-password'};
const origin='https://unicare.test';
const request=(path,cookie,body)=>worker.fetch(new Request(origin+path,{method:body?'POST':'GET',headers:{origin,...(cookie?{cookie}:{}),'content-type':'application/json'},body:JSON.stringify(body)}),env);
async function login(username,password){
 const r=await request('/api/login',null,{username,password});assert.equal(r.status,200);return r.headers.get('set-cookie').split(';')[0];
}
const route='/api/cms?kind=reference-facility';
const count=()=>db.prepare("SELECT count(*) AS n FROM records WHERE kind='reference-facility'").get().n;
assert.equal((await request(route)).status,401);
assert.equal((await request(route,await login('demo-patient',env.UNICARE_TEST_PASSWORD))).status,403);
assert.equal(count(),0);
const catalogBefore=await (await request('/api/catalog')).json();
assert.equal(count(),0);
const admin=await login('demo-admin',env.UNICARE_ADMIN_PASSWORD);
const results=await Promise.all([request(route,admin),request(route,admin)]);
for(const r of results){
 assert.equal(r.status,200);
 assert.equal(r.headers.get('cache-control'),'no-store');
 assert.equal(r.headers.get('x-robots-tag'),'noindex, nofollow');
 const {rows}=await r.json();
 assert.equal(rows.filter(x=>x.type==='hospital').length,20);
 assert.equal(rows.filter(x=>x.type==='clinic').length,50);
 assert.equal(new Set(rows.map(x=>x.id)).size,70);
 assert.equal(new Set(rows.map(x=>x.address)).size,70);
 assert(rows.every(x=>x.reference_only===true&&x.bookable===false&&x.governorate==='Cairo'&&x.country==='EG'&&x.source_checked_at==='2026-12-13'&&new URL(x.source_url).protocol==='https:'));
 assert(rows.every(x=>!Object.hasOwn(x,'active')&&!Object.hasOwn(x,'provider')&&!Object.hasOwn(x,'account')&&!Object.hasOwn(x,'net')&&!Object.hasOwn(x,'fee')));
}
assert.equal(count(),70);
const id='cairo-hospital-01';
assert.equal((await request('/api/cms',admin,{kind:'reference-facility',id,active:true,fields:{name:'Must not change'}})).status,400);
assert.equal((await request('/api/cms/bulk',admin,{kind:'reference-facility',ids:[id],action:'archive'})).status,400);
assert.deepEqual((await (await request('/api/catalog')).json()),catalogBefore);
assert.equal(db.prepare("SELECT count(*) AS n FROM records WHERE kind='facility' AND id=?").get(id).n,0);
assert.equal(db.prepare("SELECT count(*) AS n FROM bookings").get().n,0);
db.prepare("DELETE FROM records WHERE kind='reference-facility' AND id=?").run(id);
assert.equal(count(),69);
assert.equal((await (await request(route,admin)).json()).rows.length,70);
assert.equal(count(),70);
console.log('Cairo reference directory: admin-only, 20 hospitals/50 clinics, concurrent idempotent seed, missing-row repair, immutable API, unchanged bookings and public catalog.');
