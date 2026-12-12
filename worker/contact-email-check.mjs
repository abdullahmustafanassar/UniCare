import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {contactReady,createContactHandler,contactEmailTemplate} from './contact-email.mjs';
import {handle} from '../api/unicare.mjs';

const origin='https://www.unicareegy.com';
const path='/api/contact-email';
const env={VERCEL_ENV:'production',VERCEL:'1',UNICARE_CONTACT_LIVE:'1',UNICARE_TURNSTILE_SITE_KEY:'public-test-site-key',
  UNICARE_TURNSTILE_SECRET_KEY:'test-secret',RESEND_API_KEY:'test-resend-key',UNICARE_CONTACT_FROM:'UniCare Website <website@send.unicareegy.com>'};
const safe={name:'Sample <script>person</script>',email:'visitor@example.test',message:'Question about fictional partnerships.\nThank you.',topic:'Partnership enquiry',consent:true,website:'',token:'mock-token'};
const requested=(body=safe,options={})=>new Request((options.url??origin)+path,{
  method:options.method??'POST',
  headers:{origin:options.origin??origin,'content-type':options.type??'application/json','x-forwarded-for':options.ip??'192.0.2.10'},
  body:options.method==='GET'||options.method==='PUT'?undefined:options.raw??JSON.stringify(body)
});
const calls=[];
let verification={success:true,hostname:'www.unicareegy.com',action:'unicare-contact'};
let receipt={id:'fake-accepted'};
let sendStatus=200;
const handler=createContactHandler({clock:()=>1,fetcher:async(url,options)=>{
  calls.push({url,options});
  return url.includes('siteverify')?Response.json(verification):Response.json(receipt,{status:sendStatus});
}});
assert.equal(contactReady({...env,UNICARE_CONTACT_FROM:'Other <hi@elsewhere.test>'},origin),false);
assert.equal(contactReady({...env,VERCEL_ENV:'preview'},origin),false);
assert.equal((await handler(requested(safe,{method:'PUT'}),env)).status,405);
assert.equal((await handler(requested(safe,{origin:'https://example.test'}),env)).status,403);
assert.equal((await handler(requested(safe,{url:'https://unicare-seven.vercel.app'}),env)).status,403);
assert.equal((await handler(requested(safe,{type:'text/plain'}),env)).status,415);
assert.equal((await handler(requested(safe),{...env,UNICARE_CONTACT_LIVE:''})).status,503);
assert.deepEqual(await (await handler(requested(safe,{method:'GET'}),env)).json(),{enabled:true,siteKey:env.UNICARE_TURNSTILE_SITE_KEY});
assert.deepEqual(await (await handler(requested(safe,{method:'GET',url:'https://unicare-seven.vercel.app'}),env)).json(),{enabled:false});
for(const [i,b] of [{...safe,consent:false},{...safe,topic:'Medical advice'},{...safe,message:'Test 12345678901234'},{...safe,website:'https://example.test'},{...safe,token:''},{...safe,extra:'not allowed'},{...safe,email:'fake\n@example.test'}].entries()){
 assert.equal((await handler(requested(b,{ip:'192.0.2.'+(20+i)}),env)).status,400);
}
assert.equal((await handler(requested(safe,{raw:'x'.repeat(13000)}),env)).status,413);
assert.equal(calls.length,0);
verification={...verification,hostname:'elsewhere.test'};
assert.equal((await handler(requested(),env)).status,400);
verification={...verification,hostname:'www.unicareegy.com',action:'elsewhere'};
assert.equal((await handler(requested(),env)).status,400);
assert.equal(calls.length,2);
verification={...verification,action:'unicare-contact'};
const res=await handler(requested(),env);
assert.equal(res.status,202);
assert.deepEqual(await res.json(),{accepted:true});
const message=JSON.parse(calls.at(-1).options.body);
assert.deepEqual(message.to,['info@unicareegy.com']);
assert.equal(message.reply_to,'visitor@example.test');
assert.match(message.html,/&lt;script&gt;person&lt;\/script&gt;/);
assert.doesNotMatch(message.html,/<script>/);
assert.ok(message.text.includes('fictional partnerships'));
assert.match(calls.at(-1).options.headers['Idempotency-Key'],/^unicare-contact-[0-9a-f]{64}$/);
sendStatus=500;
assert.equal((await handler(requested(),env)).status,502);
sendStatus=200;receipt={};
assert.equal((await handler(requested(),env)).status,502);
assert.equal((await handler(requested(),env)).status,429);
assert.deepEqual(await (await handle(new Request(origin+path))).json(),{enabled:false});

// The contact markup and scripts should not allow file attachments or request an ID.
const client=readFileSync('public/contact.mjs','utf8');
assert.match(client,/Do not include health information/);
assert.doesNotMatch(client,/type="file"|name="medical|name="insurance/);
assert.match(contactEmailTemplate(safe).html,/UniCare Egypt/);
console.log('Contact email checks passed: public fail-closed gate, origin, size, validation, consent, spoofed proof, provider acceptance, fixed recipient and throttling.');
