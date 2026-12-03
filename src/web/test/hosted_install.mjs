import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {installHostedFirst,validateHostedManifest,hostedPin} from '../hosted_install.js';
const digest=async b=>createHash('sha256').update(b).digest('hex');
const bytes=new Uint8Array([1,2,3]),hash=await digest(bytes);
const file=path=>({path,bytes:3,sha256:hash,rights:'licensed-authorized'});
const manifest={schema:1,scope:'AUTHORIZED_GAME_INSTALL_ONLY',release:'a'.repeat(64),files:[file('Civ2Art.dll'),file('RULES.TXT')]};
const raw=new TextEncoder().encode(JSON.stringify(manifest)),pin=await digest(raw);
let commits=0,calls=0,corrupt=false,occupied=false;
const store={count:async()=>occupied?1:0,getMeta:async()=>undefined,installHostedEmpty:async(rows,game)=>{commits++;assert.equal(rows.length,2);assert.equal(game.hostedRelease,manifest.release);}};
const fetcher=async(url,opts)=>{calls++;assert.equal(opts.redirect,'error');assert.equal(opts.credentials,'same-origin');
 const b=url.endsWith('manifest.json')?raw:corrupt?new Uint8Array([9,9,9]):bytes;
 return new Response(b,{headers:{'Content-Length':String(b.length)}});};
const args={pin,store,origin:'https://example.test',fetcher,digest,verifyGame:()=>true};
assert.equal(hostedPin({querySelectorAll:()=>[]}),null);
assert.equal(hostedPin({querySelectorAll:()=>[{content:pin}]}),pin);
assert.throws(()=>hostedPin({querySelectorAll:()=>[{content:'bad'}]}));
assert.equal((await installHostedFirst(args)).files,2);assert.equal(commits,1);
for(const p of ['../x','a/../x','C:/x','a\\b','NUL.txt','a.SAV','a.zip','a/','a.']){
 assert.throws(()=>validateHostedManifest({...manifest,files:[...manifest.files,file(p)]}));}
assert.throws(()=>validateHostedManifest({...manifest,files:[...manifest.files,file('rules.txt')]}));
assert.throws(()=>validateHostedManifest({...manifest,files:[...manifest.files,{...file('x'),rights:'unknown'}]}));
corrupt=true;await assert.rejects(()=>installHostedFirst(args),/FILE_DIGEST/);assert.equal(commits,1);
await assert.rejects(()=>installHostedFirst({...args,pin:'b'.repeat(64)}),/MANIFEST_DIGEST/);
await assert.rejects(()=>installHostedFirst({...args,origin:'http://example.test'}),/HTTPS/);
occupied=true;const before=calls;await assert.rejects(()=>installHostedFirst(args),/EXISTING_GAME/);assert.equal(calls,before);
console.log('CIV2_HOSTED_INSTALL_SOURCE=PASS');
