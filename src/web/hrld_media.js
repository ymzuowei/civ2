// Isolated HRLD package reader. Does not alter CIV2A01 or V3/V4 media paths.
import {planCouncilSeek} from './council_frame_provider.js';
const MAX_PACK=512*1024*1024,MAX_VIDEO=128*1024*1024,MAX_MASK=64*1024*1024,MAX_HEADER=32*1024*1024;
const ok=(v,c)=>{if(!v)throw Error(c);};
const integer=(n,a,b)=>Number.isSafeInteger(n)&&n>=a&&n<=b;
const digest=s=>typeof s==="string"&&/^[a-f0-9]{64}$/.test(s);
export const HRLD_IDS=Object.freeze(["HRLDAME","HRLDAZT","HRLDBAB","HRLDCAR","HRLDCEL","HRLDCHI","HRLDEGY","HRLDENG","HRLDFRE","HRLDGER","HRLDGRE","HRLDIND","HRLDJAP","HRLDMON","HRLDPER","HRLDROM","HRLDRUS","HRLDSIO","HRLDSPA","HRLDVIK","HRLDZUL"]);
const ID_SET=new Set(HRLD_IDS);
async function read(file,start,size){
    ok(integer(start,0,file.size-1)&&integer(size,1,Math.min(MAX_PACK,file.size-start)),"HRLD_RANGE");
    const bytes=new Uint8Array(await file.slice(start,start+size).arrayBuffer());
    ok(bytes.length===size,"HRLD_LENGTH");return bytes;
}
async function verified(file,start,entry,subtle){
    const bytes=await read(file,start,entry.bytes);
    const hash=Array.from(new Uint8Array(await subtle.digest("SHA-256",bytes)),b=>b.toString(16).padStart(2,"0")).join("");
    ok(hash===entry.sha256,"HRLD_DIGEST");return bytes;
}
async function inflate(bytes){
    ok(typeof DecompressionStream==="function","HRLD_DEFLATE_UNAVAILABLE");
    try{return new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream("deflate"))).arrayBuffer());}
    catch{throw Error("HRLD_DEFLATE");}
}
export async function decodeHrldZmsk(bytes,{width,height,frames},decompress=inflate){
    ok(bytes.length>=16,"HRLD_ZMSK_HEADER");
    const v=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
    ok(new TextDecoder().decode(bytes.subarray(0,4))==="ZMSK"&&v.getUint16(4,true)===1&&
        v.getUint16(6,true)===width&&v.getUint32(8,true)===height&&v.getUint32(12,true)===frames,
        "HRLD_ZMSK_HEADER");
    const base=16+frames*8,pixels=width*height;
    ok(Number.isSafeInteger(base)&&base<=bytes.length,"HRLD_ZMSK_INDEX");
    let cursor=0;const masks=[];
    for(let i=0;i<frames;i++){
        const offset=v.getUint32(16+i*8,true),length=v.getUint32(20+i*8,true);
        ok(offset===cursor&&integer(length,1,bytes.length-base-offset),"HRLD_ZMSK_INDEX");
        cursor+=length;
        const mask=await decompress(bytes.subarray(base+offset,base+offset+length));
        ok(mask.length===pixels,"HRLD_ZMSK_FRAME_LENGTH");
        for(const value of mask)ok(value===0||value===1,"HRLD_ZMSK_PIXEL");
        masks.push(mask);
    }
    ok(base+cursor===bytes.length,"HRLD_ZMSK_TRAILING");return masks;
}
export async function readHrldDirectory(file,pin,{subtle=globalThis.crypto?.subtle,decompress=inflate,
    supported=c=>VideoDecoder.isConfigSupported(c)}={}){
    const pinned=file?.verifiedMediaSha??file?.verifiedLocalSha;
    ok(subtle&&file&&digest(pin?.sha)&&pinned===pin.sha&&file.size===pin.size&&
        integer(pin.size,13,MAX_PACK),"HRLD_PACK_PIN");
    const prefix=await read(file,0,12);
    ok(new TextDecoder().decode(prefix.subarray(0,8))==="C2HRLD1\n","HRLD_MAGIC");
    const headerBytes=new DataView(prefix.buffer,prefix.byteOffset,prefix.byteLength).getUint32(8,true);
    ok(integer(headerBytes,1,MAX_HEADER)&&12+headerBytes<file.size,"HRLD_HEADER");
    let head;
    try{head=JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(await read(file,12,headerBytes)));}
    catch{throw Error("HRLD_HEADER_JSON");}
    ok(head?.schema===1&&head.scope==="STANDALONE_HRLD_ENVOYS"&&head.clock==="DENSE_PICTURE"&&
        Array.isArray(head.clips)&&head.clips.length===HRLD_IDS.length&&
        integer(head.payloadBytes,1,MAX_PACK)&&12+headerBytes+head.payloadBytes===file.size,"HRLD_DIRECTORY");
    const rows=new Map();let cursor=0;
    for(const row of head.clips){
        const v=row?.video,m=row?.mask;
        const cfg=v?.config,table=v?.table,clock=row?.clock;
        ok(ID_SET.has(row?.id)&&!rows.has(row.id)&&integer(row.width,1,1024)&&
            integer(row.height,1,768)&&integer(row.frames,1,360)&&row.width*row.height*row.frames<=32*1024*1024&&
            v?.codec==="h264"&&v.offset===cursor&&integer(v.bytes,8,Math.min(MAX_VIDEO,head.payloadBytes-cursor))&&
            digest(v.sha256)&&/^avc1\.[0-9a-fA-F]{6}$/.test(cfg?.codec)&&
            cfg.codedWidth===row.width&&cfg.codedHeight===row.height&&Array.isArray(cfg.description)&&
            integer(cfg.description.length,7,65536)&&cfg.description.every(x=>integer(x,0,255))&&
            table?.nativeStart===0&&Array.isArray(table.samples)&&table.samples.length===row.frames&&
            clock?.nativeStart===0&&integer(clock.scale,1,1e9)&&integer(clock.rate,clock.scale,1e9)&&
            Array.isArray(clock.slotToPicture)&&clock.slotToPicture.length===row.frames&&
            clock.slotToPicture.every((x,i)=>x===i)&&integer(clock.durationUs,1,600000000),
            "HRLD_VIDEO_DIRECTORY");
        const tick=clock.scale/clock.rate*1e6;
        for(let i=0;i<table.samples.length;i++){
            const sample=table.samples[i];
            ok(Math.abs(sample.ptsUs-i*tick)<=1000&&Math.abs(sample.durationUs-tick)<=1000,
                "HRLD_DENSE_CLOCK");
        }
        planCouncilSeek(table,0,v.bytes);planCouncilSeek(table,row.frames-1,v.bytes);
        cursor+=v.bytes;
        ok(m?.format==="ZMSK"&&m.version===1&&m.offset===cursor&&
            integer(m.bytes,16+row.frames*8,Math.min(MAX_MASK,head.payloadBytes-cursor))&&
            digest(m.sha256),"HRLD_MASK_DIRECTORY");
        cursor+=m.bytes;rows.set(row.id,row);
    }
    ok(cursor===head.payloadBytes&&HRLD_IDS.every(id=>rows.has(id)),"HRLD_PAYLOAD_LAYOUT");
    let disposed=false;
    return {async load(id){
        ok(!disposed,"HRLD_DISPOSED");
        const row=rows.get(id);if(!row)return null;
        const base=12+headerBytes;
        const payload=await verified(file,base+row.video.offset,row.video,subtle);
        ok(new TextDecoder().decode(payload.subarray(4,8))==="ftyp","HRLD_MP4_CONTAINER");
        const maskBytes=await verified(file,base+row.mask.offset,row.mask,subtle);
        const masks=await decodeHrldZmsk(maskBytes,row,decompress);
        const config={...row.video.config,description:new Uint8Array(row.video.config.description)};
        const decoderSupport=await supported(config);
        ok(decoderSupport?.supported,"HRLD_DECODER_UNSUPPORTED");
        return {id,payload,masks,width:row.width,height:row.height,frames:row.frames,
            config,table:row.video.table,clock:row.clock,audio:{mode:"verified-silent"},
            videoCodec:"h264",maskFormat:"ZMSK"};
    },dispose(){disposed=true;rows.clear();file?.dispose?.();file=null;}};
}
