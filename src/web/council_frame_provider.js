// T025 isolated Council random-access decoder seam. No game integration.
// Input MUST come from a separately verified no-B-frame AVC MP4 demuxer,
// with exact original frame mapping, codec config and source/derived identity.
// This module does not authenticate a manifest, demux MP4 or change audio.
const MAX_FRAMES = 100000, MAX_PREROLL_US = 1000000;
const MAX_PACKETS = 120, MAX_BYTES = 4 * 1024 * 1024;
const integer = (v,min,max) => Number.isSafeInteger(v) && v >= min && v <= max;
function check(ok, reason) { if (!ok) throw new RangeError(reason); }

export function planCouncilSeek(table, nativeFrame, payloadLength) {
    check(table && integer(table.nativeStart,0,0x7fffffff) &&
        Array.isArray(table.samples) && integer(table.samples.length,1,MAX_FRAMES) &&
        integer(payloadLength,1,128*1024*1024), "TABLE_SHAPE");
    const index = nativeFrame - table.nativeStart;
    check(integer(nativeFrame,0,0x7fffffff) && integer(index,0,table.samples.length-1), "FRAME_RANGE");
    let key = -1, prevEnd = 0, prevByteEnd = 0;
    for (let i=0;i<table.samples.length;i++) {
        const p=table.samples[i];
        check(p && integer(p.ptsUs,0,3600000000) && integer(p.durationUs,1,1000000) &&
            integer(p.offset,0,payloadLength-1) && integer(p.size,1,payloadLength-p.offset) &&
            typeof p.key==="boolean", "SAMPLE_SHAPE");
        // This narrow candidate accepts ordered, non-overlapping no-B samples.
        // Source parity and original stream start remain separate verification.
        check((i===0 ? p.key && p.ptsUs===0 : Math.abs(p.ptsUs-prevEnd)<=1000 &&
            p.ptsUs>table.samples[i-1].ptsUs) && p.offset>=prevByteEnd, "SAMPLE_ORDER");
        prevEnd=p.ptsUs+p.durationUs; prevByteEnd=p.offset+p.size;
        if (i<=index && p.key) key=i;
    }
    check(key>=0 && index-key+1<=MAX_PACKETS &&
        table.samples[index].ptsUs-table.samples[key].ptsUs<=MAX_PREROLL_US,"SEEK_PREROLL");
    const packets=table.samples.slice(key,index+1);
    check(packets.reduce((n,p)=>n+p.size,0)<=MAX_BYTES,"SEEK_BYTES");
    return {index,key,targetUs:table.samples[index].ptsUs,packets};
}

export async function decodeCouncilFrame({table, nativeFrame, payload, config, api=globalThis,
    timeoutMs=5000}) {
    check(payload instanceof Uint8Array && config &&
        /^avc1\.[0-9a-fA-F]{6}$/.test(config.codec) &&
        integer(config.codedWidth,1,1024) && integer(config.codedHeight,1,768) &&
        config.description instanceof Uint8Array && integer(config.description.byteLength,1,65536) &&
        integer(timeoutMs,1,10000), "DECODER_INPUT");
    const plan=planCouncilSeek(table,nativeFrame,payload.byteLength);
    if (typeof api.VideoDecoder!=="function" || typeof api.EncodedVideoChunk!=="function")
        throw new Error("WEBCODECS_UNAVAILABLE");
    let decoder, timer, selected=null, finished=false, rejectFailure;
    const failure=new Promise((_,reject)=>{rejectFailure=reject;});
    // Install rejection handling before configure/decode, including synchronous errors.
    failure.catch(()=>{});
    try {
        decoder=new api.VideoDecoder({
            output(frame) {
                if (finished || frame.timestamp!==plan.targetUs) { frame.close(); return; }
                if (selected) {
                    frame.close(); rejectFailure(new Error("DUPLICATE_TARGET_FRAME")); return;
                }
                selected=frame;
            },
            error() { rejectFailure(new Error("DECODER_ERROR")); }
        });
        decoder.configure({codec:config.codec,codedWidth:config.codedWidth,
            codedHeight:config.codedHeight,description:config.description,
            optimizeForLatency:true,hardwareAcceleration:"no-preference"});
        for (const p of plan.packets) {
            decoder.decode(new api.EncodedVideoChunk({type:p.key?"key":"delta",
                timestamp:p.ptsUs,duration:p.durationUs,
                data:payload.subarray(p.offset,p.offset+p.size)}));
        }
        const deadline=new Promise((_,reject)=>{
            timer=setTimeout(()=>reject(new Error("DECODE_TIMEOUT")),timeoutMs);
        });
        await Promise.race([failure,deadline,decoder.flush()]);
        // A decoder may have reported an error before a resolved flush.
        check(selected && selected.timestamp===plan.targetUs,"TARGET_FRAME_MISSING");
        const result=selected; selected=null;
        return result; // caller owns exactly one VideoFrame and MUST close it
    } finally {
        finished=true; clearTimeout(timer);
        if (selected) selected.close();
        if (decoder && decoder.state!=="closed") decoder.close();
    }
}


