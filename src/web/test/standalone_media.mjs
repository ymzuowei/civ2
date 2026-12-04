import assert from 'node:assert/strict';
import {createHash,webcrypto} from 'node:crypto';
import {createIndependentPlayer,readIndependentDirectory} from '../standalone_media.js';
import {STANDALONE_LOCAL_PACK,openLocalRangePack} from '../council_local_pair.js';
const payload=new Uint8Array([3,4]),pcm=new Uint8Array([128,129,130,131]);
const hash=b=>createHash('sha256').update(b).digest('hex');
const v={offset:40,bytes:2,sha256:hash(payload),
    config:{codec:'avc1.42001e',codedWidth:2,codedHeight:2,description:[1,66,0,30,255,225,0]},
    table:{nativeStart:0,samples:[{ptsUs:0,durationUs:66667,offset:0,size:1,key:true},
        {ptsUs:66667,durationUs:66667,offset:1,size:1,key:false}]}};
const clock={nativeStart:0,scale:1,rate:15,durationUs:133333,slotToPicture:[0,1]};
const audio={mode:'pcm',channels:1,sampleRate:22050,bits:8,scale:1,rate:22050,frames:4,bytes:4,sha256:hash(pcm),offset:0};
const encode=new TextEncoder();
const video={verifiedLocalSha:STANDALONE_LOCAL_PACK.sha,size:STANDALONE_LOCAL_PACK.size,
    slice(a,b){assert.equal(b-a,2);assert.ok(a===40||a===42);return new Blob([payload]);},dispose(){}};
