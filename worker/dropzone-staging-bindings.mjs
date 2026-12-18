// Default-off binding selector, not an authorization mechanism.
// Supply independently reviewed, immutable pins from a staging-only entry point.
// Never derive pins from request headers, forwarded hosts, or Vercel variables.
const excludedOrigin='https://www.unicareegy.com';
const excludedBucket='unicare-profile-documents-eu';
const productionBindings=['TURSO_DATABASE_URL','TURSO_AUTH_TOKEN','PROFILE_R2_ACCOUNT','PROFILE_R2_KEY_ID','PROFILE_R2_KEY_SECRET','UNICARE_PROFILE_DOCUMENTS_LIVE'];
const route=/^\/api\/(?:profile|profile-files(?:\/(?:delete|download|grant))?)$/;
const hex=(x,n)=>typeof x==='string'&&x.length===n&&/^[a-f0-9]+$/.test(x);
export function stagingDocumentBindings(requestUrl, env, pins){
 try{
  if(!Object.isFrozen(pins)||env.VERCEL_ENV!=='preview'||env.UNICARE_STAGING_DOCUMENTS!=='1'||productionBindings.some(k=>Object.hasOwn(env,k)))return null;
  const incoming=new URL(requestUrl), origin=new URL(pins.origin), database=new URL(env.UNICARE_STAGING_TURSO_URL);
  if(!/^prj_[a-z\d]+$/i.test(pins.projectId)||env.VERCEL_PROJECT_ID!==pins.projectId||
   origin.protocol!=='https:'||origin.origin!==pins.origin||origin.origin===excludedOrigin||!/^unicare-uploads-staging\.[a-z0-9.-]+$/.test(origin.hostname)||origin.port||
   incoming.origin!==origin.origin||incoming.username||incoming.password||!route.test(incoming.pathname)||
   !['libsql:','https:'].includes(database.protocol)||database.host!==pins.databaseHost||
   !/^unicare-uploads-staging-[a-z\d-]+\.aws-[a-z\d-]+\.turso\.io$/.test(pins.databaseHost)||
   database.username||database.password||database.search||database.hash||!['','/'].includes(database.pathname)||
   !/^unicare-uploads-staging-[a-z\d-]+$/.test(pins.bucket)||pins.bucket===excludedBucket||env.UNICARE_STAGING_R2_BUCKET!==pins.bucket||
   !hex(pins.r2Account,32)||env.UNICARE_STAGING_R2_ACCOUNT!==pins.r2Account||
   !hex(env.UNICARE_STAGING_R2_KEY_ID,32)||!hex(env.UNICARE_STAGING_R2_KEY_SECRET,64)||
   typeof env.UNICARE_STAGING_TURSO_TOKEN!=='string'||!env.UNICARE_STAGING_TURSO_TOKEN.trim())return null;
  return {database:{url:database.href,authToken:env.UNICARE_STAGING_TURSO_TOKEN},bucket:{name:pins.bucket,account:pins.r2Account,accessKeyId:env.UNICARE_STAGING_R2_KEY_ID,secretAccessKey:env.UNICARE_STAGING_R2_KEY_SECRET}};
 }catch{return null;}
}
