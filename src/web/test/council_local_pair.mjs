import assert from 'node:assert/strict';
import {chooseCouncilSource,verifyCouncilShadowPair,readLocalMediaPack,readLazyMediaPack,openLocalRangePack,hostedMediaPin,hostedAudioPin,readStandaloneOpening,STANDALONE_LOCAL_PACK} from '../council_local_pair.js';
const source=new Uint8Array([1,2]),payload=new Uint8Array([3,4]),sha='0'.repeat(64);
const manifest={scope:'OWNER_LOCAL_COUNCIL0_SHADOW_ONLY',schema:1,sourceBytes:2,derivedBytes:2,
    sourceSha256:sha,derivedSha256:sha,table:{nativeStart:0,samples:[{ptsUs:0,durationUs:66667,offset:0,size:2,key:true}]},
    config:{codec:'avc1.42001e',codedWidth:2,codedHeight:2,description:[1,66,0,30,255,225,0]}};
const options={subtle:{digest:async()=>new Uint8Array(32).buffer},supported:async()=>({supported:true})};
assert.equal(chooseCouncilSource([['VIDEO/COUNCIL0.AVI',{data:source}]]),source);
assert.equal(chooseCouncilSource([['COUNCIL0.AVI',{data:source}]]),source);
assert.equal(chooseCouncilSource([['VIDEO/COUNCIL0.AVI',{data:source}],['video/council0.avi',{data:source}]]),null);
const clip=await verifyCouncilShadowPair(source,payload,manifest,options);
assert.equal(clip.shadowOnly,true);assert.equal(clip.opaque,undefined);assert.equal(clip.payload,payload);
await assert.rejects(verifyCouncilShadowPair(source,payload,{...manifest,sourceBytes:1},options),/PAIR_IDENTITY/);
await assert.rejects(verifyCouncilShadowPair(source,payload,{...manifest,derivedSha256:'f'.repeat(64)},options),/PAIR_DIGEST/);
await assert.rejects(verifyCouncilShadowPair(source,payload,manifest,{...options,supported:async()=>({supported:false})}),/DECODER_UNSUPPORTED/);
for(const era of [1,2]){
    const matching={...manifest,scope:'OWNER_LOCAL_COUNCIL'+era+'_SHADOW_ONLY'};
    assert.equal(chooseCouncilSource([['video/council0.avi',{data:payload}],['VIDEO/COUNCIL'+era+'.AVI',{data:source}]],era),source);
    assert.equal(chooseCouncilSource([['COUNCIL0.AVI',{data:source}]],era),null);
    const c=await verifyCouncilShadowPair(source,payload,matching,{...options,era});
    assert.equal(c.scope,'COUNCIL'+era);
    await assert.rejects(verifyCouncilShadowPair(source,payload,manifest,{...options,era}),/PAIR_IDENTITY/);
}
assert.equal(chooseCouncilSource([['ANARCHY0.AVI',{data:source}]],0),null);
assert.equal(chooseCouncilSource([['COUNCIL3.AVI',{data:source}]],3),null);
{
    const header=new TextEncoder().encode(JSON.stringify({schema:1,opening:{
        scope:'OWNER_LOCAL_OPENING_ONLY',schema:1,source_bytes:2,derived_bytes:2,
        source_sha256:sha,derived_sha256:sha,duration_s:2},council:manifest}));
    const prefix=new Uint8Array(12);prefix.set(new TextEncoder().encode('CIV2M01\n'));
    new DataView(prefix.buffer).setUint32(8,header.length,true);
    const file=new Blob([prefix,header,payload,payload]);
    const p=await readLocalMediaPack(file,source,source,0,options);
    assert.equal(p.opening.duration,2);assert.equal(p.council.scope,'COUNCIL0');
    await assert.rejects(readLocalMediaPack(file,source,source,2,options),/PAIR_IDENTITY/);
    await assert.rejects(readLocalMediaPack(new Blob([file,payload]),source,source,0,options),/PACK_LAYOUT/);
}
{
    const hashes=['1','2','3'].map(x=>x.repeat(64));
    const councils=hashes.map((h,era)=>({...manifest,scope:'OWNER_LOCAL_COUNCIL'+era+'_SHADOW_ONLY',sourceSha256:h}));
    const header=new TextEncoder().encode(JSON.stringify({schema:2,opening:{
        scope:'OWNER_LOCAL_OPENING_ONLY',schema:1,source_bytes:2,derived_bytes:2,
        source_sha256:sha,derived_sha256:sha,duration_s:2},councils}));
    const prefix=new Uint8Array(12);prefix.set(new TextEncoder().encode('CIV2M02\n'));
    new DataView(prefix.buffer).setUint32(8,header.length,true);
    const blob=new Blob([prefix,header,payload,payload,payload,payload]);
    let reads=0;
    const file={size:blob.size,slice(...args){reads++;return blob.slice(...args);}};
    const p=await readLazyMediaPack(file,source,options);
    assert.equal(reads,3); // prefix, header, opening only
    assert.equal(await p.council.load('f'.repeat(64),2),null);
    assert.equal(reads,3);
    for(let era=0;era<3;era++){
        const c=await p.council.load(hashes[era],2);
        assert.equal(c.scope,'COUNCIL'+era);
    }
    assert.equal(reads,6);
    p.council.dispose();
    assert.equal(await p.council.load(hashes[0],2),null);
}
{
    const councils=['1','2','3'].map((h,era)=>({...manifest,scope:'OWNER_LOCAL_COUNCIL'+era+'_SHADOW_ONLY',sourceSha256:h.repeat(64)}));
    const w={...manifest,scope:'OWNER_LOCAL_WONDER27_SHADOW_ONLY',clipId:'WONDER27',opacityProof:'IV41_PACKET_HEADER_OPAQUE_V1'};
    const opening={scope:'OWNER_LOCAL_OPENING_ONLY',schema:1,source_bytes:2,derived_bytes:2,source_sha256:sha,derived_sha256:sha,duration_s:2};
    function pack(extras){
        const h=new TextEncoder().encode(JSON.stringify({schema:3,opening,councils,extras}));
        const prefix=new Uint8Array(12);prefix.set(new TextEncoder().encode('CIV2M03\n'));
        new DataView(prefix.buffer).setUint32(8,h.length,true);
        return new Blob([prefix,h,payload,payload,payload,payload,...extras.map(()=>payload)]);
    }
    let reads=0;const blob=pack([w]),file={size:blob.size,slice(...args){reads++;return blob.slice(...args);}};
    const p=await readLazyMediaPack(file,source,{...options,extended:true});
    assert.equal(reads,3);
    assert.equal((await p.council.load(sha,2)).scope,'WONDER27');assert.equal(reads,4);
    p.council.dispose();
    for(const id of ['ANARCHY0','ANARCHY1','ANARCHY2','LAUNCH','WINWIN']){
        const x={...w,clipId:id,scope:'OWNER_LOCAL_'+id+'_SHADOW_ONLY'};
        const q=await readLazyMediaPack(pack([x]),source,{...options,extended:true});
        assert.equal((await q.council.load(sha,2)).scope,id);q.council.dispose();
    }
    await assert.rejects(readLazyMediaPack(pack([{...w,clipId:'HRLDCHI',scope:'OWNER_LOCAL_HRLDCHI_SHADOW_ONLY'}]),source,{...options,extended:true}),/PACK_LAYOUT/);
    await assert.rejects(readLazyMediaPack(pack([{...w,clipId:'WONDER28'}]),source,{...options,extended:true}),/PACK_LAYOUT/);
    await assert.rejects(readLazyMediaPack(pack([{...w,opacityProof:null}]),source,{...options,extended:true}),/PACK_LAYOUT/);
    await assert.rejects(readLazyMediaPack(blob,source,options),/PACK_MAGIC/);
    const sparse={...w,table:{...w.table,samples:[{...w.table.samples[0],durationUs:200000}]},schema:2,qualityProfile:'T025-sparse-CRF20-v1',audioMode:'NATIVE_ORIGINAL_ONLY',
        sparseSlots:{schema:1,nativeStart:0,nativeSlotCount:3,nativeScale:1,nativeRate:15,pictureCount:1,slotToPicture:[0,null,null]}};
    const sp=await readLazyMediaPack(pack([sparse]),source,{...options,extended:true});
    assert.deepEqual((await sp.council.load(sha,2)).sparseSlots.slotToPicture,[0,null,null]);sp.council.dispose();
    const bad=await readLazyMediaPack(pack([{...sparse,sparseSlots:{...sparse.sparseSlots,slotToPicture:[0,0,null]}}]),source,{...options,extended:true});
    await assert.rejects(bad.council.load(sha,2),/SPARSE_ORDER/);bad.council.dispose();
}
{
    const bytes=new Uint8Array(32).map((_,i)=>i), calls=[];
    const fetcher=async(url,opts)=>{
        assert.equal(url,'/__civ2_local_media/v3');assert.equal(opts.cache,'no-store');assert.equal(opts.redirect,'error');
        assert.equal(opts.headers['X-Civ2-Local-Media'],'1');calls.push(opts.method);
        if(opts.method==='HEAD')return new Response(null,{headers:{'Content-Length':'32','X-Civ2-Media-Schema':'3'}});
        assert.equal(opts.headers.Range,'bytes=4-7');
        return new Response(bytes.slice(4,8),{status:206,headers:{'Content-Length':'4','Content-Range':'bytes 4-7/32'}});
    };
    const file=await openLocalRangePack({fetcher});
    assert.equal(file.size,32);assert.deepEqual(new Uint8Array(await file.slice(4,8).arrayBuffer()),bytes.slice(4,8));
    assert.deepEqual(calls,['HEAD','GET']);assert.throws(()=>file.slice(0,33),/LOCAL_PACK_RANGE/);
    file.dispose();assert.throws(()=>file.slice(4,8),/LOCAL_PACK_RANGE/);
    await assert.rejects(openLocalRangePack({fetcher:async()=>new Response(null,{status:404})}),/LOCAL_PACK_UNAVAILABLE/);
    const bad=await openLocalRangePack({fetcher:async(u,o)=>o.method==='HEAD'?fetcher(u,o):new Response(bytes)});
    await assert.rejects(bad.slice(4,8).arrayBuffer(),/LOCAL_PACK_RANGE/);
}
console.log('CIV2_T025_COUNCIL_LOCAL_PAIR_SOURCE=PASS');

