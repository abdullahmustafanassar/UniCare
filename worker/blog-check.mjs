import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFile} from 'node:fs/promises';
import {articles} from '../public/blog-seed.mjs';
import {handle} from '../api/unicare.mjs';
import worker, {insertNewEditorial} from '../dist/server/index.js';

assert.ok(articles.length>=50);
assert.equal(new Set(articles.map(a=>a.title)).size,articles.length);
assert.equal(new Set(articles.map(a=>a.image)).size,articles.length);
const sourceBodies=new Set();
for(let i=0;i<articles.length;i++){
 const a=articles[i];
 assert.ok(/^\/blog-(?:images\/A\d+\.svg|photos\/A\d+\.webp)$/.test(a.image)&&a.imageAlt?.length>18&&/^\d{4}-\d{2}-\d{2}$/.test(a.reviewedAt));
 assert.ok(a.body.split(/\n+/).filter(Boolean).length>=3,a.title);
 assert.ok(a.body.trim().split(/\s+/).length>=85,a.title);
 assert.equal(new URL(a.source).protocol,'https:');
 assert.ok(!sourceBodies.has(a.body));sourceBodies.add(a.body);
 const actual=await handle(new Request('https://demo.example'+a.image));
 assert.equal(actual.status,200,a.image);
 if(a.image.endsWith('.svg')){
  assert.match(actual.headers.get('content-type'),/^image\/svg\+xml/);
  const svg=await actual.text();
  assert.match(svg,/<svg/);assert.doesNotMatch(svg,/<script|<foreignObject|\son\w+=/i);
 }else{
  assert.equal(actual.headers.get('content-type'),'image/webp');
  assert.equal(Buffer.from(await actual.arrayBuffer()).subarray(8,12).toString(),'WEBP');
 }
 const id='A'+String(i+1).padStart(2,'0');
 const readOnly=await handle(new Request('https://demo.example/api/article?id='+id));
 assert.equal((await readOnly.json()).image,'/blog-photos/'+id+'.webp');
}
const seed=JSON.parse(await readFile('worker/fixtures/legacy-blog.json','utf8'));
const conn=new DatabaseSync(':memory:');conn.exec(await readFile('drizzle/0000_unicare.sql','utf8'));
const insert=conn.prepare('INSERT INTO records VALUES(?,?,?)');
insert.run('internal','seed-v2',JSON.stringify({finished:true}));
insert.run('article','A01',JSON.stringify({...seed[0],active:false}));
insert.run('article','A02',JSON.stringify({...seed[1],title:'This is a CMS edit',active:true}));
const preserved=JSON.stringify({...articles[50],title:'Do not overwrite an unpublished CMS draft',active:false});
insert.run('article','A51',preserved);
const stmt=(sql,params=[])=>({bind:(...args)=>stmt(sql,args),async all(){return {results:conn.prepare(sql).all(...params)}},async first(){return conn.prepare(sql).get(...params)??null},async run(){return {meta:conn.prepare(sql).run(...params)}}});
const database={DB:{prepare:stmt,async batch(b){return Promise.all(b.map(s=>s.run()))}}};
const result=await worker.fetch(new Request('https://demo.example/api/catalog'),database);
assert.equal(result.status,200);
const current=JSON.parse(conn.prepare("SELECT data FROM records WHERE id='A01'").get().data);
assert.equal(current.title,articles[0].title);
assert.equal(current.active,false);
assert.equal(current.image,articles[0].image);
assert.equal(JSON.parse(conn.prepare("SELECT data FROM records WHERE id='A02'").get().data).title,'This is a CMS edit');
assert.equal(conn.prepare("SELECT data FROM records WHERE kind='article' AND id='A51'").get().data,preserved);
const added=conn.prepare("SELECT data FROM records WHERE kind='article' AND id='A52'").get().data;
assert.deepEqual(JSON.parse(added),{...articles[51],active:true});
await insertNewEditorial(database.DB);
assert.equal(conn.prepare("SELECT data FROM records WHERE kind='article' AND id='A51'").get().data,preserved);
assert.equal(conn.prepare("SELECT data FROM records WHERE kind='article' AND id='A52'").get().data,added);
console.log('Verified unique stock assets and idempotent insert-only publishing, including CMS draft preservation.');
