import {readFile,writeFile,readdir,mkdir,cp,rm} from 'node:fs/promises';
await rm('dist',{recursive:true,force:true});await mkdir('dist/server',{recursive:true});await mkdir('dist/.openai',{recursive:true});
const ext={html:'text/html; charset=utf-8',css:'text/css; charset=utf-8',mjs:'text/javascript; charset=utf-8',jpg:'image/jpeg',png:'image/png',ico:'image/vnd.microsoft.icon',svg:'image/svg+xml'};
const assets={};
for(const f of await readdir('public',{recursive:true})){const type=ext[f.split('.').at(-1)];if(type)assets['/'+f]=[type,(await readFile('public/'+f)).toString('base64')];}
const {providers,plans}=await import('../public/engine.mjs');
const {articles}=await import('../public/blog-seed.mjs');
const {facilityDetails}=await import('../public/facility-seed.mjs');
const {legacy}=await import('./blog-legacy.mjs');
const src=(await readFile('worker/index.mjs','utf8')).split('\n').filter(x=>!x.startsWith('import ')).join('\n');
await writeFile('dist/server/index.js','const ASSETS='+JSON.stringify(assets)+', initialProviders='+JSON.stringify(providers)+', initialPlans='+JSON.stringify(plans)+', articles='+JSON.stringify(articles)+', legacy='+JSON.stringify(legacy)+', facilityDetails='+JSON.stringify(facilityDetails)+';\n'+src);
await cp('.openai/hosting.json','dist/.openai/hosting.json').catch(e=>{if(e.code!=='ENOENT')throw e;});
await cp('drizzle','dist/drizzle',{recursive:true});

await mkdir('dist/vercel-static',{recursive:true});
await writeFile('dist/vercel-static/robots.txt','User-agent: *\nDisallow: /\n');

await cp('media/icu-hero.mp4','dist/vercel-static/icu-hero.mp4');

// Reassemble the versioned 4K source as a single range-capable Vercel static asset.
const parts=(await readdir('media/icu-uhd-parts')).filter(n=>/^part-[0-9]+\.bin$/.test(n)).sort();
if(!parts.length)throw Error('No UHD media parts.');
await writeFile('dist/vercel-static/icu-hero-uhd.mp4',Buffer.concat(await Promise.all(parts.map(n=>readFile('media/icu-uhd-parts/'+n)))));