{
    const sha='a'.repeat(64), size=32, doc={querySelectorAll:()=>[{content:sha+':32'}]};
    assert.deepEqual(hostedMediaPin(doc,'https://example.test'),{sha,size});
    assert.equal(hostedMediaPin(doc,'http://example.test'),null);
    assert.equal(hostedMediaPin({querySelectorAll:()=>[]},'https://example.test'),null);
    assert.equal(hostedMediaPin({querySelectorAll:()=>[{content:sha+':32'},{content:sha+':32'}]},'https://example.test'),null);
    const calls=[], bytes=new Uint8Array([1,2,3,4]);
    const fetcher=async(url,opts)=>{
        assert.equal(url,'/__civ2_hosted/v1/media/'+sha);
        assert.equal(opts.credentials,'same-origin');
        assert.equal(opts.redirect,'error');
        assert.equal(opts.headers['X-Civ2-Local-Media'],undefined);
        calls.push(opts.method);
        const headers={'X-Civ2-Media-Schema':'3','X-Civ2-Media-SHA256':sha};
        if(opts.method==='HEAD')return new Response(null,{headers:{...headers,'Content-Length':'32'}});
        assert.equal(opts.headers.Range,'bytes=4-7');
        return new Response(bytes,{status:206,headers:{...headers,'Content-Length':'4','Content-Range':'bytes 4-7/32'}});
    };
    const file=await openLocalRangePack({hosted:{sha,size},fetcher});
    assert.deepEqual(new Uint8Array(await file.slice(4,8).arrayBuffer()),bytes);
    assert.deepEqual(calls,['HEAD','GET']);
    file.dispose();
    await assert.rejects(openLocalRangePack({hosted:{sha,size:33},fetcher}),/HOSTED_PACK_PIN/);
    const broken=await openLocalRangePack({hosted:{sha,size},fetcher:async(u,o)=>o.method==='HEAD'?fetcher(u,o):new Response(bytes,{status:206,headers:{'Content-Length':'4','Content-Range':'bytes 4-7/32'}})});
    await assert.rejects(broken.slice(4,8).arrayBuffer(),/LOCAL_PACK_RANGE/);
    broken.dispose();
}

