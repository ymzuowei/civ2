// Standalone playback, not an original AVI decoder. A trusted range provider
// binds each input to an immutable pack pin; each selected payload is hashed.
import {planCouncilSeek} from './council_frame_provider.js';
import {createCouncilRange} from './council_range_provider.js';
import {STANDALONE_LOCAL_PACK} from './council_local_pair.js';
const MAX=128*1024*1024,HEADER=32*1024*1024;
const sha=s=>typeof s==='string'&&/^[a-f0-9]{64}$/.test(s);
const int=(n,a,b)=>Number.isSafeInteger(n)&&n>=a&&n<=b;
const check=(v,code)=>{if(!v)throw Error(code);};
const idOK=id=>/^(?:COUNCIL[012]|ANARCHY[012]|WONDER(?:0[0-9]|1[0-9]|2[0-7])|LAUNCH|WINWIN)$/.test(id);
const LEGACY_FALLBACK_IDS=new Set(['WONDER03','WONDER12','WONDER26']);
async function read(file,start,bytes,onProgress=null){
    check(int(start,0,file.size-1)&&int(bytes,1,Math.min(MAX,file.size-start)),'MODERN_RANGE');
    const data=new Uint8Array(await file.slice(start,start+bytes).arrayBuffer(onProgress));
    check(data.length===bytes,'MODERN_LENGTH');return data;
}
async function verified(file,start,a,subtle,onProgress=null){
    const data=await read(file,start,a.bytes,onProgress);
    const digest=Array.from(new Uint8Array(await subtle.digest('SHA-256',data)),b=>b.toString(16).padStart(2,'0')).join('');
    check(digest===a.sha256,'MODERN_DIGEST');return data;
}
export async function readIndependentDirectory(video,companion,pin,{subtle=globalThis.crypto?.subtle,videoPin=STANDALONE_LOCAL_PACK}={}){
    const videoSha=video?.verifiedMediaSha??video?.verifiedLocalSha;
    const companionSha=companion?.verifiedMediaSha??companion?.verifiedLocalSha;
    check(subtle&&videoPin&&videoSha===videoPin.sha&&video.size===videoPin.size&&
        sha(pin?.sha)&&companionSha===pin.sha&&companion.size===pin.size&&
        int(pin.size,13,12+HEADER+512*1024*1024),'MODERN_PACK_PIN');
    const p=await read(companion,0,12);
    check(new TextDecoder().decode(p.subarray(0,8))==='CIV2A01\n','MODERN_MAGIC');
    const n=new DataView(p.buffer).getUint32(8,true);
    check(int(n,1,HEADER)&&12+n<=companion.size,'MODERN_HEADER');
    const head=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(await read(companion,12,n)));
    check(head.schema===1&&head.scope==='STANDALONE_NATIVE_EVENTS'&&
        head.videoPack?.sha256===videoPin.sha&&head.videoPack.bytes===video.size&&
        Array.isArray(head.clips)&&int(head.clips.length,1,36),'MODERN_DIRECTORY');
    const rows=new Map();let audioEnd=0,videoEnd=0;
    for(const row of head.clips){
        const {id,video:v,clock:c,audio:a}=row;
        check(typeof id==='string'&&idOK(id)&&!rows.has(id)&&sha(v?.sha256)&&
            int(v.offset,videoEnd,video.size-1)&&int(v.bytes,1,Math.min(MAX,video.size-v.offset)),'MODERN_VIDEO');
        videoEnd=v.offset+v.bytes;
        const cfg=v.config,table=v.table;
        check(/^avc1\.[0-9a-fA-F]{6}$/.test(cfg?.codec)&&int(cfg.codedWidth,1,1024)&&int(cfg.codedHeight,1,768)&&
            Array.isArray(cfg.description)&&int(cfg.description.length,7,65536)&&cfg.description.every(x=>int(x,0,255))&&
            table?.nativeStart===0&&Array.isArray(table.samples)&&int(table.samples.length,1,36000),'MODERN_INDEX');
        check(c?.nativeStart===0&&int(c.scale,1,1e9)&&int(c.rate,c.scale,1e9)&&c.rate/c.scale<=120&&
            Array.isArray(c.slotToPicture)&&int(c.slotToPicture.length,1,36000)&&c.slotToPicture[0]===0,'MODERN_CLOCK');
        let picture=0;
        for(const slot of c.slotToPicture)if(slot!==null)check(slot===picture++,'MODERN_SLOT');
        check(picture===table.samples.length&&int(c.durationUs,1,600000000)&&
            Math.abs(c.durationUs-c.slotToPicture.length*c.scale/c.rate*1e6)<=1,'MODERN_DURATION');
        planCouncilSeek(table,0,v.bytes);
        planCouncilSeek(table,picture-1,v.bytes);
        const tick=c.scale/c.rate*1e6;
        for(let i=0;i<picture;i++)check(Math.abs(table.samples[i].ptsUs-i*tick)<=1000&&
            Math.abs(table.samples[i].durationUs-tick)<=1000,'MODERN_DENSE_CLOCK');
        if(a?.mode==='pcm'){
            check([1,2].includes(a.channels)&&[8,16].includes(a.bits)&&int(a.sampleRate,4000,48000)&&
                int(a.scale,1,0xffffffff)&&int(a.rate,1,0xffffffff)&&a.rate/a.scale===a.sampleRate&&
                int(a.frames,1,600*a.sampleRate)&&a.bytes===a.frames*a.channels*a.bits/8&&
                int(a.bytes,1,MAX)&&a.offset===audioEnd&&sha(a.sha256)&&12+n+audioEnd+a.bytes<=companion.size,'MODERN_PCM');
            audioEnd+=a.bytes;
        }else check(a?.mode==='verified-silent'&&Object.keys(a).length===1,'MODERN_AUDIO');
        rows.set(id,row);
    }
    check(12+n+audioEnd===companion.size,'MODERN_PAYLOAD_LENGTH');
    const audioCache=new Map(),audioPending=new Map(),audioInFlightBytes=new Map(),headerBytes=12+n;
    let audioLoadedBytes=0,progressListener=null,prefetchStarted=0;
    const report=(loaded,state='downloading')=>progressListener?.({
        loaded,total:companion.size,
        elapsedMs:prefetchStarted?Math.max(0,performance.now()-prefetchStarted):0,state
    });
    const transferred=()=>headerBytes+audioLoadedBytes+[...audioInFlightBytes.values()].reduce((sum,n)=>sum+n,0);
    async function loadAudio(row){
        const a=row.audio;
        if(a.mode!=='pcm')return null;
        if(audioCache.has(row.id))return audioCache.get(row.id);
        if(audioPending.has(row.id))return audioPending.get(row.id);
        const task=verified(companion,headerBytes+a.offset,a,subtle,(received)=>{
            audioInFlightBytes.set(row.id,received);
            report(Math.min(companion.size,transferred()));
        }).then(data=>{
            audioInFlightBytes.delete(row.id);audioCache.set(row.id,data);audioLoadedBytes+=a.bytes;
            report(Math.min(companion.size,transferred()));
            return data;
        }).finally(()=>{audioInFlightBytes.delete(row.id);audioPending.delete(row.id);});
        audioPending.set(row.id,task);
        return task;
    }
    return {
        async load(id){
            const row=rows.get(id);if(!row)return null;
            const v=row.video,a=row.audio;
            const [payload,pcm]=await Promise.all([
                verified(video,v.offset,v,subtle),loadAudio(row)
            ]);
            const config={...v.config,description:new Uint8Array(v.config.description)};
            check((await VideoDecoder.isConfigSupported(config)).supported,'MODERN_DECODER');
            return {payload,pcm,config,table:v.table,clock:row.clock,audio:a};
        },
        async prefetchAudio(onProgress){
            progressListener=typeof onProgress==='function'?onProgress:null;
            prefetchStarted=performance.now();
            report(headerBytes);
            let failed=0;
            for(const row of rows.values()){
                if(row.audio.mode!=='pcm')continue;
                try{await loadAudio(row);}
                catch{failed++;}
            }
            report(failed?Math.min(companion.size,headerBytes+audioLoadedBytes):companion.size,
                failed?'failed':'complete');
            return {failed,loaded:Math.min(companion.size,headerBytes+audioLoadedBytes),total:companion.size};
        },
        dispose(){progressListener=null;audioCache.clear();audioPending.clear();rows.clear();video.dispose?.();companion.dispose?.();}
    };
}
// One selected clip. Reuse an existing bounded GOP decoder between sequential
// requests, restart on backward seek, preserve null slots and repeated draws.
export function createIndependentPlayer(directory,{makeRange=createCouncilRange,makeCanvas=()=>document.createElement('canvas'),onError=null}={}){
    let clip=null,range=null,canvas=null,ctx=null,last=-1,epoch=0,busy=false;
    const close=()=>{epoch++;range?.close();range=null;clip=null;last=-1;
        if(canvas){canvas.width=0;canvas.height=0;}canvas=ctx=null;};
    return {
        async open(id){
            close();const token=epoch;
            try{
                const c=await directory.load(id);
                if(token!==epoch)return false;
                if(!c)return LEGACY_FALLBACK_IDS.has(id)?null:false;
                canvas=makeCanvas();canvas.width=c.config.codedWidth;canvas.height=c.config.codedHeight;
                ctx=canvas.getContext('2d',{willReadFrequently:true});check(ctx,'MODERN_CANVAS');
                clip=c;const a=c.audio;
                return [canvas.width,canvas.height,c.clock.scale,c.clock.rate,c.clock.slotToPicture.length,
                    ...(a.mode==='pcm'?[a.channels,a.sampleRate,a.bits,a.scale,a.rate,a.frames,a.bytes]:[0,0,0,0,0,0,0])];
            }catch(error){if(token===epoch){try{onError?.(id,error);}catch{}close();}return false;}
        },
        audio(offset,dst){
            if(!clip?.pcm||!int(offset,0,clip.pcm.length)||dst.length>clip.pcm.length-offset)return false;
            dst.set(clip.pcm.subarray(offset,offset+dst.length));return true;
        },
        async frame(frame){
            if(!clip||busy||!int(frame,0,clip.clock.slotToPicture.length-1))return null;
            const pic=clip.clock.slotToPicture[frame];if(pic===null)return {empty:true};
            const token=epoch;busy=true;
            try{
                if(pic!==last){
                    if(!range||pic<last){range?.close();range=makeRange({...clip,first:pic,last:clip.table.samples.length-1});}
                    await range.present(pic,f=>{if(token!==epoch)throw Error('MODERN_CLOSED');ctx.drawImage(f,0,0);});
                    if(token!==epoch)return null;
                    last=pic;
                }
                return {rgba:ctx.getImageData(0,0,canvas.width,canvas.height).data};
            }catch{if(token===epoch)close();return null;}finally{busy=false;}
        },
        prefetchAudio(onProgress){return directory.prefetchAudio(onProgress);},
        close,dispose(){close();directory.dispose();}
    };
}
