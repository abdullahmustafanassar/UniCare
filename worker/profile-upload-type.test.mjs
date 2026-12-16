import test from 'node:test';
import assert from 'node:assert/strict';
import {profileUploadType,profileMediaUploadType} from './profile-upload-type.mjs';
const bytes=s=>new TextEncoder().encode(s);
const pdf=bytes('%PDF-1.4\n1 0 obj\n<<>>\nendobj\n%%EOF\n');
const png=Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aJ1sAAAAASUVORK5CYII='),c=>c.charCodeAt(0));
const jpg=Uint8Array.from([255,216,255,224,0,4,0,0,255,217]);
test('recognizes the four allowed extensions from file bytes',()=>{
 for(const [name,body,type] of [['sample.pdf',pdf,'application/pdf'],['sample.PNG',png,'image/png'],['sample.jpg',jpg,'image/jpeg'],['sample.jpeg',jpg,'image/jpeg']])assert.equal(profileUploadType(name,body),type);
});
test('rejects wrong extensions, unsafe names, and inconsistent or incomplete byte signatures',()=>{
 for(const [name,body] of [['sample.png',pdf],['sample.pdf',png],['sample.jpeg',pdf],['sample.svg',png],['sample.webp',jpg],['../sample.pdf',pdf],['sample.pdf\n',pdf],['sample.pdf',pdf.subarray(0,8)],['sample.png',png.subarray(0,30)],['sample.jpg',jpg.subarray(0,7)],['sample.pdf',bytes('not a pdf')]])assert.equal(profileUploadType(name,body),null);
});

test('permits only PNG and JPEG in every image surface, and PDF in documents only',()=>{
 for(const surface of ['user-image','patient-image','doctor-image','hospital-image','clinic-image','blog-image']){
  assert.equal(profileMediaUploadType(surface,'sample.png',png),'image/png');
  for(const ext of ['jpg','jpeg'])assert.equal(profileMediaUploadType(surface,'sample.'+ext,jpg),'image/jpeg');
  assert.equal(profileMediaUploadType(surface,'sample.pdf',pdf),null);
  assert.equal(profileMediaUploadType(surface,'sample.png',pdf),null);
 }
 for(const surface of ['patient-document','doctor-document','profile-document']){
  assert.equal(profileMediaUploadType(surface,'sample.pdf',pdf),'application/pdf');
  assert.equal(profileMediaUploadType(surface,'sample.png',png),'image/png');
  assert.equal(profileMediaUploadType(surface,'sample.jpeg',jpg),'image/jpeg');
 }
 assert.equal(profileMediaUploadType('constructor','sample.png',png),null);
});
