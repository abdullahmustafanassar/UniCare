// Server-owned upload MIME allowlist. This identifies a file type, not whether its contents are safe.
const rules=Object.freeze({
 pdf:'application/pdf',png:'image/png',jpg:'image/jpeg',jpeg:'image/jpeg',
});
const start=(b,values,offset=0)=>values.every((v,i)=>b[offset+i]===v);
export const profileUploadType=(name,bytes)=>{
 if(typeof name!=='string'||name.length>120||/[\\/\u0000-\u001f\u007f]/u.test(name)||!(bytes instanceof Uint8Array))return null;
 const ext=/\.([A-Za-z]+)$/u.exec(name)?.[1]?.toLowerCase();
 if(!Object.hasOwn(rules,ext))return null;
 let detected=null;
 if(bytes.length>=15&&start(bytes,[37,80,68,70,45])&&(bytes[5]===49||bytes[5]===50)&&bytes[6]===46&&bytes[7]>=48&&bytes[7]<=57&&(bytes[8]===10||bytes[8]===13)){
  let k=bytes.length;
  while(k>0&&[9,10,13,32].includes(bytes[k-1]))k--;
  if(k>=14&&start(bytes,[37,37,69,79,70],k-5))detected='application/pdf';
 }else if(bytes.length>=45&&start(bytes,[137,80,78,71,13,10,26,10])&&start(bytes,[0,0,0,13,73,72,68,82],8)
    && start(bytes,[0,0,0,0,73,69,78,68,174,66,96,130],bytes.length-12)){
  const v=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
  if(v.getUint32(16)>0&&v.getUint32(20)>0)detected='image/png';
 }else if(bytes.length>=8&&start(bytes,[255,216,255])&&bytes[3]>=192&&bytes[3]<255&&start(bytes,[255,217],bytes.length-2)){
  detected='image/jpeg';
 }
 return rules[ext]===detected?detected:null;
};

// Pass the surface from trusted handler code, never from a request field.
const imageSurfaces=new Set(['user-image','patient-image','doctor-image','hospital-image','clinic-image','blog-image']);
const documentSurfaces=new Set(['patient-document','doctor-document','profile-document']);
export function profileMediaUploadType(surface,name,bytes){
 if(!imageSurfaces.has(surface)&&!documentSurfaces.has(surface))return null;
 const mime=profileUploadType(name,bytes);
 return mime&&(!imageSurfaces.has(surface)||mime==='image/png'||mime==='image/jpeg')?mime:null;
}