{
    // Synthetic response from the trusted exact-pack provider. The test only
    // allocates the header and opening payload, not a 192 MB fake pack.
    const {sha:pin,size}=STANDALONE_LOCAL_PACK;
    const h=new TextEncoder().encode(JSON.stringify({schema:3,opening:{
        schema:1,scope:'OWNER_LOCAL_OPENING_ONLY',derived_sha256:sha,
        derived_bytes:payload.length,duration_s:92}}));
    const prefix=new Uint8Array(12);
    prefix.set(new TextEncoder().encode('CIV2M03\n'));
    new DataView(prefix.buffer).setUint32(8,h.length,true);
    const blob=new Blob([prefix,h,payload]),ranges=[];
    const headers={'X-Civ2-Media-Schema':'3','X-Civ2-Media-SHA256':pin};
    const fetcher=async(url,o)=>{
        assert.equal(url,'/__civ2_local_media/v3');
        if(o.method==='HEAD')return new Response(null,{headers:{...headers,'Content-Length':String(size)}});
        const m=/^bytes=(\d+)-(\d+)$/.exec(o.headers.Range);
        const first=+m[1],last=+m[2];ranges.push([first,last]);
        assert(last<blob.size);
        return new Response(blob.slice(first,last+1),{status:206,headers:{...headers,
            'Content-Length':String(last-first+1),'Content-Range':'bytes '+first+'-'+last+'/'+size}});
    };
    const file=await openLocalRangePack({fetcher,standaloneLocal:true});
    const result=await readStandaloneOpening(file,options);
    assert.equal(result.blob.size,payload.length);
    assert.equal(result.duration,92);
    assert.deepEqual(ranges,[[0,11],[12,11+h.length],[12+h.length,blob.size-1]]);
    file.dispose();
    await assert.rejects(readStandaloneOpening({size},options),/STANDALONE_PACK_PIN/);
    await assert.rejects(openLocalRangePack({standaloneLocal:true,fetcher:async()=>new Response(null,
        {headers:{...headers,'X-Civ2-Media-SHA256':'f'.repeat(64),'Content-Length':String(size)}})}),/STANDALONE_PACK_PIN/);
    const bad=await openLocalRangePack({standaloneLocal:true,fetcher:async(u,o)=>o.method==='HEAD'?fetcher(u,o):
        new Response(prefix,{status:206,headers:{'Content-Length':'12','Content-Range':'bytes 0-11/'+size}})});
    await assert.rejects(readStandaloneOpening(bad,options),/STANDALONE_PACK_PIN/);
    bad.dispose();
    await assert.rejects(openLocalRangePack({standaloneLocal:true,hosted:STANDALONE_LOCAL_PACK,fetcher}),/STANDALONE_LOCAL_ONLY/);
}

