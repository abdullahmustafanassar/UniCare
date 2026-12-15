import assert from 'node:assert/strict';
import {screenAndStoreProfileFile} from './profile-file-release.mjs';
const mk=()=>new Map();
const quarantine=mk(),released=mk();
const bucket=map=>({put:async(k,b)=>map.set(k,new Uint8Array(b)),delete:async k=>map.delete(k)});
const input=new TextEncoder().encode('%PDF-1.4 synthetic verification only');
const base={
  input,quarantine:bucket(quarantine),released:bucket(released),
  scannerUrl:'https://scanner.example.test/scan',scannerToken:'x'.repeat(32),authorize:async()=>{}
};
const clean=async(url,opts)=>{
  assert.equal(quarantine.size,1);
  assert.equal(released.size,0);
  assert.deepEqual(opts.body,input);
  assert.equal(opts.redirect,'error');
  return new Response(null,{status:204,headers:{'x-scan-verdict':'clean','x-content-sha256':opts.headers['x-content-sha256']}});
};
for(const fetchScanner of [
  async()=>{throw Error('offline')}, async()=>new Response(null,{status:500}),
  async()=>new Response(null,{status:204,headers:{'x-scan-verdict':'clean','x-content-sha256':'wrong'}}),
  async()=>new Response(null,{status:204,headers:{'x-scan-verdict':'infected'}})
]){
  await assert.rejects(screenAndStoreProfileFile({...base,fetchScanner}),{code:503});
  assert.equal(quarantine.size+released.size,0);
}
for(const revokeAt of [2,3]){
  let checks=0;
  await assert.rejects(screenAndStoreProfileFile({...base,fetchScanner:clean,
    authorize:async()=>{if(++checks===revokeAt) throw Object.assign(new Error('Not authorized'),{code:403});}
  }),{code:403});
  assert.equal(quarantine.size+released.size,0);
}
const final=await screenAndStoreProfileFile({...base,fetchScanner:clean});
assert.equal(quarantine.size,0);
assert.deepEqual(released.get(final.key),input);
assert.equal(final.size,input.byteLength);
console.log('UniCare release gate: clean, transport/server error, mismatch, infection and revocation passed.');
