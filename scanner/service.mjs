import {createHash,timingSafeEqual} from 'node:crypto';
import {createConnection} from 'node:net';
import {createServer} from 'node:https';
import {readFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';

const max=8*1024*1024;
const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
const equal=(a,b)=>typeof a==='string'&&a.length<=128&&Buffer.byteLength(a)===Buffer.byteLength(b)&&timingSafeEqual(Buffer.from(a),Buffer.from(b));

export function frame(bytes){
  const parts=[Buffer.from('zINSTREAM\0')];
  for(let i=0;i<bytes.length;i+=65536){
    const part=bytes.subarray(i,i+65536),size=Buffer.alloc(4);
    size.writeUInt32BE(part.length);
    parts.push(size,part);
  }
  parts.push(Buffer.alloc(4));
  return parts;
}
export function command(path,verb,bytes,signal){
  return new Promise((resolve,reject)=>{
    const socket=createConnection({path,signal});
    const timer=setTimeout(()=>socket.destroy(new Error('Scan timeout')),8000);
    socket.on('close',()=>{clearTimeout(timer);reject(new Error('Incomplete reply'));});
    socket.on('error',reject);
    socket.on('connect',()=>{
      for(const part of bytes?frame(bytes):[Buffer.from('z'+verb+'\0')])socket.write(part);
    });
    let reply=Buffer.alloc(0);
    socket.on('data',chunk=>{
      if(reply.length+chunk.length>512)return socket.destroy(new Error('Invalid reply'));
      reply=Buffer.concat([reply,chunk]);
      const end=reply.indexOf(0);
      if(end<0)return;
      if(end!==reply.length-1)return socket.destroy(new Error('Invalid reply'));
      resolve(reply.subarray(0,end).toString('latin1'));socket.destroy();
    });
  });
}
export function fresh(version,now){
  const date=/^ClamAV [\w.+-]+\/\d+\/((?:Mon|Tue|Wed|Thu|Fri|Sat|Sun) [A-Z][a-z]{2} +\d{1,2} \d{2}:\d{2}:\d{2} \d{4})$/.exec(version)?.[1];
  const age=now-(date?Date.parse(date+' UTC'):NaN);
  return Number.isFinite(age)&&age>=-300000&&age<=72*3600000;
}
export function handler({token,engine=command,clock=Date.now,deadlineMs=12000}){
  if(!/^[A-Za-z0-9_-]{32,96}$/.test(token??''))throw Error('Invalid scanner token');
  let inFlight=0;
  return async(req,res)=>{
    const send=(code,extra={})=>{if(!res.destroyed&&!res.writableEnded)res.writeHead(code,{'cache-control':'no-store',connection:'close',...extra}).end();};
    if(req.method!=='POST'||req.url!=='/scan')return send(404);
    if(!equal(req.headers.authorization,'Bearer '+token))return send(401);
    const hash=req.headers['x-content-sha256'],len=Number(req.headers['content-length']);
    if(req.headers['content-type']!=='application/octet-stream'||req.headers['content-encoding']||!/^[a-f0-9]{64}$/.test(hash??''))return send(400);
    if(!Number.isSafeInteger(len)||len<1||len>max)return send(413);
    if(inFlight>=2)return send(503);
    inFlight++;
    const abort=new AbortController(), stop=()=>abort.abort();
    res.on('close',stop);
    const timer=setTimeout(()=>{stop();send(503);if(!req.complete)req.destroy();},deadlineMs);
    try {
      const chunks=[];let count=0;
      for await(const chunk of req){if((count+=chunk.length)>len)return send(413);chunks.push(chunk);}
      if(count!==len)return send(400);
      const bytes=Buffer.concat(chunks,count);
      if(!equal(digest(bytes),hash))return send(400);
      const path='/run/clamav/clamd.sock';
      if(!fresh(await engine(path,'VERSION',null,abort.signal),clock())||abort.signal.aborted)return send(503);
      const verdict=await engine(path,'INSTREAM',bytes,abort.signal);
      if(abort.signal.aborted)return;
      if(verdict!=='stream: OK')return send(verdict.endsWith(' FOUND')?422:503);
      send(204,{'x-scan-verdict':'clean','x-content-sha256':hash});
    } catch {send(503);}
    finally{clearTimeout(timer);res.off('close',stop);inFlight--;}
  };
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const read=name=>readFileSync('/run/secrets/scanner_'+name);
  const server=createServer({key:read('tls_key'),cert:read('tls_cert'),minVersion:'TLSv1.2',headersTimeout:5000,requestTimeout:15000,maxHeaderSize:4096},handler({token:read('token').toString().trim()}));
  server.maxConnections=16;
  server.listen(8443,'0.0.0.0');
}
