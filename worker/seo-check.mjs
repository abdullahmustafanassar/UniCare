import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFile} from 'node:fs/promises';
import worker from '../dist/server/index.js';
import {articles as reviewedArticles} from '../public/blog-seed.mjs';
const origin='https://unicare.local',db=new DatabaseSync(':memory:');
db.exec(await readFile('drizzle/0000_unicare.sql','utf8'));
const stmt=(s,args=[])=>({bind:(...v)=>stmt(s,v),async all(){return {results:db.prepare(s).all(...args)}},async first(){return db.prepare(s).get(...args)??null},async run(){return {meta:db.prepare(s).run(...args)}}});
const testPassword='fixture-twenty-characters';
const env={UNICARE_ADMIN_PASSWORD:testPassword,UNICARE_TEST_PASSWORD:'fixture-other-password-2026',DB:{prepare:stmt,async batch(b){return Promise.all(b.map(x=>x.run()))}}};
const go=(path,options)=>worker.fetch(new Request(origin+path,options),env);
assert.equal((await (await go('/api/catalog')).json()).articles.length,reviewedArticles.length);
for(const [path,title] of [['/','<title>UniCare</title>'],['/hospitals','Hospitals'],['/clinics','Clinics'],['/insurance','Medical Insurance'],['/directory?q=river','Provider Directory'],['/article/A01','UniCare Egypt'],['/doctor/DR1','Dr. Mara Sample'],['/facility/UC01','Riverlight Clinic']]){
 const r=await go(path),h=await r.text();
 assert.equal(r.status,200,path);
 assert.equal(r.headers.get('x-robots-tag'),'noindex, nofollow');
 assert.ok(h.includes(title),path);
 if(path==='/')assert.match(h,/<h1>UniCare<\/h1>/);
 assert.ok(h.includes('rel="canonical" href="'+origin+path.split('?')[0]+'"'),path);
 assert.ok(h.includes('rel="icon"'));
 assert.ok(h.includes('href="/bookings"')&&h.includes('href="/directory">Book appointment')&&h.includes('UniCare. All rights reserved.'));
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
const footer=home.match(/<footer\b[\s\S]+?<\/footer>/)?.[0];
assert.ok(footer);
assert.match(footer,/ class="footer-brand"/);
assert.match(footer,/ aria-label="Find care shortcuts"/);
assert.match(footer,/ aria-label="Patient shortcuts"/);
assert.match(footer,/ class="footer-contact"/);
assert.doesNotMatch(footer,/footer-description|footer-column-body/);
assert.match(footer,/<img src="\/logo-on-navy\.png" width="216" height="47" alt="UniCare"/);
assert.doesNotMatch(footer,/<h2>About UniCare<\/h2>/);
assert.match(footer,/<h2>Find care<\/h2><a href="\/directory">Book appointment<\/a>/);
assert.equal((await go('/directory')).status,200);
assert.match(footer,/id="footer-social"/);
assert.equal((await (await go('/api/catalog')).json()).articles.length,reviewedArticles.length);
console.log('SEO/footer checks passed: clean direct routes, canonical metadata, icons, privacy, footer links, and CMS social controls.');
const liveOrigin='https://www.unicareegy.com';
const rendered=(path,production=true,host=liveOrigin)=>worker.fetch(new Request(host+path),{...env,PRODUCTION:production});
const articlePaths=reviewedArticles.map((_,i)=>'/article/A'+String(i+1).padStart(2,'0'));
const sitemapPaths=async (response)=>([...(await response.text()).matchAll(/<loc>([^<]+)<\/loc>/g)]).map(m=>m[1]);
const expectedPaths=['/','/about','/blog','/ar/','/ar/about',...articlePaths];
const map=await rendered('/sitemap.xml');
assert.match(map.headers.get('content-type'),/^application\/xml/);
assert.deepEqual(await sitemapPaths(map),expectedPaths.map(path=>liveOrigin+path));
const publicRobots=await (await rendered('/robots.txt')).text();
assert.ok(publicRobots.includes('Sitemap: '+liveOrigin+'/sitemap.xml'));
assert.match(publicRobots,/Disallow: \/api\//);
for(const [path,copy] of [['/','Everything in one place'],['/about','How UniCare helps'],['/blog','server-links'],['/article/A01','article-reading']]){
 const page=await (await rendered(path)).text();
 assert.match(page,/<main id="content" tabindex="-1" data-public-fallback>/);
 assert.ok(page.includes(copy),path);
}
for(const path of ['/login','/cms','/profile','/health','/bookings']){
 const page=await (await rendered(path)).text();
 assert.ok(!page.includes('data-public-fallback'),path);
}
for(const path of [...expectedPaths,'/cms','/profile','/health','/login','/register','/bookings','/contact','/insurance','/insurance?id=synthetic','/hospitals','/clinics','/directory','/directory?q=river','/facility/UC01','/doctor/DR1','/?q=demo','/article/A01/','/article/A01?x=1','/index.html']){
 const response=await rendered(path),indexable=expectedPaths.includes(path);
 assert.equal(response.status,200,path);
 assert.equal(response.headers.get('x-robots-tag'),indexable?'index, follow':'noindex, nofollow',path);
 const html=await response.text();
 assert.ok(html.includes('name="robots" content="'+(indexable?'index,follow':'noindex,nofollow')+'"'),path);
 if(indexable)assert.ok(html.includes('rel="canonical" href="'+liveOrigin+path+'"'),path);
}
for(const path of ['/login','/register','/reset-password','/profile','/health','/bookings','/cms','/ar/login','/ar/profile','/ar/health','/ar/bookings','/ar/reset-password']){
 const privatePage=await rendered(path);
 assert.equal(privatePage.status,200,path);
 assert.equal(privatePage.headers.get('cache-control'),'private, no-store',path);
 assert.equal(privatePage.headers.get('x-frame-options'),'DENY',path);
 assert.match(privatePage.headers.get('content-security-policy'),/frame-ancestors 'none'/,path);
}
for(const path of ['/ar/cms','/ar/profile/']){
 const redirect=await rendered(path);
 assert.equal(redirect.status,308,path);
 assert.equal(redirect.headers.get('cache-control'),'private, no-store',path);
}
assert.equal((await rendered('/')).headers.get('cache-control'),'no-cache');
const arHome=await rendered('/ar/');
assert.equal(arHome.headers.get('content-language'),'ar');
const arHtml=await arHome.text();
assert.match(arHtml,/<html lang="ar" dir="rtl"/);
assert.match(arHtml,/<h1>الرعاية الصحية في مكان واحد<\/h1>/);
assert.match(arHtml,/href="\/" hreflang="en"/);
assert.match(arHtml,/\/flags\/us\.svg/);
assert.match(arHtml,/href="\/ar\/directory">احجز موعدًا<\/a>/);
const enHtml=await (await rendered('/')).text();
assert.match(enHtml,/<html lang="en"/);
assert.match(enHtml,/href="\/ar\/" hreflang="ar"/);
assert.match(enHtml,/\/flags\/eg\.svg/);
for(const [path,location] of [['/ar','/ar/'],['/ar/about/','/ar/about'],['/ar/article/A01','/article/A01'],['/ar/cms','/cms']]){
 const redirect=await rendered(path);
 assert.equal(redirect.status,308);
 assert.equal(redirect.headers.get('location'),location);
}
for(const path of ['/ar/blog','/ar/directory?q=river','/ar/hospitals','/ar/clinics','/ar/insurance','/ar/contact','/ar/login','/ar/register','/ar/profile','/ar/bookings','/ar/health','/ar/reset-password','/ar/facility/UC01','/ar/doctor/DR1']){
 const response=await rendered(path);
 assert.equal(response.status,200,path);
 assert.equal(response.headers.get('x-robots-tag'),'noindex, nofollow',path);
 assert.equal(response.headers.get('content-language'),'ar',path);
}
const arBlog=await (await rendered('/ar/blog')).text();
assert.match(arBlog,/المقالات المنشورة متاحة حاليًا باللغة الإنجليزية/);
assert.match(arBlog,/href="\/article\/A01"/);
assert.match(await (await rendered('/article/A01')).text(),/href="\/ar\/blog" hreflang="ar"/);
assert.equal((await rendered('/ar/api/cms')).status,404);
assert.equal((await rendered('/ar/facility/qa-live-hospital-001')).status,404);
const blogHtml=await (await rendered('/blog')).text();
for(const path of articlePaths)assert.ok(blogHtml.includes('href="'+path+'"'));
assert.equal((await rendered('/article/does-not-exist')).status,404);
assert.equal((await rendered('/api/template?kind=report')).headers.get('x-robots-tag'),'noindex, nofollow');
assert.equal((await rendered('/sitemap.xml',false)).status,404);
assert.equal((await rendered('/sitemap.xml',true,origin)).status,404);
const alternate='https://unicare-seven.vercel.app';
assert.equal((await rendered('/sitemap.xml',true,alternate)).status,404);
const alternatePage=await rendered('/article/A01',true,alternate);
assert.equal(alternatePage.headers.get('x-robots-tag'),'noindex, nofollow');
assert.ok((await alternatePage.text()).includes('rel="canonical" href="'+liveOrigin+'/article/A01"'));
assert.equal((await rendered('/article/A01',false)).headers.get('x-robots-tag'),'noindex, nofollow');
assert.equal((await rendered('/article/A01',true,origin)).headers.get('x-robots-tag'),'noindex, nofollow');
const stock=JSON.parse(db.prepare("SELECT data FROM records WHERE kind='article' AND id='A01'").get().data);
db.prepare("UPDATE records SET data=json_set(data,'$.active',json('false')) WHERE kind='article' AND id='A01'").run();
db.prepare("UPDATE records SET data=json_set(data,'$.body','Editorial changes awaiting review') WHERE kind='article' AND id='A02'").run();
db.prepare("INSERT INTO records VALUES ('article',?,?)").run('CMS_ONLY',JSON.stringify({...stock,active:true,title:'CMS-only education draft'}));
const unlisted=['/article/A01','/article/A02','/article/CMS_ONLY'];
const curated=await sitemapPaths(await rendered('/sitemap.xml'));
for(const path of unlisted){
 assert.ok(!curated.includes(liveOrigin+path),path);
 assert.equal((await rendered(path)).headers.get('x-robots-tag'),'noindex, nofollow',path);
}
assert.deepEqual(curated,expectedPaths.filter(path=>!unlisted.includes(path)).map(path=>liveOrigin+path));
const inaccessible={prepare(){throw Error('DB unavailable')}};
assert.equal((await worker.fetch(new Request(liveOrigin+'/sitemap.xml'),{...env,PRODUCTION:true,DB:inaccessible})).status,503);
console.log('Canonical-domain sitemap, dynamically reviewed articles, full blog crawl links, and demo/private noindex checks passed.');

const iconsPage=await worker.fetch(new Request('https://www.unicareegy.com/'),{PRODUCTION:true});
const iconsHtml=await iconsPage.text();
const shareURL=liveOrigin+'/unicare-logo-share.png';
assert.ok(iconsHtml.includes('<meta property="og:image" content="'+shareURL+'">'));
assert.ok(iconsHtml.includes('<meta name="twitter:image" content="'+shareURL+'">'));
assert.match(iconsHtml,/<meta property="og:image:alt" content="UniCare logo">/);
const share=await rendered('/unicare-logo-share.png');
assert.equal(share.status,200);
assert.equal(share.headers.get('content-type'),'image/png');
const sharePng=Buffer.from(await share.arrayBuffer());
assert.deepEqual([sharePng.readUInt32BE(16),sharePng.readUInt32BE(20)],[1200,630]);

const arrowProfiles={"Facebook":"https://www.facebook.com/arrowbsolutions/","Instagram":"https://www.instagram.com/arrowbsolutions/","LinkedIn":"https://www.linkedin.com/company/arrowbsolutions/","TikTok":"https://www.tiktok.com/@arrowbsolutions","X":"https://x.com/arrowbsolutions"};
for(const [page,label] of [[iconsHtml,'Follow Arrow Solutions'],[await (await rendered('/ar/')).text(),'تابع آرو سوليوشنز']]){
 const footer=page.split('<ul class="uc-social-icons" aria-label="'+label+'">')[1]?.split('</ul>')[0];
 assert.ok(footer);
 assert.ok(page.includes('<h3>'+label+'</h3>'));
 assert.equal([...footer.matchAll(/<a class="uc-social-icon"/g)].length,5);
 assert.equal([...footer.matchAll(/<svg /g)].length,5);
 for(const [platform,href] of Object.entries(arrowProfiles)){
  assert.ok(footer.includes('href="'+href+'" aria-label="'+platform+'"'));
 }
 assert.equal([...footer.matchAll(/rel="noopener noreferrer"/g)].length,5);
}
console.log('All five Arrow Solutions footer icons and profile links passed in English and Arabic.');
