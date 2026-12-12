import assert from "node:assert/strict";
import {createHash,webcrypto} from "node:crypto";
import {readFile} from "node:fs/promises";
import {deflateSync} from "node:zlib";
import {HRLD_IDS,readHrldDirectory,decodeHrldZmsk} from "../hrld_media.js";
const hash=b=>createHash("sha256").update(b).digest("hex");
const enc=new TextEncoder();
{
    const a=new Uint8Array([0,1,0,1]),b=new Uint8Array([1,0,1,0]);
    const packed=[deflateSync(a),deflateSync(b)];
    const mask=new Uint8Array(32+packed[0].length+packed[1].length);
    mask.set(enc.encode("ZMSK"));const mv=new DataView(mask.buffer);
    mv.setUint16(4,1,true);mv.setUint16(6,2,true);mv.setUint32(8,2,true);mv.setUint32(12,2,true);
    let off=0,idx=16,data=32;
    for(const part of packed){mv.setUint32(idx,off,true);mv.setUint32(idx+4,part.length,true);
        mask.set(part,data);off+=part.length;idx+=8;data+=part.length;}
    const mp4=new Uint8Array([0,0,0,8,102,116,121,112,0,0,0,0,0,0,0,0]),clips=[],parts=[];
    const config={codec:"avc1.64001f",codedWidth:2,codedHeight:2,description:[1,100,0,31,255,225,0]};
    const table={nativeStart:0,samples:[
        {ptsUs:0,durationUs:33333,offset:0,size:8,key:true},
        {ptsUs:33333,durationUs:33333,offset:8,size:8,key:true}
    ]};
    const clock={nativeStart:0,scale:1,rate:30,durationUs:66667,slotToPicture:[0,1]};
    let cursor=0;
    for(const id of HRLD_IDS){
        clips.push({id,width:2,height:2,frames:2,clock,video:{codec:"h264",offset:cursor,bytes:mp4.length,sha256:hash(mp4),config,table}});
        parts.push(mp4);cursor+=mp4.length;
        clips.at(-1).mask={format:"ZMSK",version:1,offset:cursor,bytes:mask.length,sha256:hash(mask)};
        parts.push(mask);cursor+=mask.length;
    }
    const payload=new Uint8Array(cursor);let p=0;
    for(const part of parts){payload.set(part,p);p+=part.length;}
    const header=enc.encode(JSON.stringify({schema:1,scope:"STANDALONE_HRLD_ENVOYS",clock:"DENSE_PICTURE",payloadBytes:payload.length,clips}));
    const prefix=new Uint8Array(12);prefix.set(enc.encode("C2HRLD1\n"));new DataView(prefix.buffer).setUint32(8,header.length,true);
    const blob=new Blob([prefix,header,payload]),bytes=new Uint8Array(await blob.arrayBuffer()),pin={sha:hash(bytes),size:bytes.length};
    const file={verifiedLocalSha:pin.sha,size:pin.size,slice:(x,y)=>blob.slice(x,y)};
    const dir=await readHrldDirectory(file,pin,{subtle:webcrypto.subtle,supported:async()=>({supported:true})}),clip=await dir.load("HRLDAME");
    assert.deepEqual(clip.payload,mp4);assert.equal(clip.frames,2);assert.deepEqual(clip.masks[0],a);assert.deepEqual(clip.masks[1],b);
    assert.equal(await dir.load("HRLDXXX"),null);dir.dispose();await assert.rejects(dir.load("HRLDAME"),/HRLD_DISPOSED/);
    const bad=mask.slice();bad[16]=1;
    await assert.rejects(decodeHrldZmsk(bad,{width:2,height:2,frames:2}),/HRLD_ZMSK_INDEX/);
}
if(process.argv[2]){
    const bytes=new Uint8Array(await readFile(process.argv[2])),sha=hash(bytes),blob=new Blob([bytes]);
    const dir=await readHrldDirectory({verifiedLocalSha:sha,size:bytes.length,slice:(a,b)=>blob.slice(a,b)},
        {sha,size:bytes.length},{subtle:webcrypto.subtle,supported:async()=>({supported:true})});
    let frames=0;
    for(const id of HRLD_IDS){const clip=await dir.load(id);assert.ok(clip);assert.equal(clip.masks.length,clip.frames);frames+=clip.frames;}
    dir.dispose();console.log("CIV2_T027_HRLD_REAL_PACKAGE=PASS clips="+HRLD_IDS.length+" frames="+frames);
}
console.log("CIV2_T027_HRLD_BROWSER_PARSER=PASS");