function companion(row){
    const rows=Array.isArray(row)?row:[row];
    const header=encode.encode(JSON.stringify({schema:1,scope:'STANDALONE_NATIVE_EVENTS',
        videoPack:{sha256:video.verifiedLocalSha,bytes:video.size},clips:rows}));
    const prefix=new Uint8Array(12);prefix.set(encode.encode('CIV2A01\n'));
    new DataView(prefix.buffer).setUint32(8,header.length,true);
    const blob=new Blob([prefix,header,pcm]),pin={sha:'a'.repeat(64),size:blob.size};
    return [{verifiedLocalSha:pin.sha,size:blob.size,slice:(a,b)=>blob.slice(a,b),dispose(){}},pin];
}
const originalDecoder=globalThis.VideoDecoder;
globalThis.VideoDecoder={isConfigSupported:async()=>({supported:true})};
try{
    const row={id:'COUNCIL0',video:v,clock,audio};
    const wonderRow={id:'WONDER03',video:{...v,offset:42},
        clock:{...clock,durationUs:200000,slotToPicture:[0,null,1]},
        audio:{mode:'verified-silent'}};
    wonderRow.video.table={nativeStart:0,samples:[
        {ptsUs:0,durationUs:133333,offset:0,size:1,key:true},
        {ptsUs:133333,durationUs:66667,offset:1,size:1,key:false}]};
    const [file,pin]=companion([row,wonderRow]);
    const dir=await readIndependentDirectory(video,file,pin,{subtle:webcrypto.subtle});
    assert.equal(await dir.load('COUNCIL1'),null);
    const c=await dir.load('COUNCIL0');
    assert.deepEqual(c.payload,payload);assert.deepEqual(c.pcm,pcm);
    const wonder=await dir.load('WONDER03');
    assert.deepEqual(wonder.payload,payload);
    assert.equal(wonder.pcm,null);
    assert.deepEqual(wonder.clock.slotToPicture,[0,null,1]);
    const requests=[];let closed=0,drawn=-1;
    const player=createIndependentPlayer(dir,{makeRange:({first,last})=>{
        requests.push([first,last]);return {async present(i,draw){draw(i);},close(){closed++;}};
    },makeCanvas:()=>({width:0,height:0,getContext:()=>({drawImage(f){drawn=f;},
        getImageData(){return {data:new Uint8ClampedArray(16).fill(drawn+1)};}})})});
    assert.deepEqual(await player.open('COUNCIL0'),[2,2,1,15,3,1,22050,8,1,22050,4,4]);
    const dst=new Uint8Array(2);assert(player.audio(1,dst));assert.deepEqual(dst,pcm.slice(1,3));
    assert.equal(player.audio(3,dst),false);
    assert.equal((await player.frame(0)).rgba[0],1);
    assert.deepEqual(await player.frame(1),{empty:true});
    assert.equal((await player.frame(2)).rgba[0],2);
    assert.equal((await player.frame(2)).rgba[0],2);
    assert.equal((await player.frame(0)).rgba[0],1);
    assert.deepEqual(requests,[[0,1],[0,1]]);
    assert.equal(closed,1);
    assert.equal(await player.open('WONDER03'),null); /* exact known non-converted fallback */
    assert.equal(await player.open('COUNCIL1'),false); /* converted family: no legacy fallback */
    player.close();assert.equal(player.audio(0,dst),false);assert.equal(await player.frame(0),null);
    player.dispose();
    for(const bad of [{...row,id:'../../COUNCIL0'},{...row,clock:{...clock,slotToPicture:[0,0,1]}},
        {...row,audio:{...audio,offset:1}},{...row,clock:{...clock,durationUs:300000}}]){
        const [f,p]=companion(bad);await assert.rejects(readIndependentDirectory(video,f,p,{subtle:webcrypto.subtle}));
    }
    const [badFile,badPin]=companion({...row,audio:{...audio,sha256:'f'.repeat(64)}});
    const bad=await readIndependentDirectory(video,badFile,badPin,{subtle:webcrypto.subtle});
    await assert.rejects(bad.load('COUNCIL0'),/MODERN_DIGEST/);bad.dispose();
    const [fastFile,fastPin]=companion({...row,clock:{...clock,rate:121}});
    await assert.rejects(readIndependentDirectory(video,fastFile,fastPin,{subtle:webcrypto.subtle}),/MODERN_CLOCK/);
    // The hosted Public Demo uses Worker-authenticated V3/V4 pins, not local-only constants.
    const hostedVideoPin={sha:'e'.repeat(64),size:video.size};
    const hostedVideo={...video,verifiedLocalSha:undefined,verifiedMediaSha:hostedVideoPin.sha};
    const hostedRow={...row,audio:{mode:'verified-silent'}};
    const hostedHeader=encode.encode(JSON.stringify({schema:1,scope:'STANDALONE_NATIVE_EVENTS',
        videoPack:{sha256:hostedVideoPin.sha,bytes:hostedVideoPin.size},clips:[hostedRow]}));
    const hostedPrefix=new Uint8Array(12);hostedPrefix.set(encode.encode('CIV2A01\n'));
    new DataView(hostedPrefix.buffer).setUint32(8,hostedHeader.length,true);
    const hostedBlob=new Blob([hostedPrefix,hostedHeader]);
    const hostedAudioPin={sha:'d'.repeat(64),size:hostedBlob.size};
    const hostedAudio={verifiedMediaSha:hostedAudioPin.sha,size:hostedBlob.size,
        slice:(a,b)=>hostedBlob.slice(a,b),dispose(){}};
    const hostedDirectory=await readIndependentDirectory(hostedVideo,hostedAudio,hostedAudioPin,
        {subtle:webcrypto.subtle,videoPin:hostedVideoPin});
    assert.equal((await hostedDirectory.load('COUNCIL0')).pcm,null);
    hostedDirectory.dispose();
}finally{if(originalDecoder===undefined)delete globalThis.VideoDecoder;else globalThis.VideoDecoder=originalDecoder;}
{
    const pin={sha:'a'.repeat(64),size:64},bytes=new Uint8Array([5,6]);
    const f=await openLocalRangePack({standaloneAudio:pin,fetcher:async(url,o)=>{
        assert.equal(url,'/__civ2_local_media/v4-audio');
        const headers={'X-Civ2-Media-Schema':'4','X-Civ2-Media-SHA256':pin.sha};
        if(o.method==='HEAD')return new Response(null,{headers:{...headers,'Content-Length':'64'}});
        assert.equal(o.headers.Range,'bytes=12-13');
        return new Response(bytes,{status:206,headers:{...headers,'Content-Length':'2','Content-Range':'bytes 12-13/64'}});
    }});
    assert.deepEqual(new Uint8Array(await f.slice(12,14).arrayBuffer()),bytes);f.dispose();
}
console.log('CIV2_T015_INDEPENDENT_MEDIA_PLAYER=PASS');

