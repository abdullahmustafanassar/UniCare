import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFile} from 'node:fs/promises';
import worker from '../dist/server/index.js';

const d=new DatabaseSync(':memory:');
d.exec(await readFile('drizzle/0000_unicare.sql','utf8'));
let beforeImageWrite;
const statements=(sql,params=[])=>({bind:(...a)=>statements(sql,a),async first(){return d.prepare(sql).get(...params)},async all(){return {results:d.prepare(sql).all(...params)}},execute(){if(params[0]==='cms-public-cover'&&sql.startsWith('INSERT INTO records')&&beforeImageWrite){const hook=beforeImageWrite;beforeImageWrite=undefined;hook();}return {meta:d.prepare(sql).run(...params)}},async run(){return this.execute();}});
const DB={prepare:statements,async batch(batch){
 d.exec('BEGIN');try{const result=batch.map(s=>s.execute());d.exec('COMMIT');return result;}catch(e){d.exec('ROLLBACK');throw e;}
}};
const base='http://127.0.0.1:8100';
const actor=(id,role)=>{
 d.prepare('INSERT INTO accounts(id,username,role,display,salt,secret) VALUES (?,?,?,?,?,?)').run(id,id,role,'Synthetic '+id,'-', '-');
 const token=crypto.randomUUID();
 return crypto.subtle.digest('SHA-256',new TextEncoder().encode(token)).then(bytes=>{
  d.prepare('INSERT INTO sessions VALUES (?,?,?)').run(Buffer.from(bytes).toString('hex'),id,Date.now()+60000);
  return 'uc_session='+token;
 });
};


