import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {createHdCompaction} from '../hdpack_compaction.js';
import {CHUNK,KEEP} from '../hdpack.js';
const digest=async b=>createHash('sha256').update(b).digest('hex');
const full=new Uint8Array([1,2,3,4,5]),derived=new Uint8Array([1,2,3]);
const c={tag:'test',fullSize:full.length,fullSha:await digest(full),size:derived.length,sha:await digest(derived)};
const info={tag:c.tag,size:c.fullSize,chunk:CHUNK,chunks:1,sha256:c.fullSha,at:1};
const pruned={sha256:c.fullSha,at:1,keep:KEEP.join(' '),size:c.size,chunks:1};
const own={schema:1,sha256:c.sha,size:c.size,chunks:1,source:c.fullSha};
const prepare=createHdCompaction({contract:c,digest,prune:async()=>derived});
const initial=()=>new Map([['info',info],['pruned',pruned],[0,full],['p0',derived]]);
const makePlan=(extra={})=>prepare({rollbackFull:full,legacyInfo:info,legacyPruned:pruned,...extra});
// Small asynchronous cursor/transaction model: all writes isolated until
// complete, including injected request failure and transaction abort.
function fake(rows,{failWrite=false}={}){
    return {name:'OpenCiv2',version:3,objectStoreNames:{contains:k=>k==='hd'},transaction(k,mode){
        assert.equal(k,'hd');assert.equal(mode,'readwrite');
        const shadow=new Map(rows),entries=[...shadow],tx={};let at=0,pending=0,aborted=false,completed=false;
        function event(f){
            pending++;
            queueMicrotask(()=>{if(!aborted)f();pending--;
                if(!aborted&&!completed&&pending===0){completed=true;rows.clear();for(const [k,v] of shadow)rows.set(k,v);tx.oncomplete?.();}
            });
        }
        tx.abort=()=>{if(!aborted){aborted=true;queueMicrotask(()=>tx.onabort?.());}};
        const op=(f)=>{const request={};event(()=>{if(failWrite){tx.onerror?.();tx.abort();return;}f();request.onsuccess?.();});return request;};
        tx.objectStore=()=>({
            openCursor(){const request={};function next(){event(()=>{const e=entries[at++];
                request.result=e?{key:e[0],value:e[1],continue:next}:null;request.onsuccess?.();});}next();return request;},
            delete:key=>op(()=>shadow.delete(key)),
            put:(v,key)=>op(()=>{if(v instanceof Uint8Array)assert.equal(v.buffer.byteLength,v.byteLength);shadow.set(key,v);}),
        });
        return tx;
    }};
}
const go={ownerApproved:true,exclusiveSession:true};
let rows=initial(),plan=await makePlan();
assert.equal(plan.summary.potentialBytes,full.length);assert.equal(plan.summary.legacyKeysDeleted,0);
await assert.rejects(()=>plan.apply(fake(rows),{ownerApproved:true}),/EXPLICIT/);
assert.deepEqual(rows,initial());
await plan.apply(fake(rows),go);
assert.deepEqual(rows,new Map([['t015-v1:info',own],['t015-v1:0',derived]]));
await assert.rejects(()=>plan.apply(fake(rows),go),/PLAN_ALREADY_USED/);
rows=initial();rows.set('t015-v1:info',own);rows.set('t015-v1:0',derived);
plan=await makePlan({additiveInfo:own});assert.equal(plan.summary.puts,0);
assert.equal(plan.summary.potentialBytes,full.length+derived.length);
await plan.apply(fake(rows),go);assert.equal(rows.size,2);
for(const kind of ['stale','unknown','missing','abort','quota']){
    rows=initial();
    if(kind==='stale')rows.set(0,new Uint8Array([1,2,3,4,9]));
    if(kind==='unknown')rows.set('unknown',1);
    if(kind==='missing')rows.delete('p0');
    const before=new Map(rows);
    plan=await makePlan();
    await assert.rejects(()=>plan.apply(fake(rows,{failWrite:kind==='quota'}),{...go,injectAbort:kind==='abort'}));
    assert.deepEqual(rows,before);
}
await assert.rejects(()=>makePlan({rollbackFull:new Uint8Array(5)}),/ROLLBACK_FULL_DIGEST/);
await assert.rejects(()=>makePlan({legacyPruned:{...pruned,at:2}}),/LEGACY_DESCRIPTORS/);
plan=await makePlan();await assert.rejects(()=>plan.apply({...fake(initial()),name:'other'},go),/DB_SCOPE/);
console.log('CIV2_T015_HD_COMPACTION_SOURCE=PASS');

// Session locking: no gameplay start while exclusive maintenance is held.
const {holdHdGameSession,HD_SESSION_LOCK}=await import('../hdpack_compaction.js');
let starts=0,busy=0,holds=0;
const lockApi=available=>({request:async(name,opts,fn)=>{
    assert.equal(name,HD_SESSION_LOCK);assert.deepEqual(opts,{mode:'shared',ifAvailable:true});
    return fn(available?{}:null);
}});
await holdHdGameSession(lockApi(false),()=>starts++,()=>busy++,()=>holds++);
assert.deepEqual([starts,busy,holds],[0,1,0]);
await holdHdGameSession(lockApi(true),()=>starts++,()=>busy++,()=>holds++);
assert.deepEqual([starts,busy,holds],[1,1,1]);
await holdHdGameSession(null,()=>starts++,()=>busy++,()=>holds++);
assert.deepEqual([starts,busy,holds],[2,1,1]);
console.log('CIV2_T015_HD_SESSION_LOCK_SOURCE=PASS');
