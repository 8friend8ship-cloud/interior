import { createHash } from 'node:crypto';
export function publicAssets(){
  return {
    name:'taedi-public-assets', apply:'build', enforce:'post',
    generateBundle(_,bundle){
      const files=[];
      for(const [name,output] of Object.entries(bundle)){
        if(!/^assets\/[a-zA-Z0-9_.-]+-[a-zA-Z0-9_-]{8,}\.(js|css)$/.test(name))continue;
        if(output.type==='chunk' && !output.isEntry && !name.startsWith('assets/ui-core-'))continue;
        const body=Buffer.from(output.type==='chunk'?output.code:output.source);
        if(body.length>2*1024*1024 || /-----BEGIN [A-Z ]*PRIVATE KEY-----/.test(body.toString()))continue;
        files.push({path:'/'+name,size:body.length,hash:createHash('sha256').update(body).digest('hex'),immutable:true});
      }
      files.sort((a,b)=>a.path.localeCompare(b.path));
      if(files.length>30||files.reduce((n,f)=>n+f.size,0)>4*1024*1024)files.length=0;
      this.emitFile({type:'asset',fileName:'taedi-public-sw.js',source:taediWorker.toString()+'\ntaediWorker('+JSON.stringify(files)+');\n'});
    }
  };
}

// Public script and style assets only. No API, HTML, account, or storage requests.
function taediWorker(entries) {
  const origin=self.location.origin;
  const files=new Map(entries.map(f=>[new URL(f.path,origin).href,f]));
  const family='taedi:bundle:v2:'+self.registration.scope+':';
  const hex=async bytes=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),n=>n.toString(16).padStart(2,'0')).join('');
  const bucket=hex(new TextEncoder().encode(JSON.stringify(entries))).then(h=>family+h);
  const usable=async(r,f)=>{
    if(!r || r.status!==200 || r.type==='opaque'|| r.redirected || r.headers.has('Content-Range'))return false;
    const type=r.headers.get('content-type')||'';
    if(f.path.endsWith('.css')?!/^text\/css\b/i.test(type):!/(?:javascript|ecmascript)\b/i.test(type))return false;
    if(/private|no-store/i.test(r.headers.get('cache-control')||'') || /cookie|authorization|\*/i.test(r.headers.get('vary')||''))return false;
    const bytes=await r.clone().arrayBuffer();
    return bytes.byteLength===f.size && await hex(bytes)===f.hash;
  };
  const publicGet=(url,cache)=>fetch(url,{cache,mode:'same-origin',credentials:'omit',redirect:'error',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(15000)});
  self.addEventListener('install',event=>event.waitUntil((async()=>{
    const name=await bucket, all=await caches.keys();
    const older=all.filter(k=>k.startsWith(family)&&k!==name).reverse().slice(0,2);
    const cache=await caches.open(name);
    try{
      for(const [url,f] of files){
        if(await usable(await cache.match(url),f))continue;
        let item;
        for(const prior of older){
          const hit=await caches.match(url,{cacheName:prior});
          if(await usable(hit,f)){item=hit;break;}
        }
        if(!item){
          // Reuse the browser's first document subresource response without a second transfer.
          for(const credentials of ['same-origin','include','omit']){
            try{item=await fetch(url,{cache:'only-if-cached',mode:'same-origin',credentials,redirect:'error',referrerPolicy:'no-referrer'});}catch{}
            if(await usable(item,f))break;
          }
        }
        if(!await usable(item,f))item=await publicGet(url,'no-cache');
        if(!await usable(item,f))throw Error('Invalid public asset');
        await cache.put(url,item);
      }
    }catch(e){
      if(!all.includes(name))await caches.delete(name);
      throw e;
    }
  })()));
  // Wait for the prior page to close normally. Never replace an open document.
  self.addEventListener('activate',event=>event.waitUntil((async()=>{
    const active=await bucket;
    const stale=(await caches.keys()).filter(k=>k.startsWith(family)&&k!==active);
    for(const old of stale.slice(0,-1))await caches.delete(old);
  })()));
  self.addEventListener('fetch',e=>{
    const req=e.request,f=files.get(req.url);
    if(!f||req.method!=='GET'||req.headers.has('Authorization')||req.headers.has('Range')||
        req.destination!==(f.path.endsWith('.css')?'style':'script')||['no-store','reload'].includes(req.cache))return;
    e.respondWith((async()=>{
      // Stable URLs must be revalidated online before using a previous static file.
      try{
        const item=await caches.match(req.url,{cacheName:await bucket});
        if(await usable(item,f)){
          if(f.immutable)return item;
          const tag=item.headers.get('etag');
          const headers=tag?{'If-None-Match':tag}:{};
          try{
            const fresh=await fetch(req.url,{mode:'same-origin',cache:'no-store',credentials:'omit',headers,redirect:'error',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(10000)});
            return fresh.status===304&&tag?item:fresh;
          }catch{return item;}
        }
      }catch{}
      return fetch(req);
    })());
  });
}
