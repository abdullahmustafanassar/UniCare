// Internal storage boundary, not mounted by production. Only a private scanner
// authenticated by server credentials may clear actual document bytes.
const hex = bytes => Array.from(bytes, byte => byte.toString(16).padStart(2,'0')).join('');
const sha256 = async bytes => hex(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)));
const unavailable = () => Object.assign(new Error('File screening unavailable.'), {code:503});
export async function screenAndStoreProfileFile({
  input, quarantine, released, scannerUrl, scannerToken, authorize,
  fetchScanner=fetch
}) {
  let url;
  try { url=new URL(scannerUrl); } catch { throw unavailable(); }
  if (!(input instanceof Uint8Array) || !input.byteLength || input.byteLength > 8*1024*1024)
    throw Object.assign(new Error('Unsupported file size.'),{code:400});
  if (!quarantine || !released || quarantine === released || typeof authorize !== 'function' ||
      url.protocol !== 'https:' || url.username || url.password || url.search || url.hash ||
      typeof scannerToken !== 'string' || scannerToken.length < 32) throw unavailable();
  const bytes=new Uint8Array(input);
  const digest=await sha256(bytes);
  const key=crypto.randomUUID();
  let published=false;
  try {
    await authorize();
    await quarantine.put(key,bytes);
    const verdict=await fetchScanner(url,{
      method:'POST',redirect:'error',cache:'no-store',signal:AbortSignal.timeout(15000),
      headers:{authorization:`Bearer ${scannerToken}`,'content-type':'application/octet-stream','x-content-sha256':digest},
      body:new Uint8Array(bytes)
    });
    if (verdict.status !== 204 || verdict.headers.get('x-scan-verdict') !== 'clean' ||
        verdict.headers.get('x-content-sha256') !== digest) throw unavailable();
    await authorize();
    await released.put(key,bytes);
    published=true;
    await authorize();
    return {key,digest,size:bytes.byteLength};
  } catch (error) {
    if(published) await released.delete(key).catch(()=>{});
    // Never expose infrastructure or scanner responses to callers.
    if(error?.code===401 || error?.code===403) throw error;
    throw unavailable();
  } finally {
    await quarantine.delete(key).catch(()=>{});
  }
}
