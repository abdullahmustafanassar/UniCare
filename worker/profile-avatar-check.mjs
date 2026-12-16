import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFile} from 'node:fs/promises';
import worker from '../dist/server/index.js';
import {handle} from '../api/unicare.mjs';

const d=new DatabaseSync(':memory:');
d.exec(await readFile('drizzle/0000_unicare.sql','utf8'));
const statements=(sql,params=[])=>({bind:(...a)=>statements(sql,a),async first(){return d.prepare(sql).get(...params)},async all(){return {results:d.prepare(sql).all(...params)}},execute(){return {meta:d.prepare(sql).run(...params)}},async run(){return this.execute();}});
const DB={prepare:statements,async batch(batch){
 d.exec('BEGIN');try{const result=batch.map(s=>s.execute());d.exec('COMMIT');return result;}catch(e){d.exec('ROLLBACK');throw e;}
}};
const base='http://127.0.0.1:8100',prefix='/api/profile-avatar';
const actor=(id,role)=>{
 d.prepare('INSERT INTO accounts(id,username,role,display,salt,secret) VALUES (?,?,?,?,?,?)').run(id,id,role,'Synthetic '+id,'-', '-');
 const token=crypto.randomUUID();
 return crypto.subtle.digest('SHA-256',new TextEncoder().encode(token)).then(bytes=>{
  d.prepare('INSERT INTO sessions VALUES (?,?,?)').run(Buffer.from(bytes).toString('hex'),id,Date.now()+60000);
  return 'uc_session='+token;
 });
};

const env={DB,PROFILE_AVATAR_FIXTURE:'1'};
const file=Uint8Array.from(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl64XUAAAAASUVORK5CYII=','base64'));
const call=(cookie='',method='GET',body,extra={},config=env,url=base+prefix)=>worker.fetch(new Request(url,{method,body,headers:{...(cookie?{cookie}:{}),'x-uc-avatar-name':'sample.png',origin:base,...extra}}),config);
assert.equal((await call()).status,401);
assert.equal((await call('','GET',undefined,{},env,'https://www.unicareegy.com'+prefix)).status,404);
assert.equal((await call('','GET',undefined,{}, {...env,PRODUCTION:true})).status,404);
const [patient,doctor,admin,employee]=await Promise.all([['testpatient','patient'],['testdoctor','doctor'],['testadmin','admin'],['testemployee','employee']].map(x=>actor(...x)));
for(const account of [patient,doctor,admin,employee]){
 assert.equal((await call(account)).status,404);
 assert.equal((await call(account,'POST',file,{origin:'https://outside.example'})).status,403);
 assert.equal((await call(account,'POST',file,{'x-uc-avatar-name':'image.jpg'})).status,415);
 assert.equal((await call(account,'POST',new TextEncoder().encode('not an image'))).status,415);
 assert.equal((await call(account,'POST',new Uint8Array(131073))).status,413);
 assert.equal((await call(account,'POST',file)).status,201);
 const got=await call(account);
 assert.equal(got.headers.get('cache-control'),'private, no-store');
 assert.equal(got.headers.get('content-type'),'image/png');
 assert.equal(got.headers.get('cross-origin-resource-policy'),'same-origin');
 assert.deepEqual(new Uint8Array(await got.arrayBuffer()),file);
 assert.equal((await call(account,'GET',undefined,{},env,base+prefix+'?account=testpatient')).status,400);
 assert.equal((await call(account,'POST',undefined,{'x-uc-avatar-action':'remove'})).status,200);
 assert.equal((await call(account)).status,404);
}
assert.equal(d.prepare("SELECT COUNT(*) AS n FROM records WHERE kind='private-avatar'").get().n,0);
console.log('Private avatars: four roles, origin, byte type, size, read privacy and cleanup passed.');
const live='https://www.unicareegy.com';
const production={DB,PRODUCTION:true,PROFILE_AVATAR_LIVE:'1'};
const liveCall=(account,method='GET',body,extra={})=>call(account,method,body,{origin:live,...extra},production,live+prefix);
assert.equal((await liveCall(patient,'POST',file)).status,201);
assert.deepEqual(new Uint8Array(await (await liveCall(patient)).arrayBuffer()),file);
assert.equal((await liveCall(doctor)).status,404);
assert.equal((await liveCall(undefined)).status,401);
assert.equal((await call(patient,'GET',undefined,{},production,'https://app-preview.example'+prefix)).status,404);
assert.equal((await call(patient,'GET',undefined,{}, {...production,PROFILE_AVATAR_LIVE:'0'},live+prefix)).status,404);
const add=d.prepare("INSERT INTO records VALUES (?,?,?)");
for(let i=0;i<127;i++)add.run('private-avatar','quota-fixture-'+i,'{}');
const denied=await liveCall(doctor,'POST',file);
assert.equal(denied.status,409);
assert.equal((await liveCall(patient,'POST',file)).status,201);
d.prepare("DELETE FROM records WHERE kind='private-avatar' AND id LIKE 'quota-fixture-%'").run();
add.run('private-avatar','quota-bytes',JSON.stringify({data:'x'.repeat(8*1024*1024-80)}));
assert.equal((await liveCall(patient,'POST',file)).status,409);
assert.deepEqual(new Uint8Array(await (await liveCall(patient)).arrayBuffer()),file);
d.prepare("DELETE FROM records WHERE kind='private-avatar' AND id='quota-bytes'").run();
assert.equal((await liveCall(patient,'POST',undefined,{'x-uc-avatar-action':'remove'})).status,200);
assert.equal(d.prepare("SELECT COUNT(*) AS n FROM records WHERE kind='private-avatar'").get().n,0);
console.log('Canonical production avatar: activation, isolation, quota, replace and cleanup passed.');
