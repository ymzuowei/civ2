// The browser version's smoke test: build/web served on a local port, opened
// in Chrome's headless shell (driven over the DevTools protocol, no other
// dependency), given the player's game files as a .zip through the page's
// own file input (after a set-up from a made-up disc image: disc.mjs), then the game: the main menu (its OpenCiv2 Options), a new game with the default
// choices, its first turn, a save; the saves exported and imported again
// (from the set-up page, and while playing), the saved game loaded; first the set-up page in
// Esperanto (?lang=eo) and Chinese (?lang=zh-TW), and in English without ?lang (whatever the
// browser's language); the game started in Esperanto by ?lang=eo.  Screenshots in run/web-smoke (the game's
// images: never committed).
//
//   tools/toolchain/node/bin/node src/web/test/smoke.mjs [--replay NAME] [GAME_DIR]
// (GAME_DIR: $CIV2_GAME or ~/Civ2; tools/fetch-toolchain.sh browser fetches
// node and the browser; make web-test runs it)
//
// --replay NAME: instead, the replay harness/scripts/NAME.txt as the native
// suite runs it (tools/native-run.sh: virtual clock, the harness's CIV2.DAT
// and CIV.INI, seed 7), its screenshots, rand() trace and logs written to
// run/web-NAME, to compare with the original's recording (run/ref-NAME):
//   tools/dk python3 harness/compare.py run/ref-NAME run/web-NAME
// (after converting the .bmp screenshots to .png; make web-replay does both).
// The run's time measures the module's speed (no real waiting in a replay).

import {readFileSync, writeFileSync, mkdirSync, readdirSync, mkdtempSync, rmSync, existsSync} from 'node:fs';
import {join} from 'node:path';
import {homedir} from 'node:os';
import {ROOT, WEB, zipFolder, serve, browser} from './cdp.mjs';
import {unzip} from '../zip.js';
import {sampleDisc, makeImage, tone} from './disc.mjs';

const OUT = join(ROOT, 'run', 'web-smoke');
const argv = process.argv.slice(2);
const REPLAY = argv[0] === '--replay' ? argv.splice(0, 2)[1] : null;
const GAME = argv[0] || process.env.CIV2_GAME || join(homedir(), 'Civ2');
const T015_MEDIA_TEST = process.env.CIV2_T015_MEDIA_TEST === '1';
const T015_V3 = {sha:'b6b8433f94863fc4746e1d9c9fd6f0aec42e9e782c8fa6b7af2eb255cb377a40',
                 size:192025034,path:process.env.CIV2_T015_V3_PATH ||
                 'D:/DevCache/CIV2Web/MediaCache/Packs/T025-V3-Sparse-CRF20-v1/candidate.civ2media'};
const T015_V4 = {sha:'8a58d17e96e9f17ed634ded785959a99464f60a06a562bc8204f9be3862fda0f',
                 size:76313790,path:process.env.CIV2_T015_V4_PATH ||
                 'D:/DevCache/CIV2Web/MediaCache/Packs/T015-Independent-8a58d17e96e9f17ed634ded785959a99464f60a06a562bc8204f9be3862fda0/candidate.civ2audio'};
const T015_MEDIA_SERVER_STATS = {requests:0,bytes:0,fullGetRejected:0};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const log = (s) => console.log(`[${(performance.now() / 1000).toFixed(1)}s] ${s}`);

