import assert from 'node:assert/strict';
import {createCouncilNativeTrial} from '../council_native_trial.js';
const source=new Uint8Array([1,2,3]),payload=new Uint8Array([4,5,6]),sha='0'.repeat(64);
const clip={scope:'COUNCIL0',shadowOnly:true,verified:true,sourceSha256:sha,derivedSha256:sha,
    payload,config:{codedWidth:2,codedHeight:2},
    table:{nativeStart:0,samples:[{}, {}, {}]}};
const settle=async()=>{for(let i=0;i<12;i++)await Promise.resolve();};
function fixture(input=clip,digest=async()=>new Uint8Array(32).buffer,prepare=null){
    let opens=0,closes=0,starts=0,discards=0;const frames=[];
    const makeBridge=()=>({open(){opens++;return true;},dispose(){closes++;},
        startRange(){starts++;return true;},
        async prepare(frame){frames.push(frame);return prepare?prepare(frame):{status:'ready',bytes:16};},
        discard(){discards++;return true;},stats(){return {closed:false};}});
    const trial=createCouncilNativeTrial(input,{makeBridge,digest});
    return {trial,stats:()=>({opens,closes,starts,discards,frames:[...frames]})};
}
{
    const {trial,stats}=fixture(null);
    assert.equal(trial.available(),false);
    assert.equal(await trial.open(source),false);
    assert.equal(stats().opens,0);
}
{
    const {trial,stats}=fixture({...clip,sourceSha256:'f'.repeat(64)});
    assert.equal(await trial.open(source),false);
    assert.equal(stats().opens,0);
}
{
    const {trial,stats}=fixture();
    assert.equal(await trial.open(source),true);
    assert.equal(trial.schedule(0,2,2,2),true);
    await settle();
    assert.deepEqual(stats().frames,[0]);
    assert.equal(stats().discards,1);
    assert.equal(trial.stats().frames,1);
    assert.equal(trial.schedule(1,2,2,2),true);
    await settle();
    assert.deepEqual(stats().frames,[0,1]);
    assert.equal(stats().starts,1);
    assert.equal(trial.schedule(2,2,3,2),false);
    trial.close();
    assert.equal(stats().closes,1);
    assert.equal(trial.stats().active,0);
    trial.dispose();assert.equal(trial.stats().sharedClipBytes,0);
}
{
    let resolve;
    const {trial,stats}=fixture(clip,async()=>new Uint8Array(32).buffer,
        frame=>frame===0?new Promise(r=>{resolve=r;}):{status:'ready',bytes:16});
    assert.equal(await trial.open(source),true);
    assert.equal(trial.schedule(0,2,2,2),true);
    assert.equal(trial.schedule(1,2,2,2),true);
    assert.equal(trial.schedule(2,2,2,2),true);
    assert.equal(trial.stats().dropped,1);
    resolve({status:'ready',bytes:16});
    await settle();
    assert.deepEqual(stats().frames,[0,2]);
    assert.equal(trial.stats().frames,2);
    trial.dispose();
}
{
    let resolve;
    const {trial}=fixture(clip,async()=>new Uint8Array(32).buffer,
        ()=>new Promise(r=>{resolve=r;}));
    assert.equal(await trial.open(source),true);
    trial.schedule(0,2,2,2);
    trial.close();
    resolve({status:'ready',bytes:16});
    await settle();
    assert.equal(trial.stats().active,0);
    assert.equal(trial.stats().sharedClipBytes,3);
    trial.dispose();
    assert.equal(trial.stats().sharedClipBytes,0);
}
// Native visible seek may precede assignment of the new speech end.
{
    const {trial,stats}=fixture();
    assert.equal(await trial.open(source),true);
    assert.equal(trial.schedule(2,0,2,2),true);
    await settle();
    assert.deepEqual(stats().frames,[2]);
    assert.equal(trial.stats().staleEndHints,1);
    assert.equal(trial.stats().failures,0);
    assert.equal(trial.schedule(1,99,2,2),true);
    await settle();
    assert.deepEqual(stats().frames,[2,1]);
    assert.equal(trial.stats().staleEndHints,2);
    assert.equal(trial.stats().lastFailure,null);
    assert.equal(trial.schedule(3,3,2,2),false);
    assert.equal(trial.stats().lastFailure,'FRAME_BOUNDS');
    trial.close();
    assert.equal(trial.schedule(0,2,2,2),false);
    assert.equal(trial.stats().failures,1);
    trial.dispose();
}
// Visible trial: exact next frame, no stale reuse, single retained slot.
{
    const bytes=new Uint8ClampedArray(16).fill(255);
    const owner={open:()=>true,dispose(){},startRange:()=>true,
        prepare:async()=>({status:'ready',bytes:16}),takePrepared:()=>bytes};
    const trial=createCouncilNativeTrial(clip,{makeBridge:()=>owner,render:true,digest:async()=>new Uint8Array(32).buffer});
    assert.equal(await trial.open(source),true);
    const dst=new Uint8Array(16);
    assert.equal(trial.take(0,2,2,dst),false);
    assert.equal(trial.schedule(0,2,2,2),true);
    await settle();
    assert.equal(trial.stats().readyFrame,1);
    assert.equal(trial.stats().readyBytes,16);
    assert.equal(trial.take(2,2,2,dst),false);
    assert.equal(trial.take(1,2,2,dst),true);
    assert.equal(dst[0],255);
    assert.equal(trial.take(1,2,2,dst),false);
    assert.equal(trial.stats().readyBytes,0);
    trial.schedule(1,2,2,2);await settle();
    trial.close();
    assert.equal(trial.stats().readyBytes,0);
    assert.equal(trial.stats().renderHits,1);
    assert.equal(trial.stats().renderMisses,3);
    trial.dispose();
}
// Even equal byte counts cannot bypass exact geometry or opaque alpha.
{
    const bytes=new Uint8ClampedArray(16).fill(255);
    const owner={open:()=>true,dispose(){},startRange:()=>true,
        prepare:async()=>({status:'ready',bytes:16}),takePrepared:()=>bytes.slice()};
    const trial=createCouncilNativeTrial(clip,{makeBridge:()=>owner,render:true,digest:async()=>new Uint8Array(32).buffer});
    await trial.open(source);
    trial.schedule(0,2,2,2);await settle();
    const dst=new Uint8Array(16);
    assert.equal(trial.take(1,1,4,dst),false);
    assert.equal(dst.every(v=>v===0),true);
    bytes[3]=0;
    trial.schedule(1,2,2,2);await settle();
    assert.equal(trial.take(2,2,2,dst),false);
    assert.equal(dst.every(v=>v===0),true);
    assert.equal(trial.stats().renderRejected,2);
    trial.dispose();
}
for(const era of [1,2]){
    const {trial}=fixture({...clip,scope:'COUNCIL'+era});
    assert.equal(await trial.open(source),true);
    assert.equal(trial.stats().era,'COUNCIL'+era);
    trial.dispose();
    assert.equal(trial.stats().sharedClipBytes,0);
}
{
    let loads=0,disposed=0;
    const provider={lazy:true,async load(hash,size){loads++;return {...clip,scope:'COUNCIL'+(loads-1)};},dispose(){disposed++;}};
    const {trial}=fixture(provider);
    assert.equal(trial.available(),true);
    for(let era=0;era<3;era++){
        assert.equal(await trial.open(source),true);
        assert.equal(trial.stats().era,'COUNCIL'+era);
        assert.equal(trial.stats().sharedClipBytes,3);
        trial.close();assert.equal(trial.stats().sharedClipBytes,0);
    }
    trial.dispose();assert.equal(disposed,1);assert.equal(trial.available(),false);
}
{
    let resolve;
    const provider={lazy:true,load:()=>new Promise(r=>{resolve=r;})};
    const {trial}=fixture(provider);
    const opening=trial.open(source);await settle();
    trial.close();
    assert.equal(await trial.open(source),false); // never overlap reads
    resolve(clip);
    assert.equal(await opening,false);
    assert.equal(trial.stats().sharedClipBytes,0);
    assert.equal(trial.stats().loading,false);
    trial.dispose();
}

