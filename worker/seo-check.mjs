import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFile} from 'node:fs/promises';
import worker from '../dist/server/index.js';
const origin='https://unicare.local',db=new DatabaseSync(':memory:');
db.exec(await readFile('drizzle/0000_unicare.sql','utf8'));
const stmt=(s,args=[])=>({bind:(...v)=>stmt(s,v),async all(){return {results:db.prepare(s).all(...args)}},async first(){return db.prepare(s).get(...args)??null},async run(){return {meta:db.prepare(s).run(...args)}}});
const testPassword='fixture-twenty-characters';
const env={UNICARE_ADMIN_PASSWORD:testPassword,UNICARE_TEST_PASSWORD:'fixture-other-password-2026',DB:{prepare:stmt,async batch(b){return Promise.all(b.map(x=>x.run()))}}};
const go=(path,options)=>worker.fetch(new Request(origin+path,options),env);
assert.equal((await (await go('/api/catalog')).json()).articles.length,50);
for(const [path,title] of [['/','Find care'],['/hospitals','Hospitals'],['/clinics','Clinics'],['/insurance','Medical Insurance'],['/directory?q=river','Provider Directory'],['/article/A01','UniCare Egypt'],['/doctor/DR1','Dr. Mara Sample'],['/facility/UC01','Riverlight Clinic']]){
 const r=await go(path),h=await r.text();
 assert.equal(r.status,200,path);
 assert.equal(r.headers.get('x-robots-tag'),'noindex, nofollow');
 assert.ok(h.includes(title),path);
 assert.ok(h.includes('rel="canonical" href="'+origin+path.split('?')[0]+'"'),path);
 assert.ok(h.includes('rel="icon"'));
 assert.ok(h.includes('href="/bookings"')&&h.includes('About UniCare')&&h.includes('UniCare. All rights reserved.'));
 assert.ok(!h.includes('%%TITLE%%'));
 assert.ok(!h.includes('href="#"'));
}
assert.equal((await go('/article/does-not-exist')).status,404);
for(const f of ['/favicon.ico','/favicon.png','/apple-touch-icon.png','/logo-on-navy.png'])assert.equal((await go(f)).status,200);
assert.match(await (await go('/robots.txt')).text(),/Disallow: \//);
const login=await go('/api/login',{method:'POST',headers:{origin,'content-type':'application/json'},body:JSON.stringify({username:'demo-admin',password:testPassword})});
assert.equal(login.status,200);
const credentials=login.headers.get('set-cookie').split(';')[0];
const change=(network,url)=>go('/api/cms',{method:'POST',headers:{origin,cookie:credentials,'content-type':'application/json'},body:JSON.stringify({kind:'social',id:'qa-only',active:true,fields:{network,url}})});
assert.equal((await change('Facebook','https://unverified.example/brand')).status,400);
assert.equal((await change('LinkedIn','https://www.linkedin.com/company/test-fixture-only')).status,200);
const home=await (await go('/')).text();
assert.match(home,/linkedin\.com\/company\/test-fixture-only/);
assert.match(home,/rel="noopener noreferrer"/);
assert.equal((await (await go('/api/catalog')).json()).articles.length,50);
console.log('SEO/footer checks passed: clean direct routes, canonical metadata, icons, privacy, footer links, and CMS social controls.');
const liveOrigin='https://unicare-seven.vercel.app';
const rendered=(path,production=true,host=liveOrigin)=>worker.fetch(new Request(host+path),{...env,PRODUCTION:production});
const map=await rendered('/sitemap.xml');
assert.match(map.headers.get('content-type'),/^application\/xml/);
assert.deepEqual([...((await map.text()).matchAll(/<loc>([^<]+)<\/loc>/g))].map(m=>m[1]),[liveOrigin+'/',liveOrigin+'/about']);
assert.match(await (await rendered('/robots.txt')).text(),/Sitemap: https:\/\/unicare-seven.vercel.app\/sitemap.xml/);
for(const path of ['/','/about','/cms','/profile','/?q=demo','/article/A01']){
 const response=await rendered(path),indexable=['/','/about'].includes(path);
 assert.equal(response.headers.get('x-robots-tag'),indexable?'index, follow':'noindex, nofollow');
 assert.ok((await response.text()).includes('name="robots" content="'+(indexable?'index,follow':'noindex,nofollow')+'"'));
}
assert.equal((await rendered('/sitemap.xml',false)).status,404);
assert.equal((await rendered('/sitemap.xml',true,origin)).status,404);
