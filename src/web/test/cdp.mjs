// What the browser version's drivers share (smoke.mjs, player.mjs): a
// stored .zip of the game's folder, build/web served on a local port (and
// the replay harness's files at /__test/), Chrome's headless shell over the
// DevTools protocol (no other dependency).

import {createServer} from 'node:http';
import {createHash} from 'node:crypto';
import {spawn} from 'node:child_process';
import {readFileSync, writeFileSync, readdirSync, statSync, existsSync, createReadStream} from 'node:fs';
import {join, relative, extname, dirname} from 'node:path';
import {fileURLToPath} from 'node:url';

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
export const WEB = join(ROOT, 'build', 'web');
const CHROME = process.env.CHROME || join(ROOT, 'tools', 'toolchain', 'chrome-headless-shell', 'chrome-headless-shell');

// ---- a stored (uncompressed) .zip of the game's folder ----

const CRC = new Int32Array(256).map((_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++)
        c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c;
});
function crc32(b) {
    let c = -1;
    for (let i = 0; i < b.length; i++)
        c = CRC[(c ^ b[i]) & 0xff] ^ (c >>> 8);
    return (c ^ -1) >>> 0;
}
export function zipFolder(dir, out) {
    const parts = [], central = [];
    let at = 0;
    const walk = (d) => {
        for (const name of readdirSync(d).sort()) {
            const p = join(d, name);
            if (statSync(p).isDirectory())
                walk(p);
            else {
                const data = readFileSync(p), fname = Buffer.from('Civ2/' + relative(dir, p).split('\\').join('/'));
                const crc = crc32(data);
                const h = Buffer.alloc(30);
                h.writeUInt32LE(0x04034b50, 0); h.writeUInt16LE(10, 4); h.writeUInt32LE(crc, 14);
                h.writeUInt32LE(data.length, 18); h.writeUInt32LE(data.length, 22); h.writeUInt16LE(fname.length, 26);
                const c = Buffer.alloc(46);
                c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(20, 4); c.writeUInt16LE(10, 6); c.writeUInt32LE(crc, 16);
                c.writeUInt32LE(data.length, 20); c.writeUInt32LE(data.length, 24); c.writeUInt16LE(fname.length, 28);
                c.writeUInt32LE(at, 42);
                parts.push(h, fname, data);
                central.push(c, fname);
                at += 30 + fname.length + data.length;
            }
        }
    };
    walk(dir);
    const cd = Buffer.concat(central), n = central.length / 2;
    const e = Buffer.alloc(22);
    e.writeUInt32LE(0x06054b50, 0); e.writeUInt16LE(n, 8); e.writeUInt16LE(n, 10);
    e.writeUInt32LE(cd.length, 12); e.writeUInt32LE(at, 16);
    writeFileSync(out, Buffer.concat([...parts, cd, e]));
    return n;
}

async function sha256File(path) {
    return new Promise((resolve, reject) => {
        const hash = createHash('sha256');
        createReadStream(path).on('data', chunk => hash.update(chunk))
            .on('error', reject).on('end', () => resolve(hash.digest('hex')));
    });
}

// ---- the site ----