{
    // Synthetic RIFF with real chunk boundaries, leading picture, middle and tail holes.
    const chunk=(tag,bytes)=>{const out=Buffer.alloc(8+bytes.length+(bytes.length&1));out.write(tag);out.writeUInt32LE(bytes.length,4);Buffer.from(bytes).copy(out,8);return out;};
    const list=(tag,bytes)=>chunk('LIST',Buffer.concat([Buffer.from(tag),bytes]));
    const sizes=[3,0,0,3,0,3,0];const h=Buffer.alloc(56);h.write('vids');h.writeUInt32LE(1,20);h.writeUInt32LE(15,24);h.writeUInt32LE(sizes.length,32);
    const avi=chunk('RIFF',Buffer.concat([Buffer.from('AVI '),list('hdrl',list('strl',chunk('strh',h))),list('movi',Buffer.concat(sizes.map(n=>chunk('00dc',Buffer.alloc(n)))))]));
    const sparseSlots={schema:1,nativeStart:0,nativeSlotCount:7,nativeScale:1,nativeRate:15,pictureCount:3,slotToPicture:[0,null,null,1,null,2,null]};
    const table={nativeStart:0,samples:[0,3,5].map((slot,i)=>({ptsUs:Math.round(slot*1e6/15),durationUs:Math.round((([3,5,7][i])-slot)*1e6/15),key:i===0}))};
    const x={...clip,scope:'WONDER00',table,sparseSlots};
    const {trial,stats}=fixture(x);
    assert.equal(await trial.open(new Uint8Array(avi)),true);
    assert.equal(trial.schedule(1,6,2,2),true);await settle();assert.deepEqual(stats().frames,[]);
    assert.equal(trial.schedule(3,6,2,2),true);await settle();assert.deepEqual(stats().frames,[1]);
    assert.equal(trial.schedule(5,6,2,2),true);await settle();assert.deepEqual(stats().frames,[1,2]);
    assert.equal(trial.schedule(6,6,2,2),true);await settle();assert.deepEqual(stats().frames,[1,2]);
    trial.dispose();
    const bad=fixture({...x,table:{nativeStart:0,samples:[0,2,5].map((slot,i)=>({ptsUs:Math.round(slot*1e6/15),durationUs:Math.round(([2,5,7][i]-slot)*1e6/15),key:i===0}))},sparseSlots:{...sparseSlots,slotToPicture:[0,null,1,null,null,2,null]}});
    assert.equal(await bad.trial.open(new Uint8Array(avi)),false);
    assert.equal(bad.trial.stats().lastFailure,'SPARSE_SOURCE_MAP');
    const prepared=[];
    const owner={open:()=>true,dispose(){},startRange:()=>true,prepare:async frame=>{prepared.push(frame);return {status:'ready'};},takePrepared:()=>new Uint8ClampedArray(16).fill(255)};
    const visible=createCouncilNativeTrial(x,{makeBridge:()=>owner,render:true,digest:async()=>new Uint8Array(32).buffer});
    assert.equal(await visible.open(new Uint8Array(avi)),true);
    assert.equal(visible.schedule(0,6,2,2),true);await settle();
    assert.deepEqual(prepared,[1]);assert.equal(visible.stats().readyFrame,3);
    assert.equal(visible.take(1,2,2,new Uint8Array(16)),false);
    assert.equal(visible.take(3,2,2,new Uint8Array(16)),true);
    visible.schedule(3,6,2,2);await settle();
    assert.deepEqual(prepared,[1,2]);assert.equal(visible.take(5,2,2,new Uint8Array(16)),true);
    visible.schedule(5,6,2,2);await settle();assert.deepEqual(prepared,[1,2]);
    visible.dispose();
}
// Extended pack clips share the same lazy owner, bounded frame scheduler and
// deterministic release path. Exercise every non-Council scope without media.
{
    for (const scope of ['WONDER00','ANARCHY0','ANARCHY1','ANARCHY2','LAUNCH','WINWIN']) {
        let loads=0,disposed=0;
        const provider={lazy:true,async load(hash,size){
            assert.equal(hash,sha);assert.equal(size,source.byteLength);loads++;
            return {...clip,scope};
        },dispose(){disposed++;}};
        const {trial,stats}=fixture(provider);
        assert.equal(trial.available(),true,scope);
        assert.equal(await trial.open(source),true,scope);
        assert.equal(loads,1,scope);
        assert.equal(trial.stats().era,scope);
        assert.equal(trial.schedule(0,0,2,2),true,scope);
        await settle();
        assert.deepEqual(stats().frames,[0],scope);
        assert.equal(trial.stats().active,1,scope);
        trial.close();
        assert.equal(trial.stats().active,0,scope);
        assert.equal(trial.stats().sharedClipBytes,0,scope);
        assert.equal(stats().closes,1,scope);
        trial.dispose();
        assert.equal(disposed,1,scope);
        assert.equal(trial.stats().sharedClipBytes,0,scope);
    }
}

console.log('CIV2_T025_COUNCIL_NATIVE_TRIAL_SOURCE=PASS');
