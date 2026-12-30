// Standalone optional archive, separate from live state, passwords, notes and file-system mirrors.
export function deviceFiles(app,purpose,max){
 const schema='taedi-device/1',name='taedi.device-files.v1:'+app,utf8=new TextEncoder();
 const aad=utf8.encode(JSON.stringify([schema,location.origin,app,purpose]));
 const limit=4*Math.ceil((max+16)/3)+512;
 function check(ok){if(!ok)throw Error('DEVICE_FILE')}
 function encode(bytes){
  let s='';for(let i=0;i<bytes.length;i+=24576)s+=btoa(String.fromCharCode(...bytes.subarray(i,i+24576)));
  return s;
 }
 function unpack(s,n){
  check(typeof s==='string'&&s.length<=4*Math.ceil(n/3));
  const bin=atob(s),bytes=new Uint8Array(bin.length);
  for(let i=0;i<bin.length;i++)bytes[i]=bin.charCodeAt(i);
  check(bytes.length<=n&&encode(bytes)===s);return bytes;
 }
 async function key(create){
  check(isSecureContext&&globalThis.indexedDB&&crypto.subtle&&navigator.locks);
  return navigator.locks.request(name,async()=>{
   const db=await new Promise((ok,no)=>{
    const r=indexedDB.open(name,1);
    r.onupgradeneeded=()=>r.result.createObjectStore('keys');
    r.onsuccess=()=>ok(r.result);r.onerror=()=>no(r.error);
   });
   try{
    const io=k=>new Promise((ok,no)=>{
     const tx=db.transaction('keys',k?'readwrite':'readonly'),s=tx.objectStore('keys');
     const r=k?s.add(k,purpose):s.get(purpose);
     tx.oncomplete=()=>ok(r.result);tx.onabort=()=>no(tx.error);
    });
    let k=await io();
    if(create&&k===undefined){
     await io(await crypto.subtle.generateKey({name:'AES-GCM',length:256},false,['encrypt','decrypt']));
     k=await io();
    }
    check(k?.type==='secret'&&!k.extractable&&k.algorithm.name==='AES-GCM'&&k.algorithm.length===256);
    return k;
   }finally{db.close()}
  });
 }
 const params=iv=>({name:'AES-GCM',iv,additionalData:aad});
 async function seal(plain){
  check(typeof plain==='string'&&plain.length<=max);
  const bytes=utf8.encode(plain);check(bytes.length<=max);
  const iv=crypto.getRandomValues(new Uint8Array(12));
  const data=await crypto.subtle.encrypt(params(iv),await key(true),bytes);
  return JSON.stringify({schema,app,purpose,iv:encode(iv),data:encode(new Uint8Array(data))});
 }
 async function open(v){
  check(v?.schema===schema&&v.app===app&&v.purpose===purpose&&Object.keys(v).sort().join(',')==='app,data,iv,purpose,schema');
  const iv=unpack(v.iv,12),bytes=unpack(v.data,max+16);check(iv.length===12&&bytes.length>=16);
  const plain=await crypto.subtle.decrypt(params(iv),await key(false),bytes);
  return new TextDecoder('utf-8',{fatal:true}).decode(plain);
 }
 return {schema,limit,seal,open};
}