// Sparse extra pairs have a distinct version; original slots are not AVC
// timestamps. Verify against the actual AVI bytes before activating a pair.
export function validateSparseSlots(m,table){
    const int=(v,min,max)=>Number.isSafeInteger(v)&&v>=min&&v<=max;
    check(m?.schema===1&&m.nativeStart===0&&table?.nativeStart===0&&
        int(m.nativeSlotCount,1,36000)&&int(m.pictureCount,1,m.nativeSlotCount)&&
        int(m.nativeScale,1,1e9)&&int(m.nativeRate,m.nativeScale,1e9)&&
        Array.isArray(m.slotToPicture)&&m.slotToPicture.length===m.nativeSlotCount&&
        Array.isArray(table.samples)&&table.samples.length===m.pictureCount,"SPARSE_SHAPE");
    const starts=new Array(m.pictureCount);
    let next=0;
    for(let nativeSlot=0;nativeSlot<m.nativeSlotCount;nativeSlot++){
        const picture=m.slotToPicture[nativeSlot];
        if(picture!==null){
            check(picture===next,"SPARSE_ORDER");
            starts[picture]=nativeSlot;
            next++;
        }
    }
    check(next===m.pictureCount&&m.slotToPicture[0]===0,
        "SPARSE_COUNT");
    const tick=m.nativeScale/m.nativeRate*1e6;
    for(let i=0;i<table.samples.length;i++){
        const p=table.samples[i];
        const expectedPts=starts[i]*tick;
        const nextNativeSlot=i+1<table.samples.length?starts[i+1]:m.nativeSlotCount;
        const expectedDuration=(nextNativeSlot-starts[i])*tick;
        check(Math.abs(p.ptsUs-expectedPts)<=1000&&
            Math.abs(p.durationUs-expectedDuration)<=1000,"SPARSE_NATIVE_CLOCK");
    }
    return Object.freeze({...m,slotToPicture:Object.freeze(m.slotToPicture.slice())});
}

export function densePictureTable(m,table){
    const tick=m.nativeScale/m.nativeRate*1e6;
    const duration=Math.round(tick);
    check(m&&m.nativeStart===0&&m.nativeSlotCount===m.slotToPicture?.length&&
        table?.nativeStart===0&&Array.isArray(table.samples)&&table.samples.length===m.pictureCount&&
        tick>=1000000/120&&tick<=1000000&&Number.isSafeInteger(duration)&&duration>=1&&duration<=1000000,
        "SPARSE_DENSE_TABLE_SHAPE");
    const samples=table.samples.map((p,i)=>Object.freeze({...p,
        ptsUs:Math.round(i*tick),durationUs:duration}));
    check(samples[0]?.key===true&&samples[0].ptsUs===0,"SPARSE_DENSE_TABLE_FIRST_KEY");
    return Object.freeze({...table,samples:Object.freeze(samples)});
}

export function sparseSourceMatches(source,m){
    try{
        check(source instanceof Uint8Array&&source.length>=12&&source.length<=128*1024*1024,"SPARSE_SOURCE");
        const dv=new DataView(source.buffer,source.byteOffset,source.byteLength);
        const tag=p=>String.fromCharCode(...source.subarray(p,p+4));
        const u=p=>dv.getUint32(p,true);
        check(tag(0)==="RIFF"&&tag(8)==="AVI "&&u(4)+8===source.length,"SPARSE_RIFF");
        let visits=0,movis=0,vid=-1,headers=[],chunks=[];
        function walk(lo,hi,depth=0,movi=false,stream=-1){
            check(depth<=12,"SPARSE_DEPTH");
            for(let p=lo;p<hi;){
                check(++visits<=200000&&p+8<=hi,"SPARSE_CHUNK");
                const t=tag(p),n=u(p+4),body=p+8,end=body+n,next=end+(n&1);
                check(next<=hi,"SPARSE_CHUNK");
                if(t==="LIST"){
                    check(n>=4,"SPARSE_LIST");const kind=tag(body);
                    let s=stream;
                    if(kind==="strl"){
                        check(!movi&&stream<0&&headers.length<4,"SPARSE_STRL");
                        s=headers.length;headers.push(null);
                    }
                    if(kind==="movi"){check(!movi&&stream<0,"SPARSE_MOVI");movis++;}
                    if(movi)check(kind==="rec ","SPARSE_MOVI_LIST");
                    walk(body+4,end,depth+1,movi||kind==="movi",s);
                }else if(t==="strh"){
                    check(!movi&&stream>=0&&n>=56&&headers[stream]===null,"SPARSE_STRH");
                    headers[stream]=body;
                }else if(movi&&t!=="JUNK"){
                    check(/^[0-9]{2}/.test(t),"SPARSE_TAG");
                    chunks.push([Number(t.slice(0,2)),t.slice(2),n]);
                }
                p=next;
            }
        }
        walk(12,source.length);
        check(movis===1&&headers.length&&headers.every(p=>p!==null),"SPARSE_LAYOUT");
        for(let i=0;i<headers.length;i++)if(tag(headers[i])==="vids"){check(vid<0,"SPARSE_VIDEO");vid=i;}
        check(vid>=0,"SPARSE_VIDEO");const h=headers[vid];
        const scale=u(h+20),rate=u(h+24);
        check(scale>0&&rate>0&&u(h+28)===0&&u(h+32)===m.nativeSlotCount&&u(h+44)===0&&
            BigInt(scale)*BigInt(m.nativeRate)===BigInt(rate)*BigInt(m.nativeScale),"SPARSE_NATIVE_CLOCK");
        let slot=0,picture=0;
        for(const [s,t,n] of chunks){
            check(s>=0&&s<headers.length,"SPARSE_STREAM");
            if(s!==vid)continue;
            check((t==="dc"||t==="db")&&slot<m.nativeSlotCount&&m.slotToPicture[slot]===(n?picture++:null),"SPARSE_SOURCE_MAP");
            slot++;
        }
        return slot===m.nativeSlotCount&&picture===m.pictureCount;
    }catch(_){return false;}
}