const env={DB,CMS_COVER_FIXTURE:'1'};
const file=Uint8Array.from(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAAAAAA6fptVAAAACklEQVR4nGNgAAAAAgABSK+kcQAAAABJRU5ErkJggg==','base64'));
const [admin,patient]=await Promise.all([['coveradmin','admin'],['coverpatient','patient']].map(x=>actor(...x)));
const api=(path,method='GET',cookie,body,extra={},cfg=env,host=base)=>worker.fetch(new Request(host+path,{method,body,headers:{...(cookie?{cookie}:{}),origin:base,'x-uc-cover-action':'publish','x-uc-cover-name':'sample.png',...extra}}),cfg);
const put=(kind,id,record)=>d.prepare('INSERT OR REPLACE INTO records VALUES (?,?,?)').run(kind,id,JSON.stringify(record));
await api('/api/catalog');
const fixtures=[
 ['facility','CMS-H', {active:true,type:'Hospital',name:'Fictional hospital',gallery:[]}],
 ['facility','CMS-C', {active:true,type:'Clinic',name:'Fictional clinic',gallery:[]}],
 ['article','CMS-B', {active:true,title:'Fictional article',body:'Sample article',summary:'Sample introduction'}]
];
for(const [kind,id,record] of fixtures){
 const path='/api/cms-cover?kind='+kind+'&id='+id;
 put(kind,id,record);
 assert.equal((await api(path,'GET')).status,404);
 assert.equal((await api(path,'POST',undefined,file)).status,401);
 assert.equal((await api(path,'POST',patient,file)).status,403);
 assert.equal((await api(path,'POST',admin,file,{origin:'https://outside.example'})).status,403);
 assert.equal((await api(path,'POST',admin,file,{'x-uc-cover-name':'sample.jpg'})).status,415);
 assert.equal((await api(path,'POST',admin,file,{'x-uc-cover-action':'upload'})).status,409);
 assert.equal((await api(path,'POST',admin,file)).status,201);
 const get=await api(path);
 assert.equal(get.status,200);
 assert.equal(get.headers.get('content-type'),'image/png');
 assert.deepEqual(new Uint8Array(await get.arrayBuffer()),file);
 const cms=(await (await api('/api/cms?kind='+kind,'GET',admin)).json()).rows.find(x=>x.id===id);
 assert.equal(cms.hasCover,true);
 const catalog=await (await api('/api/catalog')).json();
 if(kind==='article'){
  assert.equal(catalog.articles.find(x=>x.id===id).image,path);
  assert.equal((await (await api('/api/article?id='+id)).json()).image,path);
 }else assert.equal(catalog.facilities.find(x=>x.id===id).gallery[0].src,path);
 put(kind,id,{...record,active:false});
 assert.equal((await api(path,'GET')).status,404);
 assert.equal((await api(path,'POST',admin,file)).status,409);
 assert.equal((await api(path,'POST',admin,undefined,{'x-uc-cover-action':'remove'})).status,200);
 put(kind,id,record);
 assert.equal((await api(path,'GET')).status,404);
 assert.equal((await api(path,'GET',undefined,undefined,{},env,'https://www.unicareegy.com')).status,404);
 assert.equal((await api(path,'GET',undefined,undefined,{}, {...env,PRODUCTION:true})).status,404);
}
assert.equal(d.prepare("SELECT COUNT(*) AS n FROM records WHERE kind='cms-public-cover'").get().n,0);
console.log('CMS covers: admin only, explicit publish, approved formats, public listing, archive, removal and live disable passed.');
const live='https://www.unicareegy.com',production={DB,PRODUCTION:true,CMS_COVER_LIVE:'1'},path='/api/cms-cover?kind=facility&id=CMS-H';
const liveCall=(method='GET',cookie,body,extra={})=>api(path,method,cookie,body,{origin:live,...extra},production,live);
assert.equal((await liveCall('POST',admin,file)).status,201);
assert.equal((await liveCall()).status,200);
assert.equal((await api(path,'GET',undefined,undefined,{},production,'https://preview.example')).status,404);
const add=d.prepare("INSERT INTO records VALUES (?,?,?)");
for(let i=0;i<63;i++)add.run('cms-public-cover','quota-fixture-'+i,'{}');
assert.equal((await liveCall('POST',admin,file)).status,201);
assert.equal((await api('/api/cms-cover?kind=article&id=CMS-B','POST',admin,file,{origin:live},production,live)).status,409);
d.prepare("DELETE FROM records WHERE kind='cms-public-cover' AND id LIKE 'quota-fixture-%'").run();
add.run('cms-public-cover','quota-bytes',JSON.stringify({data:'x'.repeat(6*1024*1024-80)}));
assert.equal((await liveCall('POST',admin,file)).status,409);
assert.deepEqual(new Uint8Array(await (await liveCall()).arrayBuffer()),file);
d.prepare("DELETE FROM records WHERE kind='cms-public-cover' AND id='quota-bytes'").run();
assert.equal((await liveCall('POST',admin,undefined,{'x-uc-cover-action':'remove'})).status,200);
assert.equal(d.prepare("SELECT COUNT(*) AS n FROM records WHERE kind='cms-public-cover'").get().n,0);
console.log('Canonical production cover: activation and independent storage quota passed.');

const racing='CMS-RACE', racePath='/api/cms-cover?kind=facility&id='+racing;
const raceRecord={active:true,type:'Hospital',name:'Fictional race fixture',gallery:[]};
const raceRequest=(method='GET',cookie,body)=>api(racePath,method,cookie,body,{origin:live},production,live);

// Change the synthetic record as the cover statement begins, after all reads.
put('facility',racing,raceRecord);
beforeImageWrite=()=>put('facility',racing,{...raceRecord,active:false});
assert.equal((await raceRequest('POST',admin,file)).status,409);
assert.equal(beforeImageWrite,undefined);
put('facility',racing,raceRecord);
assert.equal((await raceRequest()).status,404); // No pending image resurfaces.
assert.equal((await raceRequest('POST',admin,file)).status,201);

const current=Uint8Array.from(file);
const updated=Uint8Array.from(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAAAAAA6fptVAAAACklEQVR4nGNIAQAAZgBleqDGkgAAAABJRU5ErkJggg==','base64'));
beforeImageWrite=()=>put('facility',racing,{...raceRecord,type:'Clinic'});
assert.equal((await raceRequest('POST',admin,updated)).status,409);
assert.equal(beforeImageWrite,undefined);
assert.deepEqual(new Uint8Array(await (await raceRequest()).arrayBuffer()),current);
assert.equal((await api(racePath,'POST',admin,undefined,{origin:live,'x-uc-cover-action':'remove'},production,live)).status,200);
assert.equal(d.prepare("SELECT COUNT(*) AS n FROM records WHERE kind='cms-public-cover'").get().n,0);
console.log('Concurrent archive and reclassification prevent stale cover writes; old bytes survive rejected replacement.');
