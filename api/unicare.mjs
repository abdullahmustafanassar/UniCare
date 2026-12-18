import {pbkdf2, randomUUID} from 'node:crypto';
import {promisify} from 'node:util';
import {readFileSync, readdirSync} from 'node:fs';
import {join} from 'node:path';
import worker, {previewCatalog, canonicalOrigin, referenceDirectory,IMAGE_FILE_LIMIT,liveImageUploadEnabled} from '../worker/index.mjs';
import {liveProfileHost,liveProfileRequest,meteredProfileBucket,privateProfileBucket,reconcilePrivateProfileDocuments} from '../worker/profile-private-r2.mjs';
import {hostedDatabase} from '../worker/turso.mjs';
import {contactHandler, contactReady} from '../worker/contact-email.mjs';
import {installVolumeOnAdminRead,qualifiesVolumeAdminRead,volumeRelease} from '../worker/crm-volume-live.mjs';

const types = {html:'text/html; charset=utf-8',css:'text/css; charset=utf-8',mjs:'text/javascript; charset=utf-8',jpg:'image/jpeg',webp:'image/webp',png:'image/png',ico:'image/vnd.microsoft.icon',svg:'image/svg+xml',woff:'font/woff',woff2:'font/woff2',txt:'text/plain; charset=utf-8'};
const root = process.cwd();
const ASSETS = {};
for (const f of readdirSync(join(root, 'public'), {recursive:true})) {
  const type = types[f.split('.').at(-1)];
  if (type) ASSETS['/' + f] = [type,readFileSync(join(root, 'public', f)).toString('base64')];
}
let db, init;
export function normalizeVercelURL(input) {
  const u = new URL(input);
  if (u.pathname === '/api/unicare') {
    const path = u.searchParams.get('__uc_path') ?? '/';
    if (!/^\/(?!\/)[a-zA-Z0-9_/.-]*$/.test(path) || path.split('/').some(x=>x==='..'||x==='.')) return null;
    u.pathname = path;
  }
  u.searchParams.delete('__uc_path');
  return u;
}
export async function migrate(DB, path = join(root, 'drizzle', '0000_unicare.sql')) {
  const sql = readFileSync(path, 'utf8').split('--> statement-breakpoint').map(s=>s.trim()).filter(Boolean);
  if (sql.length) await DB.batch(sql.map(s=>DB.prepare(s)));
}
const derivePassword = promisify(pbkdf2);