const TYPES = {'.html': 'text/html', '.js': 'text/javascript', '.wasm': 'application/wasm', '.gz': 'application/gzip'};
// (opts.hd(): an atlas-hd.pack the site has as make web HD=1 gives it, at
// /hd/atlas-hd.pack with /hd/pack.json; null: none)
export function serve(opts = {}) {
    const server = createServer((req, res) => {
        const path = decodeURIComponent(new URL(req.url, 'http://x').pathname);
        const art = opts.hd ? opts.hd() : null;
        const media = path === '/__civ2_local_media/v3' ? opts.media?.v3 :
            path === '/__civ2_local_media/v4-audio' ? opts.media?.v4 : null;
        if (media) {
            if (req.headers['x-civ2-local-media'] !== '1' || !existsSync(media.path)) {
                res.writeHead(404).end();
                return;
            }
            const size = statSync(media.path).size;
            const headers = {'Content-Type':'application/octet-stream','Accept-Ranges':'bytes',
                'X-Civ2-Media-Schema':String(media.schema),'X-Civ2-Media-SHA256':media.sha};
            if (req.method === 'HEAD') {
                res.writeHead(200,{...headers,'Content-Length':size}).end();
                return;
            }
            const match = /^bytes=(\d+)-(\d+)$/.exec(req.headers.range || '');
            if (req.method !== 'GET' || !match) {
                if (opts.mediaStats && req.method === 'GET' && !match)
                    opts.mediaStats.fullGetRejected++;
                res.writeHead(416,{'Content-Range':`bytes */${size}`}).end();
                return;
            }
            const start = Number(match[1]), end = Number(match[2]);
            if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < 0 ||
                end < start || end >= size || end-start+1 > 64*1024*1024) {
                res.writeHead(416,{'Content-Range':`bytes */${size}`}).end();
                return;
            }
            const length = end-start+1;
            if (opts.mediaStats) {
                opts.mediaStats.requests++;
                opts.mediaStats.bytes += length;
            }
            res.writeHead(206,{...headers,'Content-Length':length,'Content-Range':`bytes ${start}-${end}/${size}`});
            createReadStream(media.path,{start,end}).pipe(res);
            return;
        }
        if (path.startsWith('/__civ2_local_media/')) {
            res.writeHead(404).end();
            return;
        }
        if (path.startsWith('/hd/')) {
            if (!art || !['/hd/pack.json', '/hd/atlas-hd.pack'].includes(path)) {
                res.writeHead(404).end();
            } else if (path === '/hd/pack.json') {
                res.writeHead(200, {'Content-Type': 'application/json'}).end(JSON.stringify({size: statSync(art).size}));
            } else {
                res.writeHead(200, {'Content-Type': 'application/octet-stream', 'Content-Length': statSync(art).size});
                createReadStream(art).pipe(res);
            }
            return;
        }
        // (a replay's files: /__test/NAME.txt, CIV2.DAT, CIV.INI from harness/)
        const base = path.startsWith('/__test/') ? join(ROOT, 'harness') : WEB;
        const rel = path.startsWith('/__test/') ? (path.endsWith('.txt') ? 'scripts/' : '') + path.slice(8) : path;
        const p = join(base, rel.replace(/\/$/, '/index.html'));
        if (!p.startsWith(base) || !existsSync(p) || statSync(p).isDirectory()) {
            res.writeHead(404).end();
            return;
        }
        res.writeHead(200, {'Content-Type': TYPES[extname(p)] || 'application/octet-stream'});
        res.end(readFileSync(p));
    });
    const ready = opts.media ? Promise.all([
        sha256File(opts.media.v3.path), sha256File(opts.media.v4.path)
    ]).then(([v3,v4]) => {
        if (v3 !== opts.media.v3.sha || v4 !== opts.media.v4.sha)
            throw new Error('T015 local media SHA-256 pin mismatch');
    }) : Promise.resolve();
    return ready.then(() => new Promise((resolve, reject) => {
        server.once('error', reject);
        server.listen(0, '127.0.0.1', () => resolve(server));
    }));
}

// ---- the browser, over the DevTools protocol ----

export async function browser(profile, size = [1280, 800]) {
    // Keep deterministic CI headless by default. An owner may opt into a real
    // desktop window for visual UAT on an interactive Windows session.
    const headful = process.env.CIV2_T015_HEADFUL === '1';
    const flags = ['--no-sandbox', '--remote-debugging-port=0',
                   '--user-data-dir=' + profile, '--window-size=' + size.join(','),
                   '--autoplay-policy=no-user-gesture-required'];
    if (!headful)
        flags.unshift('--headless', '--disable-gpu');
    const proc = spawn(CHROME, [...flags, 'about:blank'], {stdio: ['ignore', 'ignore', 'pipe']});
    const port = await new Promise((resolve, reject) => {
        let err = '';
        proc.stderr.on('data', (d) => {
            err += d;
            const m = /DevTools listening on ws:\/\/[^:]+:(\d+)\//.exec(err);
            if (m)
                resolve(+m[1]);
        });
        proc.on('exit', () => reject(new Error('the browser stopped: ' + err)));
    });
    const pages = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
    const ws = new WebSocket(pages.find((p) => p.type === 'page').webSocketDebuggerUrl);
    await new Promise((r) => ws.addEventListener('open', r));
    let id = 0;
    const waiting = new Map(), listeners = [];
    ws.addEventListener('message', (m) => {
        const msg = JSON.parse(m.data);
        if (msg.id && waiting.has(msg.id)) {
            const [resolve, reject] = waiting.get(msg.id);
            waiting.delete(msg.id);
            msg.error ? reject(new Error(msg.error.message)) : resolve(msg.result);
        } else if (msg.method)
            listeners.forEach((l) => l(msg));
    });
    const send = (method, params = {}) => new Promise((resolve, reject) => {
        waiting.set(++id, [resolve, reject]);
        ws.send(JSON.stringify({id, method, params}));
    });
    const exited = new Promise((r) => proc.on('exit', r));
    return {proc, send, on: (l) => listeners.push(l), close: async () => { ws.close(); proc.kill(); await exited; }};
}
