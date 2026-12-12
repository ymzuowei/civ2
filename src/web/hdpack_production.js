// T015 production integration: exact reviewed Atlas, additive HD-only cache.
// No legacy metadata replacement, numeric deletion, or files/meta store access.
import {CHUNK, KEEP, sha256, prunePack, packFrom, download, packIndex} from './hdpack.js';
export const T015 = Object.freeze({
    tag: 'v2026.11.08.1', fullSize: 249808905,
    fullSha: '9e1ec3b46b32f9926cac43e314ca0cd6a0115195bf474e8986a402323c42d007',
    size: 83431984, sha: 'e91ee006bcfc77ea4f54fd90f0028e65e043b2c816931cde04f7bdfff2c87329',
});
const PREFIX='t015-v1:', KEY=PREFIX+'info';
export const isT015Pin = (p,c=T015) => p?.tag===c.tag && p.pack_size===c.fullSize && p.pack_sha256===c.fullSha;
const count = n => Math.ceil(n/CHUNK);
const fail = code => {throw Error(code);};
const meta = c => ({schema:1,sha256:c.sha,size:c.size,chunks:count(c.size),source:c.fullSha});
const sameMeta = (a,b) => !!a && Object.keys(b).every(k=>a[k]===b[k]);

// Separate dependencies for synthetic tests; production defaults never accept
// arbitrary pins or trust metadata alone. Cache hits are digest checked.
export function createProductionHd({contract=T015,digest=sha256,prune=prunePack,
    fetcher=(...args)=>fetch(...args), fullDownload=download, fullCheck=packFrom}={}) {
    const c=contract;
    async function checked(bytes,size,sha) {
        if (!(bytes instanceof Uint8Array) || bytes.length!==size ||
            await digest(bytes)!==sha) fail('T015_DIGEST');
        return bytes;
    }
    async function read(store,key,size) {
        const out=new Uint8Array(size);
        for(let k=0;k<count(size);k++){
            const b=await store.hdGet(key(k)), start=k*CHUNK;
            if(!(b instanceof Uint8Array)||b.length!==Math.min(CHUNK,size-start))fail('T015_CHUNK');
            out.set(b,start);
        }
        return out;
    }
    async function availability(store,pin){
        if(!isT015Pin(pin,c)) return null;
        const [own,old]=await Promise.all([store.hdGet(KEY),store.hdGet('info')]);
        return sameMeta(own,meta(c))?own:
            old?.sha256===c.fullSha&&old.size===c.fullSize?old:null;
    }
    // Terrain Guide reads the already-verified additive T015 cache without
    // triggering a download or materializing the full atlas in memory.
    async function cachedReader(store){
        if(!sameMeta(await store.hdGet(KEY),meta(c))) return null;
        const cache=new Map();
        const get=async k=>{
            if(!Number.isSafeInteger(k)||k<0||k>=count(c.size)) fail('T015_CHUNK_INDEX');
            if(!cache.has(k)){
                const bytes=await store.hdGet(PREFIX+k), expected=Math.min(CHUNK,c.size-k*CHUNK);
                if(!(bytes instanceof Uint8Array)||bytes.length!==expected) fail('T015_CHUNK');
                if(cache.size>=2) cache.delete(cache.keys().next().value);
                cache.set(k,bytes);
            }
            return cache.get(k);
        };
        const read=async(offset,size)=>{
            if(!Number.isSafeInteger(offset)||!Number.isSafeInteger(size)||offset<0||size<0||offset+size>c.size)
                fail('T015_RANGE');
            const out=new Uint8Array(size);
            for(let at=0;at<size;){
                const absolute=offset+at,k=Math.floor(absolute/CHUNK),bytes=await get(k);
                const from=absolute%CHUNK,n=Math.min(size-at,bytes.length-from);
                if(n<=0) fail('T015_CHUNK_RANGE');
                out.set(bytes.subarray(from,from+n),at);at+=n;
            }
            return out;
        };
        const first=await read(0,12);
        if(new TextDecoder().decode(first.subarray(0,8))!=='C2ATLAS1') fail('T015_MAGIC');
        const entriesCount=new DataView(first.buffer,first.byteOffset,first.byteLength).getUint32(8,true);
        if(entriesCount>100000) fail('T015_INDEX_COUNT');
        const head=await read(0,780+entriesCount*180);
        const entries=new Map(packIndex(head).map(e=>[e.key,e]));
        const reader=async key=>{
            const item=entries.get(key);
            return item?read(item.off,item.len):null;
        };
        reader.has=key=>entries.has(key);
        reader.entryCount=entries.size;
        return reader;
    }
    async function load(store,pin,site,{progress=()=>{},report=()=>{}}={}){
        if(!isT015Pin(pin,c))fail('T015_PIN');
        const start=performance.now();
        let bytes, source;
        const tryRead=async(fn)=>{try{return await fn();}catch{return null;}};
        bytes=await tryRead(async()=>{
            if(!sameMeta(await store.hdGet(KEY),meta(c)))fail('T015_META');
            return checked(await read(store,k=>PREFIX+k,c.size),c.size,c.sha);
        });
        if(bytes)source='VERIFIED_CACHE';
        if(!bytes){
            bytes=await tryRead(async()=>{
                const [info,p]=await Promise.all([store.hdGet('info'),store.hdGet('pruned')]);
                if(info?.sha256!==c.fullSha||info.size!==c.fullSize||p?.sha256!==c.fullSha||
                    p.at!==info.at||p.keep!==KEEP.join(' ')||p.size!==c.size||p.chunks!==count(c.size))fail('T015_LEGACY_META');
                return checked(await read(store,k=>'p'+k,c.size),c.size,c.sha);
            });
            if(bytes)source='VERIFIED_LEGACY_PRUNED';
        }
        if(!bytes){
            const full=await tryRead(async()=>{
                const i=await store.hdGet('info');
                if(i?.sha256!==c.fullSha||i.size!==c.fullSize||i.chunk!==CHUNK||i.chunks!==count(c.fullSize))fail('T015_LEGACY_FULL_META');
                return checked(await read(store,k=>k,c.fullSize),c.fullSize,c.fullSha);
            });
            if(full){bytes=await checked(await prune(async()=>full,full.length),c.size,c.sha);source='VERIFIED_LEGACY_FULL';}
        }
        if(!bytes && site?.t015_pruned?.size===c.size && site.t015_pruned.sha256===c.sha){
            bytes=await tryRead(async()=>{
                const r=await fetcher('hd/atlas-pruned.pack',{cache:'no-store',redirect:'error'});
                if(!r.ok||Number(r.headers.get('Content-Length'))!==c.size||!r.body)fail('T015_RESPONSE');
                const reader=r.body.getReader(),out=new Uint8Array(c.size);let at=0;
                try{for(;;){const {done,value}=await reader.read();if(done)break;
                    if(at+value.length>out.length)fail('T015_OVERFLOW');out.set(value,at);at+=value.length;progress(at,out.length);}
                }finally{try{await reader.cancel();}catch{}reader.releaseLock();}
                if(at!==out.length)fail('T015_TRUNCATED');
                return checked(out,c.size,c.sha);
            });
            if(bytes)source='VERIFIED_PRUNED_DOWNLOAD';
        }
        if(!bytes && site?.size===c.fullSize){
            const full=await fullCheck(await fullDownload(c.fullSize,{progress}),pin);
            await checked(full,c.fullSize,c.fullSha);
            bytes=await checked(await prune(async()=>full,full.length),c.size,c.sha);
            source='VERIFIED_FULL_DOWNLOAD';
        }
        if(!bytes)fail('T015_NO_VERIFIED_ART');
        let persisted=source==='VERIFIED_CACHE'||source==='VERIFIED_LEGACY_PRUNED';
        if(!persisted){
            // Compact owned chunks and descriptor in one HD-only transaction.
            // No legacy keys are changed; failed persistence does not prevent
            // playing with the verified in-memory bytes.
            const puts=Array.from({length:count(c.size)},(_,k)=>[PREFIX+k,bytes.slice(k*CHUNK,Math.min((k+1)*CHUNK,c.size))]);
            puts.push([KEY,meta(c)]);
            try{await store.hdPutMany(puts);persisted=true;}catch{}
        }
        report({scope:'PRODUCTION_VERIFIED_PRUNED',source,packBytes:bytes.length,verified:true,persisted,
            legacyKeysDeleted:0,fullChunksWritten:0,packMs:Math.round(performance.now()-start)});
        return bytes;
    }
    return {availability,load,cachedReader};
}
export const productionHd=createProductionHd();