// The replay: its files and settings given to the page before the game
// starts (main.js: window.civ2Test), its output taken from the page's file
// system once the game has ended.
async function replay(send, evaluate, waitFor) {
    const out = T015_MEDIA_TEST && process.env.CIV2_T015_OUTPUT_DIR ?
        process.env.CIV2_T015_OUTPUT_DIR : join(ROOT, 'run', 'web-' + REPLAY);
    rmSync(out, {recursive: true, force: true});
    mkdirSync(out, {recursive: true});
    await send('Page.addScriptToEvaluateOnNewDocument', {source: `
        window.civ2TestStandaloneMedia = ${T015_MEDIA_TEST ? 'true' : 'false'};
        window.civ2Test = async (fs, env) => {
            const get = async (u) => new Uint8Array(await (await fetch(u)).arrayBuffer());
            fs.put('/replay/script.txt', await get('/__test/${REPLAY}.txt'));
            fs.put('/civ2/CIV2.DAT', await get('/__test/CIV2.DAT'));
            const ini = await fetch('/__test/CIV.INI');
            if (ini.ok)
                fs.put('/civ2/CIV.INI', new Uint8Array(await ini.arrayBuffer()));
            fs.mkdirs('/replay/out');
            Object.assign(env, {CIV2_SCRIPT: '/replay/script.txt', CIV2_SHOT_DIR: '/replay/out', CIV2_SEED: '7',
                                CIV2_RAND_LOG: '/replay/out/rand.log', CIV2_HOOK_LOG: '/replay/out/hook.log',
                                CIV2_CALL_LOG: '/replay/out/calls.log', CIV2_WINDIR: '/civ2', CIV2_WINE_TEXT: '1'});
        };`});
    const t = performance.now();
    // The headless replay profile is fresh, so it has no saved graphics choice.
    // Pin classic graphics for this test to bypass the one-time interactive
    // first-play dialog; otherwise the game remains at "Loading the game files ..."
    // waiting for a click that the deterministic replay cannot provide.
    const replayUrl = (await evaluate('location.origin')) + '/' +
        (T015_MEDIA_TEST ? `?hd=0&mediaStandalone=1&mediaAudio=${T015_V4.sha}:${T015_V4.size}&councilTrace=1&intro=diagnose` : '');
    await send('Page.navigate', {url: replayUrl});
    log('T015 replay navigation submitted');

    // Independent media playback requires a browser-activated WebAudio context.
    // The production UI correctly waits for the player's first click; this
    // deterministic localhost harness must perform that same click on the
    // dedicated intro button, never on the game canvas (which skips the movie).
    if (T015_MEDIA_TEST) {
        const gate = await waitFor(`(() => {
            const g = document.getElementById('intro-gate');
            const b = document.getElementById('intro-start');
            if (!g || g.hidden || !b || b.disabled) return null;
            const r = b.getBoundingClientRect();
            return r.width > 0 && r.height > 0 ? {x:r.left+r.width/2,y:r.top+r.height/2} : null;
        })()`, 120000, 'the independent-opening audio activation gate');
        log('T015 audio activation gate visible; dispatching a real CDP pointer click');
        await send('Input.dispatchMouseEvent', {type:'mousePressed',x:gate.x,y:gate.y,button:'left',clickCount:1});
        await send('Input.dispatchMouseEvent', {type:'mouseReleased',x:gate.x,y:gate.y,button:'left',clickCount:1});
        await waitFor(`(() => {
            const g = document.getElementById('intro-gate');
            return !!g && g.hidden && window.civ2Status && window.civ2Status !== 'Loading the game files ...';
        })()`, 120000, 'the game to continue after audio activation');
        log('T015 audio activation gate dismissed; game startup resumed');
    }

    log('T015 replay started; waiting for ended/stopped with 15s progress heartbeats (10m hard limit)');
    const replayDeadline = performance.now() + 600000;
    let nextHeartbeat = performance.now() + 15000;
    let lastHeartbeat = null;
    let lastProgressSignature = '';
    let lastProgressAt = performance.now();
    while (performance.now() < replayDeadline) {
        const status = await evaluate('window.civ2Status');
        if (/ended|stopped/.test(status || ''))
            break;
        if (performance.now() >= nextHeartbeat) {
            lastHeartbeat = await evaluate(`(() => {
                const s = window.civ2Stats || {};
                const m = s.t015IndependentMedia || {};
                return {
                    status: window.civ2Status || null,
                    timing: window.civ2Timing || null,
                    introGateVisible: !!document.getElementById('intro-gate') && !document.getElementById('intro-gate').hidden,
                    busyMs: s.busyMs || 0,
                    resumes: s.resumes || 0,
                    openingState: window.civ2StandaloneOpening?.state || null,
                    mediaState: window.civ2StandaloneMedia?.state || null,
                    openingStarted: m.openingStarted || 0,
                    openingVideoFrames: m.openingVideoFrames || 0,
                    openCalls: m.openCalls || 0,
                    frameCalls: m.frameCalls || 0,
                    audioCalls: m.audioCalls || 0,
                    audioBytes: m.audioBytes || 0
                };
            })()`);
            log('T015 replay heartbeat: ' + JSON.stringify({
                elapsedSeconds: Math.round((performance.now() - t) / 1000),
                game: lastHeartbeat,
                range: T015_MEDIA_SERVER_STATS
            }));
            const signature = JSON.stringify({
                status:lastHeartbeat.status, timing:lastHeartbeat.timing,
                introGateVisible:lastHeartbeat.introGateVisible,
                busyMs:lastHeartbeat.busyMs,resumes:lastHeartbeat.resumes,
                openingStarted:lastHeartbeat.openingStarted,openingVideoFrames:lastHeartbeat.openingVideoFrames,
                openCalls:lastHeartbeat.openCalls,frameCalls:lastHeartbeat.frameCalls,
                audioCalls:lastHeartbeat.audioCalls,audioBytes:lastHeartbeat.audioBytes,
                range:T015_MEDIA_SERVER_STATS
            });
            if (signature !== lastProgressSignature) {
                lastProgressSignature = signature;
                lastProgressAt = performance.now();
            } else if (performance.now() - lastProgressAt > 180000) {
                throw new Error('T015 replay made no observable progress for 180s; aborting to release the dedicated runner');
            }
            nextHeartbeat = performance.now() + 15000;
        }
        await sleep(250);
    }
    const finalStatus = await evaluate('window.civ2Status');
    if (!/ended|stopped/.test(finalStatus || '')) {
        const diagnostic = await evaluate(`(() => {
            const tail = (path) => {
                const d = window.civ2Fs?.get(path);
                return d ? new TextDecoder().decode(d.subarray(Math.max(0, d.length - 12000))) : null;
            };
            return {
                status: window.civ2Status || null,
                stats: window.civ2Stats || null,
                openingState: window.civ2StandaloneOpening?.state || null,
                mediaState: window.civ2StandaloneMedia?.state || null,
                modernMediaFailure: window.civ2ModernMediaFailure || null,
                hookLogTail: tail('/replay/out/hook.log'),
                callLogTail: tail('/replay/out/calls.log'),
                randLogTail: tail('/replay/out/rand.log')
            };
        })()`);
        const report = {elapsedSeconds:Math.round((performance.now()-t)/1000),
                        lastHeartbeat:lastHeartbeat,range:T015_MEDIA_SERVER_STATS,game:diagnostic};
        writeFileSync(join(out, 't015-timeout-diagnostics.json'), JSON.stringify(report, null, 2));
        try {
            const shot = await send('Page.captureScreenshot', {format:'png'});
            writeFileSync(join(out, 't015-timeout.png'), Buffer.from(shot.data, 'base64'));
        } catch (e) {
            log('T015 timeout screenshot unavailable: ' + e.message);
        }
        log('T015 timeout diagnostics saved: ' + JSON.stringify({
            status:diagnostic.status,openingState:diagnostic.openingState,mediaState:diagnostic.mediaState,
            hookLogTail:diagnostic.hookLogTail?.slice(-1800) || null,
            callLogTail:diagnostic.callLogTail?.slice(-1000) || null,
            range:T015_MEDIA_SERVER_STATS
        }));
        throw new Error('timed out: T015 replay after 600s; diagnostics saved in ' + out);
    }
    const wall = performance.now() - t;
    const st = await evaluate('window.civ2Status');
    const stats = await evaluate('window.civ2Stats');
    if (T015_MEDIA_TEST) {
        const media = stats?.t015IndependentMedia;
        const states = await evaluate('[window.civ2StandaloneOpening?.state,window.civ2StandaloneMedia?.state]');
        const evidence = await evaluate(`(() => {
            const tail = (path) => {
                const d = window.civ2Fs?.get(path);
                return d ? new TextDecoder().decode(d.subarray(Math.max(0, d.length - 16000))) : null;
            };
            return {
                status: window.civ2Status || null,
                timing: window.civ2Timing || null,
                stats: window.civ2Stats || null,
                openingState: window.civ2StandaloneOpening?.state || null,
                mediaState: window.civ2StandaloneMedia?.state || null,
                videos: [...document.querySelectorAll('video')].map(v => ({
                    currentTime: v.currentTime, duration: Number.isFinite(v.duration) ? v.duration : null,
                    paused: v.paused, ended: v.ended, readyState: v.readyState,
                    networkState: v.networkState, videoWidth: v.videoWidth, videoHeight: v.videoHeight,
                    muted: v.muted, volume: v.volume, error: v.error ? {code:v.error.code,message:v.error.message} : null
                })),
                hookLogTail: tail('/replay/out/hook.log'),
                callLogTail: tail('/replay/out/calls.log'),
                randLogTail: tail('/replay/out/rand.log')
            };
        })()`);
        // Preserve the three Council checkpoints even when the media assertion fails.
        // These are Native replay screenshots from the virtual filesystem, not the
        // final browser page screenshot (which may already have returned to setup).
        const councilShots = ['t015-council.bmp', 't015-council-advisor.bmp', 't015-council-advisor-late.bmp'];
        for (const name of councilShots) {
            const b64 = await evaluate(`(() => {
                const d = window.civ2Fs?.get('/replay/out/${name}');
                if (!d) return null;
                let s = '';
                for (let i = 0; i < d.length; i += 32768) s += String.fromCharCode(...d.subarray(i, i + 32768));
                return btoa(s);
            })()`);
            if (b64) writeFileSync(join(out, name), Buffer.from(b64, 'base64'));
        }
        const retainedCouncilShots = councilShots.filter(name => existsSync(join(out, name)));
        writeFileSync(join(out, 't015-council-screenshots.json'), JSON.stringify({
            retained: retainedCouncilShots,
            missing: councilShots.filter(name => !retainedCouncilShots.includes(name))
        }, null, 2));
        const passed = states[0] === 'VERIFIED' && states[1] === 'VERIFIED_DIRECTORY' &&
            media && media.openingStarted >= 1 && media.openingVideoFrames >= 1 &&
            media.openCalls >= 1 && media.frameCalls >= 1 &&
            media.audioCalls >= 1 && media.audioBytes >= 0x1000 &&
            T015_MEDIA_SERVER_STATS.requests >= 1 && T015_MEDIA_SERVER_STATS.bytes >= 0x1000 &&
            T015_MEDIA_SERVER_STATS.fullGetRejected === 0;
        const report = {passed, states, media:media || null, server:T015_MEDIA_SERVER_STATS, evidence};
        writeFileSync(join(out, 't015-playback-evidence.json'), JSON.stringify(report, null, 2));
        try {
            const shot = await send('Page.captureScreenshot', {format:'png'});
            writeFileSync(join(out, 't015-playback.png'), Buffer.from(shot.data, 'base64'));
        } catch (e) {
            log('T015 evidence screenshot unavailable: ' + e.message);
        }
        if (!passed)
            throw new Error('T015 independent media playback evidence missing; full evidence saved to ' +
                join(out, 't015-playback-evidence.json') + ': ' + JSON.stringify({states,media,server:T015_MEDIA_SERVER_STATS,
                    status:evidence.status,videos:evidence.videos,modernMediaFailure:evidence.modernMediaFailure,hookLogTail:evidence.hookLogTail?.slice(-2500),
                    callLogTail:evidence.callLogTail?.slice(-1500)}));
        log('T015 media counters: ' + JSON.stringify({states,media,server:T015_MEDIA_SERVER_STATS}));
    }
    const names = await evaluate('window.civ2Fs.list("/replay/out").filter((e) => !e[1]).map((e) => e[0])');
    for (const n of names) {
        const b64 = await evaluate(`(() => { const d = window.civ2Fs.get('/replay/out/${n}'); let s = '';
            for (let i = 0; i < d.length; i += 32768) s += String.fromCharCode(...d.subarray(i, i + 32768));
            return btoa(s); })()`);
        writeFileSync(join(out, n), Buffer.from(b64, 'base64'));
    }
    log(`replay ${REPLAY}: ${st} in ${(wall / 1000).toFixed(1)} s (in the game's code ${(stats.busyMs / 1000).toFixed(1)} s, ` +
        `${stats.resumes} waits); ${names.length} files in ${out}`);
    if (/stopped/.test(st))
        throw new Error(st);
}

