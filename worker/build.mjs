import {readFile,writeFile,readdir,mkdir,cp,rm} from 'node:fs/promises';
await rm('dist',{recursive:true,force:true});await mkdir('dist/server',{recursive:true});await mkdir('dist/.openai',{recursive:true});
const ext={html:'text/html; charset=utf-8',css:'text/css; charset=utf-8',mjs:'text/javascript; charset=utf-8',jpg:'image/jpeg',webp:'image/webp',png:'image/png',ico:'image/vnd.microsoft.icon',svg:'image/svg+xml',woff:'font/woff',woff2:'font/woff2',txt:'text/plain; charset=utf-8'};
const assets={};
for(const f of await readdir('public',{recursive:true})){const type=ext[f.split('.').at(-1)];if(type)assets['/'+f]=[type,(await readFile('public/'+f)).toString('base64')];}
const {providers,plans}=await import('../public/engine.mjs');
const {articles}=await import('../public/blog-seed.mjs');
const {facilityDetails}=await import('../public/facility-seed.mjs');
const {legacy}=await import('./blog-legacy.mjs');
const {blogPhotos}=await import('./blog-photos.mjs');
const {referenceFacilities}=await import('./reference-facilities.mjs');
const locale=await readFile('public/locale.mjs','utf8');
const brand=await readFile('worker/email-brand.mjs','utf8');
const recovery=(await readFile('worker/account-recovery.mjs','utf8')).split('\n').filter(x=>!x.startsWith('import ')).join('\n');
const profileUploadType=(await readFile('worker/profile-upload-type.mjs','utf8')).replace(/^export /gm,'');
const profileFiles=await readFile('worker/profile-files.mjs','utf8');
const src=(await readFile('worker/index.mjs','utf8')).split('\n').filter(x=>!x.startsWith('import ')).join('\n');
await writeFile('dist/server/index.js','const ASSETS='+JSON.stringify(assets)+', initialProviders='+JSON.stringify(providers)+', initialPlans='+JSON.stringify(plans)+', articles='+JSON.stringify(articles)+', legacy='+JSON.stringify(legacy)+', blogPhotos='+JSON.stringify(blogPhotos)+', facilityDetails='+JSON.stringify(facilityDetails)+', referenceFacilities='+JSON.stringify(referenceFacilities)+';\n'+locale+'\n'+brand+'\n'+recovery+'\n'+profileUploadType+'\n'+profileFiles+'\n'+src);
await cp('.openai/hosting.json','dist/.openai/hosting.json').catch(e=>{if(e.code!=='ENOENT')throw e;});
await cp('drizzle','dist/drizzle',{recursive:true});

await mkdir('dist/vercel-static',{recursive:true});

await cp('public/favicon.ico','dist/vercel-static/favicon.ico');