{
    const sha='b'.repeat(64),size=64;
    const doc={querySelectorAll:name=>name==='meta[name="civ2-hosted-media"]'?
        [{content:sha+':64'}]:name==='meta[name="civ2-hosted-audio"]'?[{content:sha+':64'}]:[]};
    assert.deepEqual(hostedMediaPin(doc,'https://demo.example'),{sha,size});
    assert.deepEqual(hostedAudioPin(doc,'https://demo.example'),{sha,size});
    assert.equal(hostedAudioPin(doc,'http://demo.example'),null);
    assert.equal(hostedAudioPin({querySelectorAll:()=>[]},'https://demo.example'),null);
    assert.equal(hostedAudioPin({querySelectorAll:()=>[{content:sha+':64'},{content:sha+':64'}]},'https://demo.example'),null);
    const bytes=new Uint8Array([9,8,7,6]),calls=[];
    const fetcher=async(url,o)=>{
        assert.equal(url,'/__civ2_hosted/v1/media-audio/'+sha);
        assert.equal(o.credentials,'same-origin');assert.equal(o.redirect,'error');
        assert.equal(o.headers['X-Civ2-Local-Media'],undefined);calls.push(o.method);
        const headers={'X-Civ2-Media-Schema':'4','X-Civ2-Media-SHA256':sha};
        if(o.method==='HEAD')return new Response(null,{headers:{...headers,'Content-Length':String(size)}});
        assert.equal(o.headers.Range,'bytes=12-15');
        return new Response(bytes,{status:206,headers:{...headers,'Content-Length':'4','Content-Range':'bytes 12-15/64'}});
    };
    const file=await openLocalRangePack({hostedAudio:{sha,size},fetcher});
    assert.equal(file.verifiedMediaSha,sha);
    assert.deepEqual(new Uint8Array(await file.slice(12,16).arrayBuffer()),bytes);
    assert.deepEqual(calls,['HEAD','GET']);file.dispose();
    await assert.rejects(openLocalRangePack({hostedAudio:{sha,size:65},fetcher}),/HOSTED_AUDIO_PIN/);
    await assert.rejects(openLocalRangePack({standaloneLocal:true,hostedAudio:{sha,size},fetcher}),/STANDALONE_LOCAL_ONLY/);
}
{
    const sha='c'.repeat(64);
    const h=new TextEncoder().encode(JSON.stringify({schema:3,opening:{
        schema:1,scope:'OWNER_LOCAL_OPENING_ONLY',derived_sha256:'0'.repeat(64),
        derived_bytes:payload.length,duration_s:92}}));
    const prefix=new Uint8Array(12);prefix.set(new TextEncoder().encode('CIV2M03\n'));
    new DataView(prefix.buffer).setUint32(8,h.length,true);
    const blob=new Blob([prefix,h,payload]),size=blob.size,headers={'X-Civ2-Media-Schema':'3','X-Civ2-Media-SHA256':sha};
    const fetcher=async(url,o)=>{
        assert.equal(url,'/__civ2_hosted/v1/media/'+sha);
        if(o.method==='HEAD')return new Response(null,{headers:{...headers,'Content-Length':String(size)}});
        const m=/^bytes=(\d+)-(\d+)$/.exec(o.headers.Range),first=+m[1],last=+m[2];
        return new Response(blob.slice(first,last+1),{status:206,headers:{...headers,
            'Content-Length':String(last-first+1),'Content-Range':'bytes '+first+'-'+last+'/'+size}});
    };
    const file=await openLocalRangePack({hosted:{sha,size},fetcher});
    const result=await readStandaloneOpening(file,{...options,videoPin:{sha,size}});
    assert.equal(result.duration,92);file.dispose();
}

console.log('CIV2_T015_STANDALONE_OPENING_PACK=PASS');
