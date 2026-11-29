import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {createProductionHd,isT015Pin} from '../hdpack_production.js';
import {KEEP,CHUNK} from '../hdpack.js';
const digest=async b=>createHash('sha256').update(b).digest('hex');
const full=new Uint8Array([1,2,3,4,5,6]), derived=new Uint8Array([1,2,3]);
const c={tag:'test',fullSize:full.length,fullSha:await digest(full),size:derived.length,sha:await digest(derived)};
const pin={tag:c.tag,pack_size:c.fullSize,pack_sha256:c.fullSha};
const site={size:c.fullSize,t015_pruned:{size:c.size,sha256:c.sha}};
let report, downloads=0, fullReads=0, writes=0, failWrite=false, corrupt=false;
const rows=new Map();
const store={hdGet:async k=>rows.get(k),hdPutMany:async entries=>{writes++;if(failWrite)throw Error('quota');for(const [k,v] of entries)rows.set(k,v);}};
const api=createProductionHd({contract:c,digest,prune:async read=>{assert.deepEqual(await read(0),full);return derived;},
 fetcher:async()=>{downloads++;return new Response(corrupt?new Uint8Array([9,9,9]):derived,{headers:{'Content-Length':String(c.size)}});},
 fullDownload:async()=>{fullReads++;return new Blob([full]);},fullCheck:async b=>new Uint8Array(await b.arrayBuffer())});
const load=(s=site)=>api.load(store,pin,s,{report:r=>report=r});
const seed=()=>{rows.set('info',{sha256:c.fullSha,size:c.fullSize,chunk:CHUNK,chunks:1,at:1});rows.set('pruned',{sha256:c.fullSha,size:c.size,chunks:1,at:1,keep:KEEP.join(' ')});rows.set('p0',derived);rows.set(0,full);};
assert.equal(isT015Pin(pin,c),true);assert.equal(isT015Pin({...pin,pack_sha256:'bad'},c),false);
assert.equal(await api.availability(store,pin),null);
seed();assert.ok(await api.availability(store,pin));assert.deepEqual(await load(),derived);assert.equal(report.source,'VERIFIED_LEGACY_PRUNED');assert.equal(writes,0);
rows.set('p0',new Uint8Array([9,9,9]));assert.deepEqual(await load(),derived);assert.equal(report.source,'VERIFIED_LEGACY_FULL');assert.equal(writes,1);
assert.deepEqual(rows.get(0),full);assert.deepEqual(rows.get('p0'),new Uint8Array([9,9,9]));assert.deepEqual(await load(),derived);assert.equal(report.source,'VERIFIED_CACHE');
rows.clear();assert.deepEqual(await load(),derived);assert.equal(report.source,'VERIFIED_PRUNED_DOWNLOAD');assert.equal(downloads,1);assert.equal(fullReads,0);
rows.clear();corrupt=true;assert.deepEqual(await load(),derived);assert.equal(report.source,'VERIFIED_FULL_DOWNLOAD');assert.equal(fullReads,1);
rows.clear();failWrite=true;assert.deepEqual(await load({size:c.fullSize}),derived);assert.equal(report.persisted,false);assert.equal(rows.size,0);
await assert.rejects(()=>load(null),/NO_VERIFIED_ART/);
await assert.rejects(()=>api.load(store,{...pin,tag:'bad'},site),/T015_PIN/);
console.log('CIV2_T015_PRODUCTION_HD_SOURCE=PASS');
