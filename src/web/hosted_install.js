// Hosted first-install contract. Disabled unless the release HTML explicitly
// pins the manifest SHA. Authentication/asset rights are server responsibilities.
import {sha256} from './hdpack.js';
const HASH=/^[0-9a-f]{64}$/;
const ROOT='/__civ2_hosted/v1/';
const MAX_FILE=64*1024*1024,MAX_TOTAL=512*1024*1024,MAX_ROWS=2048;
const fail=x=>{throw Error(x);};
export function hostedPin(doc){
    const tags=doc.querySelectorAll('meta[name="civ2-hosted-manifest-sha256"]');
    if(!tags.length)return null;
    if(tags.length!==1||!HASH.test(tags[0].content))fail('HOSTED_PIN');
    return tags[0].content;
}
function pathOK(path){
    if(typeof path!=='string'||path.length>180)return false;
    const parts=path.split('/');
    if(!parts.every(p=>/^[A-Za-z0-9_][A-Za-z0-9_. -]{0,79}$/.test(p)&&!/[ .]$/.test(p)&&
        !/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(p)))return false;
    return !/\.(sav|scn|mp|cue|iso|zip|exe|cab|lnk|bat|cmd|ps1)$/i.test(path);
}
export function validateHostedManifest(m){
    if(m?.schema!==1||m.scope!=='AUTHORIZED_GAME_INSTALL_ONLY'||!HASH.test(m.release)||
        !Array.isArray(m.files)||!m.files.length||m.files.length>MAX_ROWS)fail('HOSTED_MANIFEST');
    let total=0;const names=new Set();
    const files=m.files.map(f=>{
        if(!f||!pathOK(f.path)||!HASH.test(f.sha256)||!Number.isSafeInteger(f.bytes)||
            f.bytes<1||f.bytes>MAX_FILE||!['licensed-authorized','redistributable'].includes(f.rights))fail('HOSTED_FILE');
        const name=f.path.toUpperCase();
        if(names.has(name))fail('HOSTED_DUPLICATE');
        names.add(name);total+=f.bytes;if(total>MAX_TOTAL)fail('HOSTED_LIMIT');
        return Object.freeze({path:f.path,bytes:f.bytes,sha256:f.sha256});
    });
    for(const name of names){const parts=name.split('/');while(parts.length>1){parts.pop();if(names.has(parts.join('/')))fail('HOSTED_PATH_COLLISION');}}
    if(!names.has('CIV2ART.DLL')||!names.has('RULES.TXT'))fail('HOSTED_DISCOVERY');
    return {release:m.release,files,total};
}
async function bounded(response,max,exact){
    if(!response.ok||!response.body)fail('HOSTED_HTTP');
    const h=response.headers.get('Content-Length');
    if(exact!==undefined&&Number(h)!==exact)fail('HOSTED_LENGTH');
    if(h!==null&&(!Number.isSafeInteger(Number(h))||Number(h)<0||Number(h)>max))fail('HOSTED_LENGTH');
    const reader=response.body.getReader(),chunks=[];let n=0;
    try{for(;;){const {done,value}=await reader.read();if(done)break;
        n+=value.length;if(n>max)fail('HOSTED_LIMIT');chunks.push(value);}}
    finally{try{await reader.cancel();}catch{}reader.releaseLock();}
    if(exact!==undefined&&n!==exact)fail('HOSTED_TRUNCATED');
    const out=new Uint8Array(n);let at=0;for(const c of chunks){out.set(c,at);at+=c.length;}return out;
}
export async function installHostedFirst({pin,store,origin,fetcher=fetch,digest=sha256,progress=()=>{},verifyGame}){
    if(!HASH.test(pin)||!/^https:\/\/[^/]+$/.test(origin))fail('HOSTED_HTTPS_REQUIRED');
    if(await store.count()!==0||await store.getMeta('game')!==undefined)fail('HOSTED_EXISTING_GAME');
    const opts={credentials:'same-origin',redirect:'error',cache:'no-store'};
    const raw=await bounded(await fetcher(ROOT+'manifest.json',opts),1024*1024);
    if(await digest(raw)!==pin)fail('HOSTED_MANIFEST_DIGEST');
    const m=validateHostedManifest(JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(raw)));
    const rows=[];let done=0;
    for(const f of m.files){
        const url=ROOT+m.release+'/files/'+f.path.split('/').map(encodeURIComponent).join('/');
        const bytes=await bounded(await fetcher(url,opts),f.bytes,f.bytes);
        if(await digest(bytes)!==f.sha256)fail('HOSTED_FILE_DIGEST');
        rows.push([f.path,bytes,Date.now()]);done+=f.bytes;progress(done,m.total);
    }
    if(typeof verifyGame!=='function'||!verifyGame(rows.map(([name])=>({name}))))fail('HOSTED_GAME_LAYOUT');
    // Recheck empty files/game metadata under the same write transaction.
    await store.installHostedEmpty(rows,{names:rows.map(r=>r[0]),at:Date.now(),hostedRelease:m.release});
    return {files:rows.length,bytes:done,release:m.release};
}