// Server-controlled rotation for the seeded Vercel demo administrator only.
// A monotonic version prevents an older deployment from restoring an old password.
export async function rotateDemoAdmin(DB, env = process.env) {
  const version = Number(env.UNICARE_ADMIN_PASSWORD_VERSION);
  const password = env.UNICARE_ADMIN_PASSWORD;
  if (!Number.isSafeInteger(version) || version < 1 ||
      typeof password !== 'string' || password.length < 16 ||
      password.length > 100 || password.trim() !== password) return;
  const versionSQL = "COALESCE((SELECT json_extract(data,'$.version') FROM records WHERE kind='internal' AND id='demo-admin-password-version'),0)";
  const prior = await DB.prepare('SELECT '+versionSQL+' AS version').first();
  if (prior.version >= version) return;
  const salt = randomUUID();
  const secret = (await derivePassword(password, salt, 100000, 32, 'sha256')).toString('hex');
  const changed = versionSQL + ' < ?';
  await DB.batch([
    DB.prepare("INSERT INTO accounts(id,username,role,display,salt,secret) SELECT 'demo-admin','demo-admin','admin','UniCare Demo Admin',?,? WHERE "+changed+
      " ON CONFLICT(id) DO UPDATE SET salt=excluded.salt, secret=excluded.secret WHERE accounts.role='admin' AND accounts.username='demo-admin'").bind(salt,secret,version),
    DB.prepare("DELETE FROM sessions WHERE account_id='demo-admin' AND "+changed).bind(version),
    DB.prepare("INSERT INTO records(kind,id,data) SELECT 'internal','demo-admin-password-version',? WHERE "+changed+
      " ON CONFLICT(kind,id) DO UPDATE SET data=excluded.data").bind(JSON.stringify({version}),version),
  ]);
}
// Vercel can inject the same integration variables into Preview and Production.
export function previewTursoCredentials(env) {
  const url=env.UNICARE_PREVIEW_TURSO_DATABASE_URL;
  const token=env.UNICARE_PREVIEW_TURSO_AUTH_TOKEN;
  if (!url || !token || token===env.TURSO_AUTH_TOKEN) return null;
  try {
    const address=new URL(url);
    const genericHost=env.TURSO_DATABASE_URL ? new URL(env.TURSO_DATABASE_URL).hostname : null;
    if (!['libsql:', 'https:'].includes(address.protocol) || !address.hostname ||
        address.hostname===genericHost || address.username || address.password ||
        address.port || address.pathname!=='/' && address.pathname!=='' || address.search || address.hash) return null;
    return {TURSO_DATABASE_URL:url,TURSO_AUTH_TOKEN:token};
  } catch {
    return null;
  }
}
async function database() {
  if (db === undefined) {
    const preview=process.env.VERCEL_ENV==='preview';
    const credentials=preview ? previewTursoCredentials(process.env) : process.env;
    db=credentials ? hostedDatabase(credentials) : null;
  }
  if (!db) return null;
  if (!init) init = migrate(db).then(() => rotateDemoAdmin(db)).catch(e => {init = null; throw e});
  await init;
  return db;
}
// Release-specific operator flag, not a seed API. Only the ordinary canonical homepage
// can warm this production deploy. No request data participates in the import.
const releaseInitialization = new WeakMap();
export function warmCrmRelease(DB,req,production,env=process.env,log=console){
  const url=new URL(req.url);
  if(!DB||production!==true||env.VERCEL_ENV!=='production'||req.method!=='GET'||
      url.origin!==canonicalOrigin||url.pathname!=='/'||url.search||
      env.UNICARE_CRM_SEED_ON_DEPLOY!==volumeRelease) return;
  let running=releaseInitialization.get(DB);
  if(!running){
    running=(async()=>{
      await installVolumeOnAdminRead(DB,log);
      try{
        const rows=await referenceDirectory(DB);
        const eligible=rows.filter(r=>r.bookable===false&&r.reference_only===true);
        const hospitals=eligible.filter(r=>r.type==='hospital').length;
        const clinics=eligible.filter(r=>r.type==='clinic').length;
        if(rows.length!==70||hospitals!==20||clinics!==50)throw Error('Unexpected directory counts');
        log.info('UniCare Cairo reference volume:',JSON.stringify({state:'installed',hospitals,clinics}));
      }catch{log.warn('UniCare Cairo reference volume:',JSON.stringify({state:'blocked'}));}
    })();
    releaseInitialization.set(DB,running);
  }
  return running;
}
function missing(req, databaseError = false) {
  const u = new URL(req.url);
  const preview=(data)=>Response.json(data,{headers:{'cache-control':'no-store','x-robots-tag':'noindex, nofollow'}});
  if (req.method === 'GET') {
    if (u.pathname === '/api/catalog') return preview({...previewCatalog(), databaseConfigured:false});
    if (u.pathname === '/api/session') return preview({user:null, databaseConfigured:false});
    if (u.pathname === '/api/article') {
      const a=previewCatalog(true).articles.find(a=>a.id===u.searchParams.get('id'));
      if(a)return preview(a);
    }
    if (u.pathname === '/api/availability') return preview({slots:[], databaseConfigured:false});
    if (u.pathname === '/api/template') return worker.fetch(req,{ASSETS,DB:null});
  }
  return Response.json({
    error:databaseError?'The Vercel database connection failed. Check the Turso environment variables and redeploy.':'Connect a Turso database in Vercel and redeploy to enable this demo feature.'
  },{status:503,headers:{'cache-control':'no-store','x-robots-tag':'noindex, nofollow'}});
}
export async function handle(input) {
  const url = normalizeVercelURL(input.url);
  if (!url) return new Response('Not found.',{status:404,headers:{'x-robots-tag':'noindex, nofollow'}});
  const req = new Request(url,input);
  const incoming=new URL(input.url);
  const PRODUCTION=process.env.VERCEL_ENV==='production' && (incoming.pathname!=='/api/unicare' || incoming.searchParams.has('__uc_path'));
  const imageConfig={PRODUCTION,PROFILE_AVATAR_LIVE:process.env.UNICARE_AVATAR_LIVE,CMS_COVER_LIVE:process.env.UNICARE_CMS_COVER_LIVE};
  const imageKey=imageUploadKey(url);
  if(imageKey&&!liveImageUploadEnabled(url,imageConfig,imageKey)) return Response.json({error:'Not found.'},{status:404,headers:{'cache-control':'private, no-store'}});
  const documentPath=url.pathname==='/api/profile-files'||url.pathname.startsWith('/api/profile-files/');
  const documentBucket=PRODUCTION&&(documentPath?liveProfileRequest(url):url.pathname==='/api/profile'&&liveProfileHost(url))?privateProfileBucket():null;
  if(documentPath&&!documentBucket) return Response.json({error:'Not found.'},{status:404,headers:{'cache-control':'no-store','x-robots-tag':'noindex, nofollow'}});
  if (url.pathname==='/api/contact-email') return contactHandler(req);
  if (url.pathname==='/sitemap.xml') {
    // Search engine reads must never migrate, seed or rotate database state.
    let DB=null;
    if (PRODUCTION && url.origin===canonicalOrigin) {
      try { DB=hostedDatabase(); }
      catch { return new Response('Sitemap temporarily unavailable.',{status:503,headers:{'x-robots-tag':'noindex','cache-control':'no-store'}}); }
    }
    return worker.fetch(req,{ASSETS,DB,PRODUCTION});
  }
  if (url.pathname!=='/index.html' && (ASSETS[url.pathname]||url.pathname==='/robots.txt')) return worker.fetch(req,{ASSETS,DB:null,PRODUCTION});
  let DB, databaseError=false;
  try { DB = await database(); }
  catch { databaseError=true; }
  if (!DB && url.pathname.startsWith('/api/')) return missing(req,databaseError);
  await warmCrmRelease(DB,req,PRODUCTION);
  const mayLoadCrmVolume=!!DB && qualifiesVolumeAdminRead(req,{production:PRODUCTION,canonical:canonicalOrigin,seed:process.env.UNICARE_CRM_VOLUME_SEED});
  const metered=documentBucket&&DB?meteredProfileBucket(DB,documentBucket):null;
  return worker.fetch(req, {
    PROFILE_FILES_RECONCILE:metered&&documentPath?async()=>{
      const now=Date.now(),next=now+3600000;
      const claim=await DB.prepare(`INSERT INTO records VALUES ('internal','profile-r2-reconcile',?)
        ON CONFLICT(kind,id) DO UPDATE SET data=excluded.data WHERE CAST(records.data AS INTEGER) <= ?`).bind(String(next),now).run();
      if(claim.meta.changes===1)await reconcilePrivateProfileDocuments(DB,metered,{limit:1});
    }:null,
    CRM_VOLUME:mayLoadCrmVolume?()=>installVolumeOnAdminRead(DB):null,
    ASSETS, DB, ...imageConfig,
    PROFILE_FILES_LIVE:!!metered,PROFILE_FILES_BUCKET:metered, CONTACT_READY:PRODUCTION && contactReady(process.env,url.origin),
    ACCOUNT_RECOVERY: {enabled:process.env.UNICARE_RECOVERY_LIVE,secret:process.env.UNICARE_RECOVERY_SECRET,apiKey:process.env.RESEND_API_KEY,trustProxy:process.env.VERCEL==='1'},
    UNICARE_ADMIN_PASSWORD: process.env.UNICARE_ADMIN_PASSWORD,
    UNICARE_TEST_PASSWORD: process.env.UNICARE_TEST_PASSWORD
  });
}
const imageUploadKey=url=>url?.pathname==='/api/profile-avatar'?'PROFILE_AVATAR_LIVE':url?.pathname==='/api/cms-cover'?'CMS_COVER_LIVE':null;
// Vercel also supports Node request/response handlers for projects using the Other preset.
export default async function vercel(req, res) {
  if (req instanceof Request && !res?.end) return handle(req);
  const scheme = process.env.VERCEL ? 'https' : String(req.headers['x-forwarded-proto'] ?? 'http').split(',')[0];
  const url = new URL(req.url ?? '/', scheme + '://' + req.headers.host);
  const opts = {method:req.method,headers:new Headers()};
  for (const [k,v] of Object.entries(req.headers)) if (v!=null && k!=='content-length') opts.headers.set(k,Array.isArray(v)?v.join(', '):v);
  if (!['GET','HEAD'].includes(opts.method)) {
    const normalized=normalizeVercelURL(url);
    const imageKey=imageUploadKey(normalized);
    const uploadLimit=imageKey&&liveImageUploadEnabled(normalized,{PRODUCTION:process.env.VERCEL_ENV==='production',PROFILE_AVATAR_LIVE:process.env.UNICARE_AVATAR_LIVE,CMS_COVER_LIVE:process.env.UNICARE_CMS_COVER_LIVE},imageKey)?IMAGE_FILE_LIMIT:normalized?.pathname==='/api/profile-files'&&liveProfileRequest(normalized)&&opts.method==='POST'?3*1024*1024:24000;
    const known = req.body;
    if (imageKey&&known!=null&&!(known instanceof Uint8Array)&&!(known instanceof ArrayBuffer)){
      res.statusCode=415;res.end('Upload image bytes.');return;
    }
    if (known instanceof Uint8Array || known instanceof ArrayBuffer) opts.body=Buffer.from(known);
    else if (typeof known==='string') opts.body=known;
    else if (known!==undefined && known!==null) opts.body=JSON.stringify(known);
    else {const parts=[];let n=0;for await (const p of req){n+=p.length;if(n>uploadLimit){res.statusCode=413;res.end('Request is too large.');return;}parts.push(p);}opts.body=Buffer.concat(parts);}
    if (Buffer.byteLength(opts.body??'')>uploadLimit){res.statusCode=413;res.end('Request is too large.');return;}
    opts.headers.set('content-length',String(Buffer.byteLength(opts.body??'')));
  }
  const out = await handle(new Request(url,opts));
  res.statusCode=out.status;
  for (const [k,v] of out.headers) res.setHeader(k,v);
  res.end(opts.method==='HEAD'?undefined:Buffer.from(await out.arrayBuffer()));
}
