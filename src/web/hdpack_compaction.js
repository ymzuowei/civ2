// T015 explicit HD-only compaction. Never called by normal startup.
// Full rollback bytes must come from the independent verified full site.
// No schema upgrade, no file/meta transactions, no generic clear.
import {CHUNK,KEEP,sha256,prunePack} from './hdpack.js';
import {T015} from './hdpack_production.js';
export const HD_SESSION_LOCK='civ2-hd-maintenance-v1';
export function holdHdGameSession(locks,start,busy,hold=()=>new Promise(()=>{})){
    if(!locks?.request)return start(); // classic browser support unchanged
    return locks.request(HD_SESSION_LOCK,{mode:'shared',ifAvailable:true},async lock=>{
        if(!lock){busy();return;}
        await start();await hold();
    });
}
const PREFIX='t015-v1:', KEY=PREFIX+'info';
const count=n=>Math.ceil(n/CHUNK);
const fail=code=>{throw Error(code);};
const own=(c)=>({schema:1,sha256:c.sha,size:c.size,chunks:count(c.size),source:c.fullSha});
function equal(a,b){
    if(a instanceof Uint8Array||b instanceof Uint8Array){
        if(!(a instanceof Uint8Array)||!(b instanceof Uint8Array)||a.length!==b.length)return false;
        for(let i=0;i<a.length;i++)if(a[i]!==b[i])return false;
        return true;
    }
    return !!a&&!!b&&typeof a==='object'&&typeof b==='object'&&
        Object.keys(a).length===Object.keys(b).length&&Object.keys(b).every(k=>Object.hasOwn(a,k)&&a[k]===b[k]);
}
function chunks(rows,bytes,key){
    for(let k=0;k<count(bytes.length);k++)rows.set(key(k),bytes.subarray(k*CHUNK,(k+1)*CHUNK));
}
function describe(c,at){
    if(!Number.isSafeInteger(at)||at<=0)fail('LEGACY_TIMESTAMP');
    return {info:{tag:c.tag,size:c.fullSize,chunk:CHUNK,chunks:count(c.fullSize),sha256:c.fullSha,at},
        pruned:{sha256:c.fullSha,at,keep:KEEP.join(' '),size:c.size,chunks:count(c.size)}};
}
// Prepare canonical source views, not another full IndexedDB snapshot.
// The caller owns the returned closure, not its internal expected buffers.
export function createHdCompaction({contract=T015,digest=sha256,prune=prunePack}={}){
    const c=contract;
    return async function prepare({rollbackFull,legacyInfo,legacyPruned,additiveInfo}){
        if(!(rollbackFull instanceof Uint8Array)||rollbackFull.length!==c.fullSize||
            await digest(rollbackFull)!==c.fullSha)fail('ROLLBACK_FULL_DIGEST');
        const full=rollbackFull;
        const derived=await prune(async()=>full,full.length);
        if(!(derived instanceof Uint8Array)||derived.length!==c.size||await digest(derived)!==c.sha)fail('DERIVED_DIGEST');
        // Copy small descriptors; derive expected keys independently.
        const d=describe(c,legacyInfo?.at);
        if(!equal(legacyInfo,d.info)||!equal(legacyPruned,d.pruned))fail('LEGACY_DESCRIPTORS');
        const expected=new Map([['info',d.info],['pruned',d.pruned]]);
        chunks(expected,full,k=>k);chunks(expected,derived,k=>'p'+k);
        const next=new Map([[KEY,own(c)]]);
        chunks(next,derived,k=>PREFIX+k);
        if(additiveInfo!==undefined){
            if(!equal(additiveInfo,own(c)))fail('ADDITIVE_DESCRIPTOR');
            for(const [k,v] of next)expected.set(k,v);
        }
        const remove=[...expected.keys()].filter(k=>!next.has(k));
        const puts=additiveInfo===undefined?[...next.entries()]:[];
        const potentialBytes=c.fullSize+(additiveInfo===undefined?0:c.size);
        let used=false;
        return Object.freeze({
            summary:Object.freeze({scope:'HD_COMPACTION_PLAN_ONLY',records:expected.size,
                deletes:remove.length,puts:puts.length,potentialBytes,legacyKeysDeleted:0}),
            async apply(db,{ownerApproved=false,exclusiveSession=false,injectAbort=false}={}){
                if(!ownerApproved||!exclusiveSession)fail('EXPLICIT_MAINTENANCE_REQUIRED');
                if(used)fail('PLAN_ALREADY_USED');
                if(db?.name!=='OpenCiv2'||db.version!==3||!db.objectStoreNames.contains('hd'))fail('DB_SCOPE');
                // Buffers may be held by the caller. Revalidate before each
                // commit, then copy bounded expected views during compare.
                if(await digest(full)!==c.fullSha||await digest(derived)!==c.sha)fail('PLAN_BYTES_CHANGED');
                used=true;
                return new Promise((resolve,reject)=>{
                    const tx=db.transaction('hd','readwrite'),s=tx.objectStore('hd'),seen=new Set();
                    let reason=null,done=false;
                    const stop=code=>{reason??=code;try{tx.abort();}catch{}};
                    tx.onabort=()=>reject(Error(reason||'TRANSACTION_ABORT'));
                    tx.onerror=()=>{reason??='TRANSACTION_ERROR';};
                    tx.oncomplete=()=>done&&!reason?resolve({scope:'HD_COMPACTION_COMMITTED',
                        deletes:remove.length,puts:puts.length,potentialBytes}):reject(Error(reason||'TRANSACTION_INCOMPLETE'));
                    const cursor=s.openCursor();
                    cursor.onsuccess=()=>{
                        try{
                            const row=cursor.result;
                            if(row){
                                if(!expected.has(row.key)||seen.has(row.key)||!equal(row.value,expected.get(row.key)))
                                    return stop('STALE_OR_UNKNOWN_ROW');
                                seen.add(row.key);row.continue();return;
                            }
                            if(seen.size!==expected.size)return stop('STALE_OR_MISSING_ROW');
                            // Exact all-row comparison under the write lock.
                            // Delete known legacy keys only, then publish a
                            // complete new namespace in the SAME transaction.
                            let i=0;
                            const step=()=>{
                                try{
                                    if(i===remove.length+puts.length){
                                        if(injectAbort)return stop('INJECTED_ABORT');
                                        done=true;return;
                                    }
                                    let request;
                                    if(i<remove.length)request=s.delete(remove[i]);
                                    else{
                                        const [k,v]=puts[i-remove.length];
                                        request=s.put(v instanceof Uint8Array?v.slice():v,k);
                                    }
                                    request.onsuccess=()=>{i++;step();};
                                }catch{return stop('WRITE_SCHEDULE');}
                            };
                            step();
                        }catch{return stop('COMPARE_FAILED');}
                    };
                });
            },
        });
    };
}
export const prepareHdCompaction=createHdCompaction();
