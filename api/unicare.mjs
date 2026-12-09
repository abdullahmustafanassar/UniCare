import {readFileSync, readdirSync} from 'node:fs';
import {join} from 'node:path';
import worker, {previewCatalog} from '../worker/index.mjs';
import {hostedDatabase} from '../worker/turso.mjs';

const types = {html:'text/html; charset=utf-8',css:'text/css; charset=utf-8',mjs:'text/javascript; charset=utf-8',jpg:'image/jpeg',png:'image/png',ico:'image/vnd.microsoft.icon',svg:'image/svg+xml'};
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
async function database() {
  if (db === undefined) db = hostedDatabase();
  if (!db) return null;
  if (!init) init = migrate(db).catch(e => {init = null; throw e});
  await init;
  return db;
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
  if (!url) return new Response('Not found.',{status:404});
  const req = new Request(url,input);
  if (url.pathname!=='/index.html' && (ASSETS[url.pathname]||url.pathname==='/robots.txt')) return worker.fetch(req,{ASSETS,DB:null});
  let DB, databaseError=false;
  try { DB = await database(); }
  catch { databaseError=true; }
  if (!DB && url.pathname.startsWith('/api/')) return missing(req,databaseError);
  return worker.fetch(req, {
    ASSETS, DB,
    UNICARE_ADMIN_PASSWORD: process.env.UNICARE_ADMIN_PASSWORD,
    UNICARE_TEST_PASSWORD: process.env.UNICARE_TEST_PASSWORD
  });
}
// Vercel also supports Node request/response handlers for projects using the Other preset.
export default async function vercel(req, res) {
  if (req instanceof Request && !res?.end) return handle(req);
  const scheme = process.env.VERCEL ? 'https' : String(req.headers['x-forwarded-proto'] ?? 'http').split(',')[0];
  const url = new URL(req.url ?? '/', scheme + '://' + req.headers.host);
  const opts = {method:req.method,headers:new Headers()};
  for (const [k,v] of Object.entries(req.headers)) if (v!=null && k!=='content-length') opts.headers.set(k,Array.isArray(v)?v.join(', '):v);
  if (!['GET','HEAD'].includes(opts.method)) {
    const known = req.body;
    if (Buffer.isBuffer(known) || typeof known==='string') opts.body=known;
    else if (known!==undefined && known!==null) opts.body=JSON.stringify(known);
    else {const parts=[];let n=0;for await (const p of req){n+=p.length;if(n>24000){res.statusCode=413;res.end('Request is too large.');return;}parts.push(p);}opts.body=Buffer.concat(parts);}
    if (Buffer.byteLength(opts.body??'')>24000){res.statusCode=413;res.end('Request is too large.');return;}
    opts.headers.set('content-length',String(Buffer.byteLength(opts.body??'')));
  }
  const out = await handle(new Request(url,opts));
  res.statusCode=out.status;
  for (const [k,v] of out.headers) res.setHeader(k,v);
  res.end(opts.method==='HEAD'?undefined:Buffer.from(await out.arrayBuffer()));
}