async function main() {
    if (!existsSync(join(WEB, 'civ2.wasm')))
        throw new Error('no build/web: make web first');
    mkdirSync(OUT, {recursive: true});
    mkdirSync(join(ROOT, 'run'), {recursive: true});
    const tempRoot = T015_MEDIA_TEST && process.env.CIV2_CI_JOB_SCRATCH ?
        process.env.CIV2_CI_JOB_SCRATCH : join(ROOT, 'run');
    const tmp = mkdtempSync(join(tempRoot, 'web-tmp-'));   // D: job scratch for T015; never /tmp
    const zip = join(tmp, 'Civ2.zip');
    log(`zipping ${GAME}: ${zipFolder(GAME, zip)} files`);
    if (T015_MEDIA_TEST && (!REPLAY || !existsSync(T015_V3.path) || !existsSync(T015_V4.path)))
        throw new Error('T015 media test requires --replay and both pinned local packs');
    const server = await serve(T015_MEDIA_TEST ? {
        media:{v3:{...T015_V3,schema:3},v4:{...T015_V4,schema:4}},
        mediaStats:T015_MEDIA_SERVER_STATS
    } : {});
    const url = `http://127.0.0.1:${server.address().port}/`;
    const b = await browser(join(tmp, 'profile'));
    const errors = [];
    b.on((m) => {
        if (m.method === 'Runtime.consoleAPICalled')
            console.log('  page:', m.params.args.map((a) => a.value ?? a.description).join(' '));
        if (m.method === 'Runtime.exceptionThrown') {
            errors.push(m.params.exceptionDetails);
            console.log('  page exception:', JSON.stringify(m.params.exceptionDetails).slice(0, 500));
        }
    });
    const {send} = b;
    const evaluate = async (expr) => (await send('Runtime.evaluate', {expression: expr, awaitPromise: true,
                                                                       returnByValue: true})).result.value;
    const shot = async (name) => {
        const r = await send('Page.captureScreenshot', {format: 'png'});
        writeFileSync(join(OUT, name + '.png'), Buffer.from(r.data, 'base64'));
        log('shot ' + name);
    };
    const key = async (code, vk, key = code) => {
        for (const type of ['rawKeyDown', 'keyUp'])
            await send('Input.dispatchKeyEvent', {type, code, key, windowsVirtualKeyCode: vk});
    };
    const type = async (text) => {
        for (const ch of text) {
            const shifted = ch === '_' || /[A-Z]/.test(ch);
            const code = /[a-z]/i.test(ch) ? 'Key' + ch.toUpperCase() : /[0-9]/.test(ch) ? 'Digit' + ch :
                ch === '.' ? 'Period' : ch === '_' ? 'Minus' : null;
            const vk = /[a-z0-9]/i.test(ch) ? ch.toUpperCase().charCodeAt(0) : ch === '.' ? 190 : 189;
            if (shifted)
                await send('Input.dispatchKeyEvent', {type: 'rawKeyDown', code: 'ShiftLeft', key: 'Shift', windowsVirtualKeyCode: 16, modifiers: 8});
            await key(code, vk, ch);
            if (shifted)
                await send('Input.dispatchKeyEvent', {type: 'keyUp', code: 'ShiftLeft', key: 'Shift', windowsVirtualKeyCode: 16});
        }
    };
    const click = async (x, y, count = 1) => {
        for (let i = 1; i <= count; i++)
            for (const type of ['mousePressed', 'mouseReleased'])
                await send('Input.dispatchMouseEvent', {type, x, y, button: 'left', clickCount: i});
    };
    const waitFor = async (expr, ms, what) => {
        const end = performance.now() + ms;
        while (performance.now() < end) {
            const v = await evaluate(expr);
            if (v)
                return v;
            await sleep(250);
        }
        throw new Error('timed out: ' + what);
    };
    const frame = () => evaluate('(() => { const c = document.getElementById("screen"); if (!c || !c.width) return 0;' +
        ' const d = new Uint32Array(c.getContext("2d").getImageData(0, 0, c.width, c.height).data.buffer);' +
        ' let h = 0; for (let i = 0; i < d.length; i += 7) h = (h * 31 + d[i]) | 0; return h; })()');
    // ms until the picture stopped changing for quiet ms (-1: not within most)
    const settle = async (quiet, most) => {
        const start = performance.now();
        let last = await frame(), since = start;
        while (performance.now() - start < most) {
            await sleep(250);
            const f = await frame();
            if (f !== last) {
                last = f;
                since = performance.now();
            } else if (performance.now() - since >= quiet)
                return Math.round(since - start);
        }
        return -1;
    };
    // the menu's backdrop fills the screen; the first run's question is on black
    const menuShown = () => evaluate('(() => { const c = document.getElementById("screen");' +
        ' const d = c.getContext("2d").getImageData(c.width - 4, c.height >> 1, 1, 1).data; return d[0] + d[1] + d[2] > 0; })()');
    // a game copy with the CD's videos (Video/OPENING.AVI, 92 s) plays the
    // opening before the menu, at each start: a key skips it (the menu's keys
    // would otherwise go to the video, and Escape then leave the menu)
    const skipOpening = async () => {
        for (let i = 0; i < 5 && !await menuShown(); i++) {
            log('the opening video skipped');
            await key('Space', 32, ' ');
            await settle(3000, 15000);
        }
        if (!await menuShown())
            throw new Error('no main menu');
    };
    const pictured = '(() => { const c = document.getElementById("screen"); if (!c || !c.width) return false;' +
        ' const d = c.getContext("2d").getImageData(0, 0, c.width, c.height).data;' +
        ' for (let i = 0; i < d.length; i += 4097) if (d[i] || d[i + 1] || d[i + 2]) return true; return false; })()';
    const savedGames = () => evaluate('new Promise((resolve) => { const r = indexedDB.open("OpenCiv2"); r.onsuccess = () => {' +
        ' const q = r.result.transaction("files").objectStore("files").getAllKeys();' +
        ' q.onsuccess = () => resolve(q.result.filter((k) => /\\.sav$/i.test(k))); }; })');
    try {
        await send('Runtime.enable');
        await send('Page.enable');
        await send('Emulation.setDeviceMetricsOverride', {width: 1280, height: 800, deviceScaleFactor: 1, mobile: false});
        if (!REPLAY) {
            // the page in Esperanto (?lang=eo: src/web/i18n.js, data/native/lang/eo.txt in
            // ISO-8859-3): its texts, its Language choice, the letters as Unicode
            await send('Page.navigate', {url: url + '?setup&lang=eo'});
            await waitFor('window.civ2Setup', 10000, 'the page in Esperanto');
            const eo = await evaluate(`({choose: document.getElementById('choose').textContent,
                intro: document.querySelector('[data-t="web.intro"]').innerHTML,
                folder: document.getElementById('choose-folder').textContent,
                language: [...document.getElementById('language').options].map((o) => o.textContent),
                chosen: document.getElementById('language').value,
                lang: document.documentElement.lang})`);
            log('page in Esperanto: ' + JSON.stringify(eo).slice(0, 300));
            if (eo.lang !== 'eo' || !/Elektu vian ludon/.test(eo.choose) || !/<em>via propra<\/em>/.test(eo.intro) ||
                !/^Dosierujo/.test(eo.folder) || !eo.language.includes('Esperanto') ||
                eo.language[0] !== 'English' || eo.chosen !== 'eo')
                throw new Error('the page is not in Esperanto: ' + JSON.stringify(eo));
            await shot('00-setup-eo');
            // in Chinese (traditional characters: ?lang=zh-TW finds zh-Hant.txt, in UTF-8;
            // the page's fonts: the system's that have the characters, else the site's)
            await send('Page.navigate', {url: url + '?setup&lang=zh-TW'});
            await waitFor('window.civ2Setup', 10000, 'the page in Chinese');
            const zh = await evaluate(`({choose: document.getElementById('choose').textContent,
                folder: document.getElementById('choose-folder').textContent,
                language: [...document.getElementById('language').options].map((o) => o.textContent),
                chosen: document.getElementById('language').value,
                lang: document.documentElement.lang})`);
            log('page in Chinese: ' + JSON.stringify(zh).slice(0, 300));
            if (zh.lang !== 'zh-Hant' || !/選擇您的遊戲/.test(zh.choose) || !/^資料夾/.test(zh.folder) ||
                !zh.language.includes('繁體中文') || zh.chosen !== 'zh-Hant')
                throw new Error('the page is not in Chinese: ' + JSON.stringify(zh));
            await shot('00-setup-zh-Hant');
            // without ?lang: English, though the browser's language is Esperanto
            const {userAgent} = await send('Browser.getVersion');
            await send('Emulation.setUserAgentOverride', {userAgent, acceptLanguage: 'eo'});
        }
        await send('Page.navigate', {url: url + '?setup'});
        await waitFor('window.civ2Setup', 10000, 'the page');
        if (!REPLAY) {
            const en = await evaluate(`({choose: document.getElementById('choose').textContent,
                chosen: document.getElementById('language').value, browser: navigator.languages.join(),
                lang: document.documentElement.lang})`);
            log('page without ?lang: ' + JSON.stringify(en));
            if (en.lang !== 'en' || !/^Choose your game/.test(en.choose) || en.chosen !== 'en' || en.browser !== 'eo')
                throw new Error('the page without ?lang is not in English: ' + JSON.stringify(en));
        }
        if (!REPLAY) {
            // the set-up from a disc image, a made-up one (disc.mjs: the
            // cabinet, the videos, two audio tracks), chosen as the player
            // chooses one (.cue and .bin): its files in IndexedDB, its music
            // as the browser decodes it
            const disc = sampleDisc(), image = makeImage(disc.iso, [tone(3, 440), tone(2, 660)], 'Civ2.bin');
            writeFileSync(join(tmp, 'Civ2.cue'), image.cue);
            writeFileSync(join(tmp, 'Civ2.bin'), image.bin);
            const {result: input} = await send('Runtime.evaluate', {expression: 'document.getElementById("files")'});
            await send('DOM.setFileInputFiles', {objectId: input.objectId, files: [join(tmp, 'Civ2.cue'), join(tmp, 'Civ2.bin')]});
            await waitFor('/set up from|failed|stopped|neither/.test(window.civ2Status) && window.civ2Status', 120000, 'the set-up');
            const said = await evaluate('window.civ2Status');
            log('disc image: ' + said);
            if (!/set up from/.test(said))
                throw new Error(said);
            const kept = await evaluate(`new Promise((resolve) => { const r = indexedDB.open("OpenCiv2"); r.onsuccess = () => {
                const s = r.result.transaction("files").objectStore("files");
                const got = (q) => new Promise((ok) => { q.onsuccess = () => ok(q.result); });
                Promise.all([got(s.getAllKeys()), got(s.getAll())]).then(async ([keys, values]) => {
                    const k = {result: keys}, q = {result: values}, out = {};
                    for (let i = 0; i < k.result.length; i++) {
                        const d = q.result[i].data;
                        out[k.result[i]] = /\.ogg$/.test(k.result[i])
                            ? (await new OfflineAudioContext(2, 44100, 44100).decodeAudioData(d.slice().buffer)).duration
                            : Array.from(d.subarray(0, 4096)).reduce((h, b) => (h * 31 + b) | 0, d.length);
                    }
                    r.result.close();
                    resolve(out);
                }); }; })`);
            const hash = (d) => Array.from(d.subarray(0, 4096)).reduce((h, b) => (h * 31 + b) | 0, d.length);
            for (const [k, v] of Object.entries(disc.expect))
                if (kept[k] !== hash(v))
                    throw new Error('set up from the disc image, wrong: ' + k);
            log('  music decoded: ' + ['Music/Track02.ogg', 'Music/Track03.ogg'].map((k) => k + ' ' + kept[k] + ' s').join(', '));
            if (Math.abs(kept['Music/Track02.ogg'] - 3) > 0.05 || Math.abs(kept['Music/Track03.ogg'] - 2) > 0.05)
                throw new Error('the music is not as the disc image has it');
            rmSync(join(tmp, 'Civ2.bin'));
        }
        const {result} = await send('Runtime.evaluate', {expression: 'document.getElementById("files")'});
        await send('DOM.setFileInputFiles', {objectId: result.objectId, files: [zip]});
        const t0 = performance.now();
        await waitFor('/kept in this browser/.test(window.civ2Status) || /not|Could/.test(window.civ2Status) && window.civ2Status',
                      300000, 'the copy');
        const copied = await evaluate('window.civ2Status');
        log(`files copied into IndexedDB in ${Math.round(performance.now() - t0)} ms: ${copied}`);
        if (!/kept in this browser/.test(copied))
            throw new Error(copied);
        if (REPLAY)
            return await replay(send, evaluate, waitFor);
        // ?lang=eo: the game in Esperanto (its CIV.INI's Language=, its
        // Options' choice), which this browser does not keep for later
        // visits (the first run's question answered: the game writes CIV.INI)
        await send('Page.navigate', {url: url + '?lang=eo'});
        await waitFor('window.civ2Fs', 60000, 'the start in Esperanto');
        await waitFor(pictured, 60000, 'the first picture in Esperanto');
        const gameIni = () => evaluate(`new TextDecoder().decode(window.civ2Fs.get('/civ2/CIV.INI') || new Uint8Array(0))`);
        const started = await evaluate('window.civ2Status');
        log('started in Esperanto: ' + started);
        if (!/Lanĉante/.test(started) || !/\[OpenCiv2\][^[]*Language=eo/.test(await gameIni()))
            throw new Error('the game is not in Esperanto: ' + started + ' ' + JSON.stringify(await gameIni()));
        await settle(3000, 60000);
        await shot('00-start-eo');
        if (!await menuShown()) {
            await key('Enter', 13);
            await settle(3000, 15000);
        }
        await evaluate('window.civ2Flush()');
        const keptIni = await evaluate(`new Promise((resolve) => { const r = indexedDB.open("OpenCiv2"); r.onsuccess = () => {
            const q = r.result.transaction("files").objectStore("files").get("CIV.INI");
            q.onsuccess = () => { r.result.close(); resolve(q.result ? new TextDecoder().decode(q.result.data) : ''); }; }; })`);
        if (/Language=eo/.test(keptIni))
            throw new Error('?lang=eo kept in this browser: ' + JSON.stringify(keptIni));
        // a later visit: straight into the game
        const t1 = performance.now();
        await send('Page.navigate', {url});
        await waitFor('window.civ2Status && /Starting/.test(window.civ2Status)', 60000, 'the start');
        log('started: ' + await evaluate('window.civ2Status'));
        await waitFor(pictured, 60000, 'the first picture');
        log(`first picture ${Math.round(performance.now() - t1)} ms after loading the page`);
        // the first screens: a question on the first run (the heralds), then the menu
        log(`settled after ${await settle(3000, 60000)} ms`);
        await shot('00-start');
        if (!await menuShown()) {
            await key('Enter', 13);
            await settle(3000, 15000);
        }
        await skipOpening();
        await shot('01-menu');
        // its last choice, OpenCiv2 Options (its hotkey): the game's dialog, closed again
        await key('KeyO', 79, 'o');
        await key('Enter', 13);
        await settle(1500, 20000);
        await shot('01-options');
        await key('Escape', 27);
        await settle(1500, 20000);
        for (let i = 0; i < 8; i++)
            await key('ArrowUp', 38);       // (back to Start a New Game)
        // a new game, the default choices (as harness/scripts/newgame.txt)
        for (let i = 2; i <= 10; i++) {
            await key('Enter', 13);
            await settle(1500, 20000);
            await shot(String(i).padStart(2, '0') + '-setup');
        }
        await key('Enter', 13);     // the city style: the world is built
        const t2 = performance.now();
        await sleep(2000);
        await shot('11-world');
        const built = await settle(3000, 600000);
        log(`world built in about ${built < 0 ? '(not settled)' : built + 2000} ms ` +
            `(${JSON.stringify(await evaluate('window.civ2Stats'))})`);
        await shot('12-intro');
        await key('Enter', 13);
        await settle(2000, 10000);
        await shot('13-tutorial');
        await key('Enter', 13);
        await settle(2000, 15000);
        await shot('14-map');
        await key('Enter', 13);     // the tutorial's second word
        await settle(2000, 10000);
        // saved (Ctrl+S, the file dialog's default name), kept in IndexedDB
        const before = await savedGames();
        await send('Input.dispatchKeyEvent', {type: 'rawKeyDown', code: 'ControlLeft', key: 'Control', windowsVirtualKeyCode: 17, modifiers: 2});
        await send('Input.dispatchKeyEvent', {type: 'rawKeyDown', code: 'KeyS', key: 's', windowsVirtualKeyCode: 83, modifiers: 2});
        await send('Input.dispatchKeyEvent', {type: 'keyUp', code: 'KeyS', key: 's', windowsVirtualKeyCode: 83, modifiers: 2});
        await send('Input.dispatchKeyEvent', {type: 'keyUp', code: 'ControlLeft', key: 'Control', windowsVirtualKeyCode: 17});
        await settle(1500, 10000);
        await shot('15-save');
        await key('Enter', 13);
        await settle(2000, 15000);
        await shot('16-saved');
        await sleep(1500);          // (the page keeps what is written a second later)
        const after = await savedGames();
        const added = after.filter((k) => !before.includes(k));
        log('saved games in IndexedDB: ' + after.join(' ') + (added.length ? ' (new: ' + added.join(' ') + ')' : ''));
        if (!added.length)
            throw new Error('the saved game is not in IndexedDB');
        // the saves exported from the set-up page (a download: the player's
        // files only), the saved game removed, imported again from the .zip
        const downloads = join(tmp, 'downloads');
        mkdirSync(downloads, {recursive: true});
        await send('Browser.setDownloadBehavior', {behavior: 'allow', downloadPath: downloads}).catch(
            () => send('Page.setDownloadBehavior', {behavior: 'allow', downloadPath: downloads}));
        await send('Page.navigate', {url: url + '?setup'});
        await waitFor('window.civ2Setup', 30000, 'the set-up page');
        await evaluate('document.querySelector("#have .export-saves").click()');
        const t3 = performance.now();
        let exported = null;
        while (!exported && performance.now() - t3 < 30000) {
            await sleep(250);
            exported = readdirSync(downloads).find((f) => /^OpenCiv2-saves-.*\.zip$/.test(f));
        }
        if (!exported)
            throw new Error('no saves exported: ' + await evaluate('window.civ2Status'));
        const zipped = join(downloads, exported);
        const zb = readFileSync(zipped);
        const inZip = (await unzip(zb.buffer.slice(zb.byteOffset, zb.byteOffset + zb.length))).map((f) => f.name);
        log(`exported ${exported}: ${inZip.join(' ')}`);
        if (!inZip.includes(added[0]) || inZip.some((n) =>
            n !== 'openciv2-saves-manifest.json' &&
            !/\.(sav|scn|mp)$|^(civ\.ini|civ2\.dat|hallfame\.dat)$/i.test(n)))
            throw new Error('the export is not the player\'s files');
        const removeSave = (k) => evaluate(`new Promise((resolve) => { const r = indexedDB.open("OpenCiv2"); r.onsuccess = () => {
            const t = r.result.transaction("files", "readwrite"); t.objectStore("files").delete(${JSON.stringify(k)});
            t.oncomplete = () => { r.result.close(); resolve(true); }; }; })`);
        const importFile = async (path) => {
            const {result: input} = await send('Runtime.evaluate', {expression: 'document.getElementById("import-saves")'});
            await send('DOM.setFileInputFiles', {objectId: input.objectId, files: [path]});
        };
        await removeSave(added[0]);
        if ((await savedGames()).includes(added[0]))
            throw new Error('the saved game was not removed');
        await importFile(zipped);
        await waitFor('/Imported|Could not|Nothing/.test(window.civ2Status) && window.civ2Status', 30000, 'the import');
        log('set-up page: ' + await evaluate('window.civ2Status'));
        if (!(await savedGames()).includes(added[0]))
            throw new Error('the saved game was not imported');
        // a later visit again (the saved game removed once more): imported
        // while the game runs (into its files too), then loaded from the menu
        await removeSave(added[0]);
        await send('Page.navigate', {url});
        await waitFor('window.civ2Status && /Starting/.test(window.civ2Status)', 60000, 'the second start');
        await waitFor(pictured, 60000, 'the second start\'s first picture');
        await settle(3000, 15000);
        await skipOpening();
        await shot('17-again');
        if (await evaluate(`!!window.civ2Fs.get('/civ2/${added[0]}')`))
            throw new Error('the saved game is still there');
        await importFile(zipped);
        await waitFor('/Imported|Could not|Nothing/.test(document.getElementById("saves-status").textContent)', 30000,
                      'the import while playing');
        if (!await evaluate(`!!window.civ2Fs.get('/civ2/${added[0]}')`) || !(await savedGames()).includes(added[0]))
            throw new Error('the saved game imported while playing is not in the game\'s files');
        log('while playing: ' + await evaluate('document.getElementById("saves-status").textContent'));
        await evaluate('document.getElementById("screen").focus()');
        await key('KeyL', 76, 'l');     // Load a Game
        await key('Enter', 13);
        await settle(2000, 15000);
        await shot('18-load');
        // the saved game's name typed into the file dialog, then Enter
        await type(added[0]);
        await settle(1000, 5000);
        await key('Enter', 13);
        await settle(3000, 30000);
        await shot('19-loaded');
        await key('Enter', 13);
        await settle(3000, 20000);
        await shot('20-map');
        // the mouse: the game's own menu bar
        await click(20, 10);
        await settle(1000, 5000);
        await shot('21-menu');
        await key('Escape', 27);
        await settle(1000, 5000);
        // a smaller window: the desktop follows it
        await send('Emulation.setDeviceMetricsOverride', {width: 1024, height: 720, deviceScaleFactor: 1, mobile: false});
        await settle(3000, 20000);
        await shot('22-resized');
        const size = await evaluate('[document.getElementById("screen").width, document.getElementById("screen").height]');
        log('desktop after resizing: ' + size.join('x'));
        if (size[0] !== 1024 || size[1] !== 720)
            throw new Error('the desktop did not follow the window');
        // the network games' relay: by default the site's host's port 8765;
        // one not there: the player told how to run it, its address asked
        // for and kept (as a network game's connection that cannot reach it does)
        const relay0 = await evaluate('window.civ2Relay.address()');
        if (relay0 !== 'ws://127.0.0.1:8765')
            throw new Error('the relay is not the site\'s host by default: ' + relay0);
        await evaluate('window.civ2Relay.unreachable("ws://127.0.0.1:8765")');
        await sleep(300);
        const told = await evaluate('document.getElementById("relay-dialog").open && document.getElementById("relay-text").textContent');
        log('no relay: ' + told);
        if (!/tools\/webrelay.py on 127.0.0.1/.test(told || ''))
            throw new Error('no word of the relay not answering');
        await shot('23-no-relay');
        await evaluate('document.getElementById("relay-address").value = "ws://10.0.0.2:9000"; document.getElementById("relay-use").click()');
        const relay1 = await evaluate('[window.civ2Relay.address(), document.getElementById("relay-dialog").open]');
        if (relay1[0] !== 'ws://10.0.0.2:9000' || relay1[1])
            throw new Error('the relay\'s address not kept: ' + relay1);
        await evaluate('localStorage.removeItem("civ2.relay")');
        const st = await evaluate('window.civ2Status');
        if (errors.length || /stopped/.test(st))
            throw new Error('the game stopped: ' + st);
        log('ok: ' + OUT);
    } finally {
        await b.close();
        server.close();
        await sleep(500);
        rmSync(tmp, {recursive: true, force: true, maxRetries: 10, retryDelay: 200});
    }
}

main().catch((e) => {
    console.error(e);
    process.exit(1);
});
