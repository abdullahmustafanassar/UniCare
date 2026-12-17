// Dropzone only selects files. Existing, authenticated forms own all uploads.
const copy={
 en:{drop:'Drop files here, or choose them below.',photo:'Drop a photo here, or choose it below.',invalid:'Choose the listed file types and stay within the file count and size limits.',clear:'Clear selection'},
 ar:{drop:'أفلت الملفات هنا، أو اخترها أدناه.',photo:'أفلت صورة هنا، أو اخترها أدناه.',invalid:'اختر صيغ الملفات المذكورة والتزم بالحد الأقصى للعدد والحجم.',clear:'مسح الاختيار'}
};
const controllers=new WeakMap();
let load;
function getDropzone(){
 return load??=(import('./vendor/dropzone-5.9.3.mjs').then(()=>{
  const Dropzone=globalThis.Dropzone;
  if(typeof Dropzone!=='function'||Dropzone.version!=='5.9.3')throw Error('Dropzone did not load');
  Dropzone.autoDiscover=false;return Dropzone;
 }));
}
// Browser-created file list for both drag-and-drop and partial-batch retry.
export function replacePickerFiles(input,files){
 if(typeof globalThis.DataTransfer!=='function')return false;
 try{const data=new DataTransfer();for(const file of files)data.items.add(file);input.files=data.files;return true;}catch{return false;}
}
export function mountDropzonePicker(input,settings){
 if(!input||controllers.has(input)||typeof globalThis.DataTransfer!=='function')return;
 const cfg=typeof settings==='function'?settings:()=>settings;
 const t=copy[cfg().locale]??copy.en,owner=input.form;
 const area=document.createElement('div'),info=document.createElement('span'),status=document.createElement('span'),queue=document.createElement('ul'),clear=document.createElement('button');
 area.className='uc-dropzone';area.hidden=true;
 info.textContent=cfg().count===1?t.photo:t.drop;
 status.setAttribute('role','status');status.className='uc-dropzone-status';
 clear.type='button';clear.className='secondary';clear.textContent=t.clear;clear.hidden=true;
 queue.hidden=true;
 area.append(info,queue,clear,status);
 input.before(area);
 const show=()=>{
  const files=[...input.files];
  queue.replaceChildren();
  for(const file of files){const row=document.createElement('li'),name=document.createElement('bdi');name.textContent=file.name;row.append(name);queue.append(row);}
  queue.hidden=!files.length;clear.hidden=!files.length;status.textContent='';
 };
 const valid=files=>{
  const {count,maxBytes}=cfg();
  const suffixes=input.accept.split(',').filter(type=>type.startsWith('.')).map(type=>type.toLowerCase());
  return files.length>0&&files.length<=count&&files.every(f=>f.size>0&&f.size<=maxBytes&&suffixes.some(type=>f.name.toLowerCase().endsWith(type)));
 };
 const deny=e=>{e.preventDefault();e.stopImmediatePropagation();status.textContent=t.invalid;area.classList.remove('dz-drag-hover');};
 const limit=e=>{
  // Do not let the library recursively read dropped folders or allocate previews.
  if(input.matches(':disabled')||!e.dataTransfer||!valid([...e.dataTransfer.files])||
   Array.from(e.dataTransfer.items??[]).some(item=>item.webkitGetAsEntry?.()?.isDirectory))deny(e);
 };
 const change=()=>show();
 const reset=()=>queueMicrotask(show);
 let zone,disposed=false;
 const dispose=()=>{
  disposed=true;zone?.destroy();input.removeEventListener('change',change);owner?.removeEventListener('reset',reset);
  area.remove();controllers.delete(input);
 };
 controllers.set(input,dispose);
 getDropzone().then(Dropzone=>{
  if(disposed||!input.isConnected)return;
  zone=new Dropzone(area,{url:location.pathname,clickable:false,autoQueue:false,autoProcessQueue:false,
   disablePreviews:true,createImageThumbnails:false,maxFilesize:2});
  // Defensive backstop: Dropzone never sends a request, even if called directly.
  zone.processQueue=()=>{};zone.processFiles=()=>{};
  area.addEventListener('drop',limit,{capture:true});
  zone.on('addedfiles',files=>{
   if(valid(files)&&replacePickerFiles(input,files))input.dispatchEvent(new Event('change',{bubbles:true}));
   else status.textContent=t.invalid;
   queueMicrotask(()=>{if(!disposed)zone.removeAllFiles(true);});
  });
  clear.addEventListener('click',()=>{input.value='';input.dispatchEvent(new Event('change',{bubbles:true}));input.focus();});
  input.addEventListener('change',change);owner?.addEventListener('reset',reset);
  area.hidden=false;show();
 }).catch(()=>dispose());
}
export function disposeDropzonePickers(root){
 for(const input of root.querySelectorAll('input[type=file]'))controllers.get(input)?.();
}
