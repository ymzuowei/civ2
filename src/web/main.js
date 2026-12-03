// The page: the player's game files (chosen once, kept in IndexedDB), then
// the game (host.js) on the canvas.

import {MemFS} from './wasi.js';
import {GRAPHICS_PREFERENCE_KEY, resolveGraphicsPreference, graphicsFromQuery, hdArg} from './graphics_choice.js';
import {runGame} from './host.js';
import {chooseCouncilSource, chooseLocalCouncilShadow, chooseLocalMediaPack, openLocalRangePack, readLazyMediaPack, hostedMediaPin, hostedAudioPin, readStandaloneOpening} from './council_local_pair.js';
import {chooseOpeningSource, playNativeOpening} from './opening_native.js';
import {readIndependentDirectory,createIndependentPlayer} from './standalone_media.js';
import {createAudioVolume, audioLabels} from './audio_volume.js';
import {createToolbarCollapse, toolbarLabels} from './toolbar.js';
import {installTerrainGuide} from './terrain_guide.js';
import {openStore} from './store.js';
import {unzip} from './zip.js';
import {exportSaves, importSaves} from './saves.js';
import {findDisc} from './setup_run.js';
import {packFrom, keepPack, loadPack, download, siteArt} from './hdpack.js';
import {isT015Pin, productionHd} from './hdpack_production.js';
import {holdHdGameSession} from './hdpack_compaction.js';
import {hostedPin,installHostedFirst} from './hosted_install.js';
import {hdWanted, iniGet, iniSet, skipBrowserOpening, openingVideoPresent, openingVideoNeedsGesture, resumeOpeningAudioContext, siteBundlesGame} from './options.js';
import {t, languages, pageLanguage, urlLanguage, withLanguage, useLanguage, langFile, parseLang, match} from './i18n.js';

const GAME = '/civ2', DATA = '/data';
let pageLang = 'en';        // the page's language (i18n.js: ?lang=CODE, else English)
const $ = (id) => document.getElementById(id);
const browserAudio = createAudioVolume();
const browserToolbar = createToolbarCollapse();
// (on the set-up page, and over the screen until the game's first frame)
const status = (s) => {
    $('status').textContent = s;
    $('loading').textContent = s;
    window.civ2Status = s;
};
// a start's steps, in ms since the page was opened (the tests read it)
const timing = window.civ2Timing = {};
const mark = (name, p) => p.then((v) => {
    timing[name] = Math.round(performance.now());
    return v;
});

// The installed game among the files chosen: the folder with Civ2Art.dll and
// RULES.TXT (any case), as the native set-up checks (src/host/setup.c).
// files: [{name: "a/b/c", data|file}] -> {root, files} or an error text
function findGame(files) {
    const dirs = new Map();
    for (const f of files) {
        const i = f.name.lastIndexOf('/');
        const dir = i < 0 ? '' : f.name.slice(0, i), base = f.name.slice(i + 1).toLowerCase();
        if (!dirs.has(dir))
            dirs.set(dir, new Set());
        dirs.get(dir).add(base);
    }
    let root = null;
    for (const [dir, names] of dirs)
        if (names.has('civ2art.dll') && names.has('rules.txt') && (root === null || dir.length < root.length))
            root = dir;
    if (root === null) {
        return t('web.not_game');
    }
    const pre = root ? root + '/' : '';
    return {files: files.filter((f) => f.name.startsWith(pre) && !/\.log$/i.test(f.name))
                        .map((f) => ({...f, name: f.name.slice(pre.length)}))};
}

async function importFiles(store, files, progress = null) {
    const found = findGame(files);
    if (typeof found === 'string') {
        const disc = findDisc(files);
        if (disc)
            return setupFromDisc(store, files, disc);
        status(found);
        return false;
    }
    await store.clear();
    let batch = [], size = 0, n = 0;
    for (const f of found.files) {
        const data = f.data || new Uint8Array(await f.file.arrayBuffer());
        batch.push([f.name, data, f.file ? f.file.lastModified : Date.now()]);
        size += data.length;
        n++;
        if (size > 16 << 20) {
            status(t('web.copying', n, found.files.length));
            if (progress)
                progress(n, found.files.length);
            await store.putMany(batch);
            batch = [];
            size = 0;
        }
    }
    await store.putMany(batch);
    await store.setMeta('game', {names: found.files.map((f) => f.name), at: Date.now()});
    status(t('web.kept', n));
    return true;
}

// The game set up from its CD or a disc image (disc: findDisc's), as the
// desktop version's set-up does (setup_worker.js runs it): into the store
// as its files come.
function setupFromDisc(store, files, disc) {
    return new Promise((resolve) => {
        const worker = new Worker('setup_worker.js', {type: 'module'});
        const stop = $('stop'), names = new Set(), messages = [];
        let queue = store.clear(), batch = [], size = 0, ended = false;
        const flush = () => {
            const b = batch;
            batch = [];
            size = 0;
            if (b.length)
                queue = queue.then(() => store.putMany(b));
        };
        const end = (ok, text) => {
            if (ended)
                return;
            ended = true;
            worker.terminate();
            stop.hidden = true;
            flush();
            queue.then(async () => {
                if (ok && typeof findGame([...names].map((name) => ({name}))) !== 'string') {
                    await store.setMeta('game', {names: [...names], at: Date.now()});
                    status(text);
                    resolve(true);
                } else {
                    await store.clear();
                    status(ok ? t('web.setup_no_game') : text);
                    resolve(false);
                }
            }, (e) => {
                status(t('web.keep_failed', e.message));
                resolve(false);
            });
        };
        worker.onmessage = (e) => {
            const m = e.data;
            if (m.file !== undefined) {
                names.add(m.file);
                batch.push([m.file, m.data, Date.now()]);
                size += m.data.length;
                if (size > 16 << 20)
                    flush();
            } else if (m.progress) {
                status(`${m.progress[0]}: ${m.progress[1].replace(/^\/(game|src)\//, '')}`);
            } else if (m.message) {
                messages.push(m.message[0]);
                console.warn('set-up:', m.message[0]);
            } else if (m.done !== undefined) {
                end(m.done === 0, m.done === 0 ? t(disc.kind === 'cd' ? 'web.set_up_cd' : 'web.set_up_image', names.size)
                    : t('web.setup_failed', messages.join(' ') || 'code ' + m.done));
            } else if (m.error) {
                end(false, t('web.setup_failed', m.error));
            }
        };
        worker.onerror = (e) => end(false, t('web.setup_failed', e.message || 'its worker stopped'));
        stop.hidden = false;
        stop.onclick = () => end(false, t('web.setup_stopped'));
        status(t(disc.kind === 'cd' ? 'web.setting_up_cd' : 'web.setting_up_image'));
        langFile(pageLang).then((lang) =>
            worker.postMessage({files: files.map((f) => ({name: f.name, file: f.file || new Blob([f.data])})),
                                source: disc.source, lang}));
    });
}

// a dropped folder's files, through its entries
async function entryFiles(entry, prefix, out) {
    if (entry.isFile) {
        const file = await new Promise((resolve, reject) => entry.file(resolve, reject));
        out.push({name: prefix + entry.name, file});
    } else if (entry.isDirectory) {
        const reader = entry.createReader();
        for (;;) {
            const batch = await new Promise((resolve, reject) => reader.readEntries(resolve, reject));
            if (!batch.length)
                break;
            for (const e of batch)
                await entryFiles(e, prefix + entry.name + '/', out);
        }
    }
    return out;
}

// what was chosen, said under the button: "Folder: Civ2 (412 files)",
// "Disc image: CIV2.cue + CIV2.bin", "Civ2.zip (25 MB)"
function showChosen(files) {
    const p = $('chosen');
    const top = new Set(files.map((f) => f.name.split('/')[0]));
    if (files.some((f) => f.name.includes('/')))
        p.textContent = t('web.chosen_folder', [...top].join(', '), files.length);
    else if (files.some((f) => /\.cue$/i.test(f.name)))
        p.textContent = t('web.chosen_image', files.map((f) => f.name).join(' + '));
    else if (files.length === 1)
        p.textContent = files[0].name + (files[0].file ? ` (${Math.round(files[0].file.size / 1e6)} MB)` : '');
    else
        p.textContent = files.map((f) => f.name).join(', ');
    p.hidden = false;
}

async function zipFiles(file) {
    status(t('web.reading', file.name));
    return (await unzip(await file.arrayBuffer())).map((f) => ({name: f.name, data: f.data}));
}

async function fetchGz(url) {
    const r = await fetch(url);
    if (!r.ok)
        throw new Error(url + ': ' + r.status);
    return new Uint8Array(await new Response(r.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
}

function messageBox(icon, title, text, labels, ids, enter, escape) {
    return new Promise((resolve) => {
        const d = $('dialog');
        $('dialog-title').textContent = title;
        $('dialog-text').textContent = text;
        const buttons = $('dialog-buttons');
        buttons.textContent = '';
        const close = (i) => {
            d.close();
            resolve(i < 0 ? -1 : ids[i]);
        };
        labels.forEach((l, i) => {
            const b = document.createElement('button');
            b.textContent = l.replace(/&/g, '');
            b.onclick = () => close(i);
            buttons.append(b);
            if (i === enter)
                setTimeout(() => b.focus(), 0);
        });
        d.oncancel = (e) => {
            e.preventDefault();
            if (escape >= 0)
                close(escape);
        };
        d.showModal();
    });
}

// The network games' relay (tools/webrelay.py): ?relay=ws://HOST:PORT, else
// the address the player gave (kept in this browser), else port 8765 of
// the site's own host
const relayDefault = () => `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.hostname || '127.0.0.1'}:8765`;
function relayAddress() {
    const q = new URLSearchParams(location.search).get('relay');
    if (q !== null)
        return q;
    try {
        return localStorage.getItem('civ2.relay') || relayDefault();
    } catch (e) {
        return relayDefault();
    }
}

// A network game's connection could not reach the relay: the player told
// how to run it, and asked for its address (kept; the next connection uses it)
function relayUnreachable(relay) {
    const d = $('relay-dialog');
    if (d.open)
        return;
    let host = relay;
    try {
        host = new URL(relay).hostname || relay;
    } catch (e) { /* not an address */ }
    $('relay-text').textContent = t('web.relay_none', relay, host);
    const input = $('relay-address');
    input.value = relay;
    $('relay-use').onclick = () => {
        const v = input.value.trim();
        if (v && !/^wss?:\/\/./.test(v)) {
            $('relay-text').textContent = t('web.relay_bad');
            return;
        }
        try {
            if (!v || v === relayDefault())
                localStorage.removeItem('civ2.relay');
            else
                localStorage.setItem('civ2.relay', v);
        } catch (e) { /* not kept */ }
        d.close();
    };
    $('relay-close').onclick = () => d.close();
    d.showModal();
    input.focus();
}

// ---- the player's saved games: exported, imported (saves.js) ----

let running = null;         // the game's files while it runs (MemFS)

function savesStatus(s) {
    $('saves-status').textContent = s;
    status(s);
}

async function exportClicked(store) {
    try {
        if (running)
            await window.civ2Flush();
        const {data, names} = await exportSaves(store);
        if (!names.length) {
            savesStatus(t('web.no_saves'));
            return;
        }
        const a = document.createElement('a');
        const d = new Date(), pad = (n) => String(n).padStart(2, '0');
        a.download = `OpenCiv2-saves-${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}.zip`;
        a.href = URL.createObjectURL(new Blob([data], {type: 'application/zip'}));
        document.body.append(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(a.href), 60000);
        savesStatus(names.length > 1 ? t('web.exported', names.length, names.join(', ')) : t('web.exported_one', names[0]));
    } catch (e) {
        console.error(e);
        savesStatus(t('web.export_failed', e.message));
    }
}

async function importChosen(store, list) {
    try {
        const files = [];
        for (const f of list)
            files.push({name: f.name, data: new Uint8Array(await f.arrayBuffer())});
        const names = await importSaves(store, files, running, GAME);
        savesStatus(names.length > 1 ? t('web.imported', names.length, names.join(', '))
            : names.length ? t('web.imported_one', names[0]) : t('web.nothing_to_import'));
    } catch (e) {
        console.error(e);
        savesStatus(t('web.import_failed', e.message));
    }
}

function savesControls(store) {
    for (const b of document.querySelectorAll('.export-saves'))
        b.onclick = () => exportClicked(store);
    $('import-saves').onchange = async (e) => {
        const list = [...e.target.files];
        e.target.value = '';
        if (list.length)
            await importChosen(store, list);
    };
    // while playing: a small button over the screen's corner, its dialog
    // keeping the keys from the game
    const d = $('saves-dialog');
    $('saves-open').onclick = () => {
        $('saves-status').textContent = '';
        d.showModal();
    };
    $('saves-close').onclick = () => d.close();
    d.addEventListener('keydown', (e) => e.stopPropagation());
    d.addEventListener('keyup', (e) => e.stopPropagation());
    d.addEventListener('close', () => $('screen').focus());
}

// Browser presentation controls: apply canvas fit without changing the
// game's logical desktop or its stored game files. The query string also
// makes a chosen mode easy to share/reproduce across browser refreshes.
function displayControls() {
    const controls = $('game-controls'), content = $('game-controls-content');
    const toggle = $('controls-toggle'), chevron = $('controls-toggle-chevron');
    const mode = $('display-mode'), fullscreen = $('fullscreen'), game = $('game'), canvas = $('screen');
    const toolbarText = toolbarLabels(pageLang);
    controls.setAttribute('aria-label', toolbarText.group);
    const syncToolbar = () => {
        const collapsed = browserToolbar.collapsed;
        content.hidden = collapsed;
        if (collapsed) {
            $('audio-mixer-panel').hidden = true;
            $('audio-mixer-toggle').setAttribute('aria-expanded', 'false');
        }
        controls.dataset.collapsed = String(collapsed);
        toggle.setAttribute('aria-expanded', String(!collapsed));
        const action = collapsed ? toolbarText.expand : toolbarText.collapse;
        toggle.setAttribute('aria-label', action);
        toggle.title = action;
        // The toolbar is anchored on the right: fold right, unfold left.
        chevron.setAttribute('d', collapsed ? 'M15 5l-7 7 7 7' : 'M9 5l7 7-7 7');
    };
    toggle.addEventListener('click', () => {
        browserToolbar.setCollapsed(!browserToolbar.collapsed);
        syncToolbar();
    });
    syncToolbar();
    mode.value = new URLSearchParams(location.search).get('display') === 'fit' ? 'fit' : 'integer';
    const syncDisplayHelp = () => {
        const hint = mode.value === 'fit' ? toolbarText.fit : toolbarText.integer;
        $('display-help').textContent = hint;
        mode.title = hint;
    };
    syncDisplayHelp();
    mode.addEventListener('change', () => {
        syncDisplayHelp();
        const url = new URL(location.href);
        if (mode.value === 'fit')
            url.searchParams.set('display', 'fit');
        else
            url.searchParams.delete('display');
        history.replaceState(history.state, '', url.href);
        window.dispatchEvent(new Event('civ2-display-change'));
        canvas.focus();
    });
    // While focus is on a toolbar control, keys belong to the browser UI,
    // not to the running Civilization II engine's keyboard event handler.
    controls.addEventListener('keydown', (e) => e.stopPropagation());
    controls.addEventListener('keyup', (e) => e.stopPropagation());
    // T017 compact audio popover: music and effects levels are independent.
    // UI writes only the browser's existing localStorage key, not CITY.TXT,
    // SAVs, or the game's CIV.INI. No AudioContext is started by a slider.
    const audioSlider = $('audio-volume'), audioMute = $('audio-mute');
    const musicSlider = $('audio-music'), effectsSlider = $('audio-effects');
    const audioLevel = $('audio-level'), labels = audioLabels(pageLang);
    const mixerToggle = $('audio-mixer-toggle'), audioPanel = $('audio-mixer-panel');
    // A reused localhost origin can mix an OLD cached browser-audio module
    // with new HTML/main.js. Never show undefined% or pretend the extra
    // sliders work when the old module has no music/effects API.
    const mixerCompatible = typeof browserAudio.setMusicLevel === 'function' &&
        typeof browserAudio.setEffectsLevel === 'function' &&
        Number.isFinite(browserAudio.musicLevel) &&
        Number.isFinite(browserAudio.effectsLevel);
    const zhAudio = /^zh[-_](hans|cn|sg)/i.test(pageLang);
    const musicLabel = labels.music || (zhAudio ? '音乐' : 'Music');
    const effectsLabel = labels.effects || (zhAudio ? '音效' : 'Effects');
    const mixerLabel = labels.mixer || (zhAudio ? '音量设置' : 'Audio levels');
    $('audio-label').textContent = labels.volume;
    $('audio-music-label').textContent = musicLabel;
    $('audio-effects-label').textContent = effectsLabel;
    audioSlider.setAttribute('aria-label', labels.volume);
    musicSlider.setAttribute('aria-label', musicLabel);
    effectsSlider.setAttribute('aria-label', effectsLabel);
    mixerToggle.setAttribute('aria-label', mixerLabel);
    mixerToggle.title = mixerLabel;
    audioPanel.setAttribute('aria-label', mixerLabel);
    if (!mixerCompatible) {
        const hint = 'Outdated audio module. Hard reload this tab (Ctrl+Shift+R).';
        audioPanel.title = hint;
        mixerToggle.title = hint;
        musicSlider.disabled = true;
        effectsSlider.disabled = true;
        console.warn('CIV2_T017_STALE_AUDIO_MODULE:', hint);
    }
    function setMixerOpen(open) {
        const shown = !!open && !browserToolbar.collapsed;
        audioPanel.hidden = !shown;
        mixerToggle.setAttribute('aria-expanded', String(shown));
    }
    mixerToggle.addEventListener('click', () => setMixerOpen(audioPanel.hidden));
    document.addEventListener('click', (e) => {
        if (!mixerToggle.parentElement.contains(e.target))
            setMixerOpen(false);
    });
    controls.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && !audioPanel.hidden) {
            setMixerOpen(false);
            mixerToggle.focus();
        }
    });
    function syncAudioControls() {
        audioSlider.value = String(browserAudio.level);
        audioLevel.textContent = browserAudio.level + '%';
        if (mixerCompatible) {
            musicSlider.value = String(browserAudio.musicLevel);
            $('audio-music-level').textContent = browserAudio.musicLevel + '%';
            effectsSlider.value = String(browserAudio.effectsLevel);
            $('audio-effects-level').textContent = browserAudio.effectsLevel + '%';
        } else {
            // Keep the previous sliders stable when Master moves.
            $('audio-music-level').textContent = '—';
            $('audio-effects-level').textContent = '—';
        }
        const muted = browserAudio.muted;
        $('audio-waves').style.display = muted ? 'none' : '';
        $('audio-slash').style.display = muted ? '' : 'none';
        const action = muted ? labels.unmute : labels.mute;
        audioMute.setAttribute('aria-label', action);
        audioMute.title = action;
        audioMute.setAttribute('aria-pressed', String(muted));
    }
    audioSlider.addEventListener('input', () => {
        browserAudio.setLevel(Number(audioSlider.value));
        syncAudioControls();
    });
    musicSlider.addEventListener('input', () => {
        if (!mixerCompatible) return;
        browserAudio.setMusicLevel(Number(musicSlider.value));
        syncAudioControls();
    });
    effectsSlider.addEventListener('input', () => {
        if (!mixerCompatible) return;
        browserAudio.setEffectsLevel(Number(effectsSlider.value));
        syncAudioControls();
    });
    audioMute.addEventListener('click', () => {
        browserAudio.setMuted(!browserAudio.muted);
        syncAudioControls();
    });
    syncAudioControls();
    const syncFullscreen = () => {
        const on = document.fullscreenElement === game;
        fullscreen.textContent = t(on ? 'web.exit_fullscreen' : 'web.enter_fullscreen');
        fullscreen.setAttribute('aria-pressed', String(on));
    };
    fullscreen.disabled = !document.fullscreenEnabled || typeof game.requestFullscreen !== 'function';
    fullscreen.addEventListener('click', async () => {
        try {
            if (document.fullscreenElement)
                await document.exitFullscreen();
            else
                await game.requestFullscreen();
        } catch (e) {
            console.warn('Fullscreen request denied:', e);
        }
        syncFullscreen();
        canvas.focus();
    });
    document.addEventListener('fullscreenchange', syncFullscreen);
    syncFullscreen();
}

// One-time first-play choice, kept outside native game files and saves.
function firstGraphicsDialog(available) {
    const dialog = $('graphics-choice-dialog');
    const classic = $('graphics-first-classic'), hd = $('graphics-first-hd');
    hd.disabled = !available;
    $('graphics-first-unavailable').hidden = available;
    dialog.showModal();
    return new Promise((resolve) => {
        const choose = (mode) => {
            classic.onclick = hd.onclick = null;
            dialog.close();
            resolve(mode);
        };
        classic.onclick = () => choose('classic');
        hd.onclick = () => choose('hd');
        dialog.oncancel = (e) => e.preventDefault();
    });
}

async function graphicsControls(store) {
    const select = $('graphics-mode');
    select.value = graphicsFromQuery(location.search) ||
        (await store.getMeta(GRAPHICS_PREFERENCE_KEY)) || 'classic';
    const dialog = $('graphics-choice-dialog');
    dialog.addEventListener('keydown', (e) => e.stopPropagation());
    dialog.addEventListener('keyup', (e) => e.stopPropagation());
    select.addEventListener('change', async () => {
        const choice = select.value;
        const old = graphicsFromQuery(location.search) ||
            (await store.getMeta(GRAPHICS_PREFERENCE_KEY)) || 'classic';
        if (running && !confirm(t('web.graphics_switch_confirm'))) {
            select.value = old;
            $('screen').focus();
            return;
        }
        // Flush only files the game has already written: no false autosave.
        await window.civ2Flush?.();
        await store.setMeta(GRAPHICS_PREFERENCE_KEY, choice);
        const url = new URL(location.href);
        url.searchParams.set('hd', hdArg(choice));
        location.assign(url.href);
    });
}

// ---- the HD graphics' art (hdpack.js), as CIV.INI asks for it (options.js) ----

let pinP = null;
const pin = () => pinP || (pinP = fetch('hd-pack.json').then((r) => r.json()));
const latin = new TextDecoder('windows-1252');
const MB = (n) => Math.round(n / 1e6);

// CIV.INI as the game has it in its folder (any case), or where it will write it
function iniOf(entries) {
    const e = entries.find(([k]) => /^civ\.ini$/i.test(k));
    return {name: e ? e[0] : 'CIV.INI', text: e ? latin.decode(e[1].data) : ''};
}

// CIV.INI's bytes with [OpenCiv2] key=value (its other bytes as they are)
function iniBytesSet(bytes, key, value) {
    let s = '';
    for (const b of bytes)
        s += String.fromCharCode(b);
    return Uint8Array.from(iniSet(s, 'OpenCiv2', key, value), (c) => c.charCodeAt(0));
}
const iniLanguage = (bytes) => (iniGet(latin.decode(bytes || new Uint8Array(0)), 'OpenCiv2', 'Language') || '').trim();

async function artInfo(store) {
    const [info, p] = await Promise.all([store.hdGet('info'), pin()]);
    if (isT015Pin(p)) return productionHd.availability(store,p);
    return info && info.sha256 === p.pack_sha256 ? info : null;
}

// The art downloaded from the site (where it has it: make web HD=1),
// checked and kept in this browser, its progress said: when the game's
// OpenCiv2 Options chose HD graphics and the page was loaded again for them
// -> 1, or 0 (why said, HD graphics off this time)
async function getArt(store, site) {
    const progress = (doing) => (done, total) =>
        status(t('web.hd_progress', doing, MB(done), MB(total || site.size)));
    try {
        const p = await pin();
        const b = await download(site.size, {progress: progress(t('web.hd_downloading'))});
        const pack = await packFrom(b, p, {progress: (phase, d, tt) => progress(t('web.hd_checking'))(d, tt)});
        if (navigator.storage && navigator.storage.estimate) {
            const {usage, quota} = await navigator.storage.estimate();
            if (quota && quota - usage < pack.length)
                throw new Error(t('web.hd_no_room', MB(quota - usage)));
        }
        await keepPack(store, pack, p, {progress: progress(t('web.hd_keeping'))});
        return 1;
    } catch (e) {
        console.error(e);
        status(t('web.hd_off', e.message));
        if (!await artInfo(store).catch(() => null))
            await store.hdClear().catch(() => {});
        return 0;
    }
}

// What a start needs from the site, fetched at once, alongside the stored
// files: the module (compiled as it downloads), the fonts, the art's pin
let siteP = null;
function fromSite() {
    if (!siteP) {
        const compile = async () => {
            try {
                return await WebAssembly.compileStreaming(fetch('civ2.wasm'));
            } catch (e) {
                // (a server that does not say application/wasm)
                const r = await fetch('civ2.wasm');
                if (!r.ok)
                    throw new Error('civ2.wasm: ' + r.status);
                return WebAssembly.compile(await r.arrayBuffer());
            }
        };
        siteP = {wasm: mark('wasm', compile()),
                 fonts: mark('fonts', Promise.all([fetchGz('data/fonts_win.bin.gz'), fetchGz('data/fonts_win_aa.bin.gz')])),
                 pin: pin()};
        // (a failure is met where it is awaited)
        for (const p of Object.values(siteP))
            p.catch(() => {});
    }
    return siteP;
}

// ---- the game from the site itself (make web GAME=1: game/index.json) ----

// The site's copy of the game, or null: {core: {size, files}, files: [[path, size]]}
let siteGameP = null;
// BYO-only static builds deliberately have no game/ directory. The build
// stamps this bit in index.html so the browser never generates a harmless
// but noisy 404 merely to discover that there is no bundled game.
const siteGame = () => siteGameP || (siteGameP =
    siteBundlesGame(document)
        ? fetch('game/index.json', {cache: 'no-cache'})
            .then((r) => (r.ok ? r.json() : null)).catch(() => null)
        : Promise.resolve(null));

// A first visit to such a site: its copy kept in this browser, without
// asking (the set-up page's choice is not shown: ?setup shows it), on one
// progress bar: game/core.zip and the files beside it (game/files: the
// music, the animated advisors), downloaded, then unpacked and kept.  On
// later visits, those files the kept game lacks (a site that has added
// them since): so that the game never waits on the site while it plays.
const installProgress = (step, frac) => {
    const pct = Math.max(0, Math.min(100, Math.floor(frac * 100)));
    $('install-step').textContent = step;
    $('install-fill').style.width = `calc((100% - 6px) * ${pct / 100})`;
    $('install-pct').textContent = pct + '%';
    $('install-bar').setAttribute('aria-valuenow', pct);
    window.civ2Status = step;
};
const MB1 = (n) => (n / 1e6).toFixed(1);
// (of the bar: the download, then the files unpacked and kept)
const DOWNLOAD = 0.9;
async function installFromSite(store, g, first) {
    const have = first ? new Set() : new Set((await store.keys()).map((k) => k.toUpperCase()));
    const extra = (g.files || []).filter(([path]) => !have.has(path.toUpperCase()));
    if (!first && !extra.length)
        return;
    $('loading').hidden = true;
    $('install').hidden = false;
    // ("the first visit only": not on a later one's top-up)
    $('install').querySelector('[data-t="web.install_note"]').hidden = !first;
    const total = (first ? g.core.size : 0) + extra.reduce((n, [, size]) => n + size, 0) || 1;
    let done = 0;
    const shown = () => installProgress(t('web.install_download', MB1(done), MB1(total)), DOWNLOAD * done / total);
    shown();
    const get = async (url) => {
        const r = await fetch(url);
        if (!r.ok)
            throw new Error(url + ': ' + r.status);
        const parts = [], reader = r.body.getReader();
        for (;;) {
            const {done: end, value} = await reader.read();
            if (end)
                break;
            parts.push(value);
            done += value.length;
            shown();
        }
        return new Uint8Array(await new Blob(parts).arrayBuffer());
    };
    const core = first ? get('game/core.zip') : null;
    // (the others a few at a time, beside it)
    const got = new Array(extra.length);
    let next = 0;
    const worker = async () => {
        while (next < extra.length) {
            const k = next++;
            got[k] = {name: extra[k][0], data: await get('game/files/' + extra[k][0].split('/').map(encodeURIComponent).join('/'))};
        }
    };
    await Promise.all([core, ...[0, 1, 2].map(worker)]);
    const keep = (n, of) => installProgress(t('web.install_keep', n, of), DOWNLOAD + (1 - DOWNLOAD) * n / of);
    if (!first) {
        keep(0, got.length);
        await store.putMany(got.map((f) => [f.name, f.data, Date.now()]));
        const meta = await store.getMeta('game');
        if (meta && meta.names)
            await store.setMeta('game', {...meta, names: [...meta.names, ...got.map((f) => f.name)]});
        keep(got.length, got.length);
        return;
    }
    let k = 0;
    const count = (g.core.files || 1) + got.length;
    const files = (await unzip((await core).buffer, () => {
        k++;
        if (k % 8 === 0)
            installProgress(t('web.install_unpack', k, count), DOWNLOAD + (1 - DOWNLOAD) * 0.5 * k / count);
    })).map((f) => ({name: f.name, data: f.data})).concat(got);
    if (!await importFiles(store, files, (n, of) => keep(n, of)))
        throw new Error(window.civ2Status);
    keep(files.length, files.length);
}

// The first click goes to a browser button, never to the game's movie window
// (which treats a click as SKIP). A running WebAudio context is passed into the
// later WASM host; constructing it only after asynchronous startup is too late
// for Chrome/Edge autoplay restrictions.
function unlockOpeningAudio() {
    const gate = $('intro-gate'), button = $('intro-start');
    gate.hidden = false;
    $('loading').hidden = true;
    button.focus();
    return new Promise((resolve) => {
        button.onclick = async () => {
            button.disabled = true;
            let audio = null, ready = false;
            try {
                audio = new AudioContext();
                // resume() is invoked during the actual button click. Do not
                // start an audio-clocked AVI until WebAudio is RUNNING.
                ready = await resumeOpeningAudioContext(audio);
            } catch (e) {
                console.warn('Opening audio unavailable:', e);
            }
            if (!ready) {
                console.warn('Opening audio did not start: playing the original movie using its wall clock without sound');
                if (audio)
                    audio.close().catch(() => {});
                audio = null;
            }
            button.onclick = null;
            button.disabled = false;
            gate.hidden = true;
            resolve(audio);
        };
    });
}

async function play(store) {
    // (the game files and saved games kept for good: without this the browser
    // may clear them when disk space runs low, Safari after a week unused)
    if (navigator.storage && navigator.storage.persist)
        navigator.storage.persist().catch(() => {});
    $('setup').hidden = true;
    $('install').hidden = true;
    $('game').hidden = false;
    $('loading').hidden = false;
    status(t('web.loading_files'));
    const t0 = performance.now();
    const site = fromSite();
    const siteHdP = siteArt(), keptP = artInfo(store).catch(() => null);
    const fs = new MemFS();
    // CIV.INI first (a moment): the HD graphics' art, when wanted, read
    // alongside the other files
    const query = new URLSearchParams(location.search), args = ['civ2', GAME];
    const iniName = (await store.keys()).find((k) => /^civ\.ini$/i.test(k));
    const ini = iniOf(iniName ? [[iniName, await store.get(iniName)]] : []).text;
    const [siteAvailable, cacheAvailable] = await Promise.all([siteHdP, keptP]);
    const graphics = await resolveGraphicsPreference(store, location.search,
        !!(siteAvailable || cacheAvailable), firstGraphicsDialog);
    $('graphics-mode').value = graphics;
    if (!query.has('hd'))
        query.set('hd', hdArg(graphics));
    const hd = hdWanted(ini, query.get('hd')) >= 0;
    // (the art: where the site has it, for the game's OpenCiv2 Options; kept
    // in this browser once downloaded, used then even where the site has none)
    const siteHd = await siteHdP;
    let kept = await keptP;
    const artPin = hd ? await site.pin.catch(() => null) : null;
    const productionAtlas = isT015Pin(artPin);
    if (hd && !productionAtlas && !kept && siteHd && await getArt(store, siteHd))
        kept = await artInfo(store).catch(() => null);
    const packP = hd && (kept || (productionAtlas && siteHd)) ? mark('hd', productionAtlas
        ? productionHd.load(store, artPin, siteHd, {
            progress: (done,total) => status(t('web.hd_progress',t('web.hd_downloading'),MB(done),MB(total))),
            report: r => { window.civ2PrunedOnly=r; timing.packMs=r.packMs; timing.packChunks=Math.ceil(r.packBytes/(4<<20)); },
        }) : site.pin.then((p) => loadPack(store, p, timing))).catch((e) => {
        console.error(e);
        return null;
    }) : null;
    const [entries, [fonts, fontsAa]] = await Promise.all([mark('files', store.all()), site.fonts]);
    for (const [k, v] of entries)
        fs.put(GAME + '/' + k, v.data, v.mtime);
    fs.mkdirs(GAME);
    // ?lang=CODE: the game's language too, as its OpenCiv2 Options have it
    // (CIV.INI [OpenCiv2] Language=, in the game's files; kept in this
    // browser only when the game changes it: the language the player had
    // before stays theirs, for a visit without ?lang)
    const iniPath = GAME + '/' + (iniName || 'CIV.INI');
    let urlLang = null, gameIni = ini;
    if (urlLanguage()) {
        urlLang = {code: pageLang, before: iniGet(ini, 'OpenCiv2', 'Language') || 'Auto'};
        fs.put(iniPath, iniBytesSet(fs.get(iniPath) || new Uint8Array(0), 'Language', pageLang));
        gameIni = latin.decode(fs.get(iniPath));
    }
    // OpenCiv2's English of the game's text files the player's game lacks
    // (data/text: the game reads them where it has none of its own)
    try {
        const have = new Set(entries.map(([k]) => k.toUpperCase()));
        const names = await fetch('data/text/index.json').then((r) => (r.ok ? r.json() : []));
        const missing = names.filter((n) => !have.has(n));
        const files = await Promise.all(missing.map((n) => fetchGz('data/text/' + n + '.gz')));
        missing.forEach((n, i) => fs.put(DATA + '/text/' + n, files[i]));
    } catch (e) {
        console.warn('OpenCiv2 texts:', e);
    }
    fs.put(DATA + '/fonts_win.bin', fonts);
    fs.put(DATA + '/fonts_win_aa.bin', fontsAa);
    // the translations (the game's Language choice lists them; Auto is
    // English), and, whatever the language, the font files of characters
    // beyond Windows-1252 (text.c draws them: a UTF-8 translation's, and
    // each language's own name in the Language list; other code pages'
    // letters it makes from the fonts above)
    const gameLang = await gameLanguage(gameIni);
    for (const [code, bytes] of gameLang.files)
        fs.put(DATA + '/lang/' + code + '.txt', bytes);
    try {
        const names = await fetch('data/fonts/index.json').then((r) => (r.ok ? r.json() : []));
        const files = await Promise.all(names.map((n) => fetchGz('data/fonts/' + n + '.gz')));
        names.forEach((n, i) => fs.put(DATA + '/fonts/' + n, files[i]));
    } catch (e) {
        console.warn('no font files', e);
    }
    // HD graphics (?hd=N as --hd=N, else CIV.INI's choice): the art the
    // game draws, where hd.c looks for it (CIV2_DATA/hd)
    if (query.has('hd'))
        args.push('--hd=' + (query.get('hd') || '1'));
    // (sharp text and interface: ?sharp=0 off, as --sharp=0; else CIV.INI's)
    if (query.has('sharp'))
        args.push('--sharp=' + (query.get('sharp') || '1'));
    window.civ2Hd = null;
    if (hd) {
        const since = performance.now();
        status(t('web.loading_hd'));
        const pack = await packP;
        if (pack)
            fs.put(DATA + '/hd/atlas-hd.pack', pack);
        window.civ2Hd = {packBytes: pack ? pack.length : 0, loadMs: Math.round(performance.now() - since)};
        if (!pack)
            console.warn('HD graphics: the art is not in this browser');
    }
    // what the game writes, kept: at once when a file is closed, renamed or
    // removed (a saved game is safe as soon as the game has written it),
    // else a second after the last write to a file still open
    const dirty = new Map();
    let timer = 0;
    const flush = async () => {
        timer = 0;
        const now = [...dirty];
        dirty.clear();
        const put = [];
        for (const [path, removed] of now) {
            const rel = path.slice(GAME.length + 1);
            const data = fs.get(path);
            if (removed || !data)
                await store.remove(rel);
            else if (urlLang && path.toLowerCase() === iniPath.toLowerCase() && iniLanguage(data) === urlLang.code)
                put.push([rel, iniBytesSet(data, 'Language', urlLang.before), Date.now()]);
            else
                put.push([rel, data.slice(), Date.now()]);
        }
        if (put.length)
            await store.putMany(put);
    };
    fs.onchange = (path, removed, partial) => {
        if (!path.startsWith(GAME + '/') || /\.log$/i.test(path))
            return;
        dirty.set(path, removed);
        if (!partial) {
            clearTimeout(timer);
            flush();
        } else if (!timer) {
            timer = setTimeout(flush, 1000);
        }
    };
    window.civ2Fs = fs;
    running = fs;
    window.civ2Flush = () => (timer ? (clearTimeout(timer), flush()) : Promise.resolve());
    window.addEventListener('pagehide', () => window.civ2Flush());
    // A movie with sound needs a real browser activation. Do not consume
    // its first click on the canvas: the native AVI handler would skip it.
    // No gate is shown when the locally imported OPENING.AVI is absent.
    // HD art is enabled only after the local HD pack successfully loads.
    // Unlike native desktop, Web HD may play the owned opening when present:
    // it explicitly opts in below, after the browser audio gesture gate.
    const hdArtAvailable = hd && !!window.civ2Hd?.packBytes;
    // The authenticated Worker supplies both immutable pins only to an
    // authorized HTTPS session. That trusted contract, not a query string or
    // original AVI entry, selects standalone playback on the Public Demo.
    const remoteMedia = hostedMediaPin(document,location.origin);
    const remoteAudio = hostedAudioPin(document,location.origin);
    const hostedStandalone = !!remoteMedia;
    // Local loopback remains an explicit owner-only test path.
    const localReplayMediaTest = window.civ2TestStandaloneMedia === true &&
        ['localhost','127.0.0.1'].includes(location.hostname) &&
        query.get('mediaStandalone') === '1';
    const localStandalone = !hostedStandalone && (!window.civ2Test || localReplayMediaTest) &&
        ['localhost','127.0.0.1'].includes(location.hostname) && query.get('media')!=='original' &&
        (query.get('openingStandalone')==='1'||query.get('mediaStandalone')==='1') &&
        !['openingNative','councilShadow','councilEra','councilRender','councilStateOnly','mediaPack'].some(k=>query.has(k));
    const standaloneRequested = hostedStandalone || localStandalone;
    let standalonePair=null;
    if(standaloneRequested&&!skipBrowserOpening(location.search)){
        let range=null;
        try{
            range=await openLocalRangePack(hostedStandalone?
                {hosted:remoteMedia,timeoutMs:30000}:{standaloneLocal:true,timeoutMs:30000});
            standalonePair=await readStandaloneOpening(range,hostedStandalone?{videoPin:remoteMedia}:{});
            window.civ2StandaloneOpening={state:'VERIFIED'};
        }catch(e){window.civ2StandaloneOpening={state:'UNAVAILABLE'};console.warn('Standalone opening:',e.message);}
        finally{range?.dispose();}
    }
    let independentMedia=null;
    if(standaloneRequested&&(hostedStandalone||query.get('mediaStandalone')==='1')){
        let video=null,audio=null;
        try{
            let pin,videoPin;
            if(hostedStandalone){
                if(!remoteAudio)throw Error('HOSTED_AUDIO_PIN_MISSING');
                pin=remoteAudio;videoPin=remoteMedia;
                video=await openLocalRangePack({hosted:remoteMedia,timeoutMs:30000});
                audio=await openLocalRangePack({hostedAudio:remoteAudio,timeoutMs:30000});
            }else{
                const m=/^([a-f0-9]{64}):([1-9][0-9]{0,9})$/.exec(query.get('mediaAudio')||'');
                if(!m)throw Error('MODERN_AUDIO_PIN');
                pin={sha:m[1],size:Number(m[2])};
                video=await openLocalRangePack({standaloneLocal:true,timeoutMs:30000});
                audio=await openLocalRangePack({standaloneAudio:pin,timeoutMs:30000});
            }
            independentMedia=createIndependentPlayer(await readIndependentDirectory(video,audio,pin,{videoPin}),{
                onError:(id,error)=>{
                    if(query.get('intro')==='diagnose')
                        window.civ2ModernMediaFailure={id,reason:String(error?.message||error||'unknown').slice(0,160)};
                }
            });
            window.civ2StandaloneMedia={state:'VERIFIED_DIRECTORY'};
            const updateV4Progress=p=>{
                const panel=$('media-download');
                if(!panel)return;
                if(p.state==='complete'){panel.hidden=true;return;}
                panel.hidden=false;
                const pct=p.total?Math.min(100,p.loaded/p.total*100):0;
                $('media-download-fill').style.width=pct.toFixed(1)+'%';
                $('media-download-bar').setAttribute('aria-valuenow',String(Math.round(pct)));
                const mb=n=>(n/1048576).toFixed(1)+' MB';
                $('media-download-text').textContent=p.state==='failed'
                    ? 'V4 download incomplete · '+mb(p.loaded)+' / '+mb(p.total)
                    : 'V4 '+mb(p.loaded)+' / '+mb(p.total)+' · '+(p.elapsedMs/1000).toFixed(1)+'s';
            };
            independentMedia.prefetchAudio(updateV4Progress).catch(e=>{
                window.civ2StandaloneMedia={state:'PREFETCH_FAILED',reason:String(e?.message||e).slice(0,80)};
            });
        }catch(e){video?.dispose();audio?.dispose();window.civ2StandaloneMedia={state:'UNAVAILABLE'};
            console.warn('Standalone media:',e.message);}
    }
    const introNeedsGesture = standaloneRequested ? !!(standalonePair||independentMedia) :
        openingVideoNeedsGesture(entries, hdArtAvailable, location.search);
    const hdMovieOptIn = hdArtAvailable && introNeedsGesture;
    // Diagnostics record booleans/states only: no game filenames, bytes, save
    // names or local E: paths. The owner can inspect window.civ2Intro in
    // DevTools even if a modal AVI remains black before the main menu.
    window.civ2Intro = {
        ownedOpeningPresent: openingVideoPresent(entries),
        hdArtAvailable,
        hdMovieOptIn,
        skipRequested: skipBrowserOpening(location.search),
        gestureRequired: introNeedsGesture,
        audio: introNeedsGesture ? 'pending' : 'not-required'
    };
    const introAudio = introNeedsGesture ? await unlockOpeningAudio() : null;
    window.civ2Intro.audio = !introNeedsGesture ? 'not-required'
        : introAudio ? 'running' : 'silent-fallback';
    status(t('web.starting', Math.round(performance.now() - t0)));
    const canvas = $('screen');
    canvas.focus();
    // (the platform's log: ?log, in the console)
    // (Auto, the system's language: English)
    const env = {CIV2_DATA: DATA, CIV2_SYSTEM_LANG: 'en'};
    if (query.get('customLang') !== '1')
        env.CIV2_PREFER_SITE_LANG = '1';
    if (query.get('langTrace') === '1')
        env.CIV2_LANG_TRACE = '1';
    if (query.get('cityTrace') === '1')
        env.CIV2_CITY_TRACE = '1';
    if (query.get('cityTrace') === '1' && query.get('cityTraceDetail') === '1')
        env.CIV2_CITY_TRACE_DETAIL = '1';
    // If the user's browser denied the Play gesture, do not give the AVI a
    // permanently suspended audio clock. The existing native no-sound
    // fallback keeps the *movie* running on wall time (no silent movie skip).
    if (introNeedsGesture && !introAudio)
        env.CIV2_NOSOUND = '1';
    // Browser-only explicit escape hatch; playable opening is the goal.
    // ?intro=diagnose logs local decode/presentation failures to DevTools.
    if (skipBrowserOpening(location.search))
        env.CIV2_SKIP_OPENING = '1';
    // Original HD native art mode skips AVI. Override only for the browser
    // with a locally owned video and audio-gesture/fallback prepared. Never
    // set this for missing media or explicit ?intro=skip.
    if (hdMovieOptIn)
        env.CIV2_BROWSER_HD_OPENING = '1';
    // Legacy T025 source-AVI-keyed shadow path remains available only when
    // the authenticated Worker has not selected the independent dual-pin mode.
    const automaticMedia = !standaloneRequested && !window.civ2Test &&
        (remoteMedia || ['localhost','127.0.0.1'].includes(location.hostname)) &&
        query.get('media') !== 'original' &&
        !['openingNative','councilShadow','councilEra','councilRender','councilStateOnly','mediaPack'].some(k=>query.has(k));
    const packSource = automaticMedia && !standaloneRequested ? chooseOpeningSource(entries) : null;
    const openingSource = !standaloneRequested && (automaticMedia || query.get('openingNative') === '1') && introNeedsGesture && introAudio && !window.civ2Test
        ? chooseOpeningSource(entries) : null;
    if (openingSource && !standaloneRequested) env.CIV2_T025_OPENING_NATIVE = '1';
    // Even if preparation failed, do not depend on original AVI in explicit
    // standalone mode; native will continue safely if the callback is absent.
    if(standaloneRequested)env.CIV2_T015_STANDALONE_OPENING='1';
    if(standaloneRequested&&(hostedStandalone||query.get('mediaStandalone')==='1'))env.CIV2_T015_INDEPENDENT_MEDIA='1';
    const introDiagnose = new URLSearchParams(location.search).get('intro') === 'diagnose';
    const councilTrace = new URLSearchParams(location.search).get('councilTrace') === '1';
    const memoryTrace = new URLSearchParams(location.search).get('memoryTrace') === '1';
    const perfTrace = new URLSearchParams(location.search).get('perfTrace') === '1';
    if(query.get('throneBatch')==='1'&&!window.civ2Test&&['localhost','127.0.0.1'].includes(location.hostname))
        env.CIV2_T025_THRONE_BATCH='1';
    if (introDiagnose)
        env.CIV2_LOG_VIDEO = '1';
    if (councilTrace)
        env.CIV2_LOG_COUNCIL = '1';
    // A diagnostic trace must not be redirected to /dev/null.
    if (!introDiagnose && !councilTrace && !new URLSearchParams(location.search).has('log'))
        env.CIV2_HOOK_LOG = '/dev/null';
    // (tests, src/web/test/smoke.mjs: files and settings of a replay)
    if (window.civ2Test)
        await window.civ2Test(fs, env);
    let code, councilClip=null, openingPair=null;
    let bundled=false;
    const councilRender=automaticMedia||query.get('councilRender')==='1';
    const councilEra=query.get('councilEra')??(['2','3'].includes(query.get('mediaPack'))?'auto':'0');
    try {
        // No picker or experimental UI in normal mode. Missing/mismatched pack
        // simply preserves the original game path, including intro=skip.
        if(standaloneRequested){
            // Opening only: Council and remaining AVI events are NOT migrated.
            window.civ2MediaMode=independentMedia?'standalone-events':hostedStandalone?'standalone-events-unavailable':'standalone-opening-only';
        }
        else if(automaticMedia){
            bundled=true;
            let file=null;
            try{
                if(!packSource||typeof VideoDecoder!=='function')throw Error('LOCAL_PACK_UNAVAILABLE');
                file=await openLocalRangePack({hosted:remoteMedia,timeoutMs:remoteMedia?30000:5000});
                const pack=await readLazyMediaPack(file,packSource,{extended:true});
                councilClip=pack.council;openingPair=openingSource?pack.opening:null;
                env.CIV2_T025_COUNCIL_SHADOW='1';env.CIV2_T025_COUNCIL_ERA='auto';
                env.CIV2_T025_EXTENDED_MEDIA='1';env.CIV2_T025_COUNCIL_RENDER='1';
                env.CIV2_T025_COUNCIL_STATE_ONLY='1';
                window.civ2MediaMode='modern';
            }catch{file?.dispose();window.civ2MediaMode='original';}
            if(!openingPair)delete env.CIV2_T025_OPENING_NATIVE;
        }
        // Explicit local diagnostic only, never the ordinary startup prompt.
        else if (query.get('councilShadow') === '1' && (/^[012]$/.test(councilEra)||(councilEra==='auto'&&['2','3'].includes(query.get('mediaPack')))) && !window.civ2Test && ['localhost','127.0.0.1'].includes(location.hostname)) {
            const councilSource=chooseCouncilSource(entries,Number(councilEra));
            if(openingSource&&['1','2','3'].includes(query.get('mediaPack'))){
                bundled=true;
                const pack=await chooseLocalMediaPack(openingSource,councilSource,pageLang,Number(councilEra),councilEra==='auto',query.get('mediaPack')==='3');
                openingPair=pack?.opening??null;councilClip=pack?.council??null;
                if(!openingPair)delete env.CIV2_T025_OPENING_NATIVE;
            }else councilClip=await chooseLocalCouncilShadow(councilSource,pageLang,Number(councilEra),councilRender);
            if(councilClip){env.CIV2_T025_COUNCIL_SHADOW='1';env.CIV2_T025_COUNCIL_ERA=councilEra;if(query.get('mediaPack')==='3')env.CIV2_T025_EXTENDED_MEDIA='1';if(councilRender){env.CIV2_T025_COUNCIL_RENDER='1';if(query.get('councilStateOnly')==='1')env.CIV2_T025_COUNCIL_STATE_ONLY='1';}}
        }
        window.civ2Stats = {};
        const gameOptions = {wasm: site.wasm, fs, audioContext: introAudio, councilClip, independentMedia, councilRender:!!councilClip&&councilRender,
                              audioVolume: browserAudio, councilTrace, memoryTrace, perfTrace,
                              openingVideo: standaloneRequested ? (standalonePair ? geometry => {
                                  const prepared=standalonePair;standalonePair=null;
                                  return playNativeOpening({source:null,volume:browserAudio,lang:pageLang,geometry,
                                      store:null,prepared,automatic:true,standalone:true});
                              } : null) : openingSource && (!bundled||openingPair) ? geometry => {
                                  const prepared=openingPair;openingPair=null;
                                  if(bundled&&!prepared)return 0;
                                  return playNativeOpening({source: openingSource, volume: browserAudio, lang: pageLang, geometry, store:bundled?null:store, prepared, automatic:automaticMedia});
                              } : null,
                              onFrame: () => {
                                  timing.frame = Math.round(performance.now());
                                  $('loading').hidden = true;
                              }, canvas, args, env, messageBox, codepage: gameLang.codepage,
                              stats: window.civ2Stats, relay: relayAddress,
                              onRelayUnreachable: relayUnreachable,
                              // (the game's OpenCiv2 Options: where the art is, and their restart:
                              // the page loaded again, into the game, without what would override them;
                              // ?lang= the game's language now, where the game changed it)
                              hdArt: {kept: kept ? kept.size : 0, siteSize: siteHd ? siteHd.size : 0},
                              restart: async () => {
                                  await window.civ2Flush();
                                  const u = new URL(location.href);
                                  for (const k of ['setup', 'hd', 'sharp'])
                                      u.searchParams.delete(k);
                                  const now = iniLanguage(fs.get(iniPath));
                                  if (!urlLang || now !== urlLang.code)
                                      withLanguage(u, now);
                                  location.replace(u.href);
                              }};
        councilClip=null;
        code=await runGame(gameOptions);
        status(code ? t('web.ended_code', code) : t('web.ended'));
    } catch (e) {
        console.error(e);
        status(t('web.stopped', e.message));
    }
    openingPair=null;councilClip=null;standalonePair=null;independentMedia?.dispose();independentMedia=null;
    await window.civ2Flush();
    if (introAudio)
        await introAudio.close().catch(() => {});
    running = null;
    $('game').hidden = true;
    showSetup(store, true);
}

// The game's language (as src/game/lang.cpp chooses it: CIV.INI's
// Language=, ?lang='s where the URL has it; Auto: English) and the site's translation files
// -> {files: [[code, bytes]], codepage: the game's language's}
async function gameLanguage(ini) {
    const list = await languages();
    const files = (await Promise.all(list.map(async (l) => [l.code, await langFile(l.code)])))
        .filter(([, b]) => b);
    const set = (iniGet(ini, 'OpenCiv2', 'Language') || '').trim();
    const code = set && !/^auto$/i.test(set) ? (/^en\b/i.test(set) ? 'en' : match(set, list)) : 'en';
    const own = files.find(([c]) => c === code);
    return {files, codepage: own ? parseLang(own[1]).codepage : 'windows-1252'};
}

// The page's Language choice: English, the site's translations; the
// URL's ?lang= (kept by a reload or a bookmark), the page loaded again in it
async function languageChoice() {
    const list = await languages();
    const sel = $('language');
    $('language-row').hidden = !list.length;
    sel.textContent = '';
    const add = (value, label) => {
        const o = document.createElement('option');
        o.value = value;
        o.textContent = label;
        sel.append(o);
    };
    add('en', 'English');
    for (const l of list)
        add(l.code, l.name);
    sel.value = pageLang;
    sel.onchange = () => {
        history.replaceState(null, '', withLanguage(new URL(location.href), sel.value).href);
        location.reload();
    };
}

async function showSetup(store, ended = false) {
    $('loading').hidden = true;
    $('setup').hidden = false;
    const have = await store.count() > 0;
    $('have').hidden = !have;
    $('play').onclick = () => play(store);
    $('forget').onclick = async () => {
        if (confirm(t('web.forget_confirm'))) {
            await store.clear();
            await store.hdClear();
            showSetup(store);
        }
    };
    if (!ended)
        status('');
    window.civ2Setup = true;
}

async function main() {
    pageLang = await pageLanguage();
    await useLanguage(pageLang);
    displayControls();
    await languageChoice();
    if (!window.WebAssembly || !window.indexedDB || !window.DecompressionStream) {
        status(t('web.no_browser'));
        return;
    }
    // (a later visit: what the game needs from the site, at once)
    const setup = new URLSearchParams(location.search).has('setup');
    if (!setup)
        fromSite();
    const store = await mark('store', openStore(() =>
        status(t('web.other_tab'))));
    savesControls(store);
    installTerrainGuide(store, pageLang);
    await graphicsControls(store);
    // (the relay's dialog keeps the keys from the game)
    const rd = $('relay-dialog');
    rd.addEventListener('keydown', (e) => e.stopPropagation());
    rd.addEventListener('keyup', (e) => e.stopPropagation());
    rd.addEventListener('close', () => $('screen').focus());
    window.civ2Relay = {address: relayAddress, unreachable: relayUnreachable};     // (the tests)
    const chosen = async (files) => {
        try {
            if (await importFiles(store, files))
                await showSetup(store, true);
        } catch (e) {
            console.error(e);
            status(t('web.copy_failed', e.message));
        }
    };
    // the one button: a folder (the installed game or the CD) or files (a
    // .zip of the folder, or a disc image's .cue and .bin), from its menu
    const menu = $('choose-menu'), choose = $('choose');
    const showMenu = (on) => {
        menu.hidden = !on;
        choose.setAttribute('aria-expanded', on);
    };
    choose.onclick = (e) => {
        e.stopPropagation();
        showMenu(menu.hidden);
        if (!menu.hidden)
            $('choose-folder').focus();
    };
    document.addEventListener('click', () => showMenu(false));
    menu.onkeydown = (e) => {
        if (e.key === 'Escape') {
            showMenu(false);
            choose.focus();
        }
    };
    $('choose-folder').onclick = () => $('folder').click();
    $('choose-files').onclick = () => $('files').click();
    $('folder').onchange = (e) => {
        const files = [...e.target.files].map((f) => ({name: f.webkitRelativePath || f.name, file: f}));
        e.target.value = '';
        if (files.length) {
            showChosen(files);
            chosen(files);
        }
    };
    $('files').onchange = async (e) => {
        const files = [...e.target.files];
        e.target.value = '';
        if (files.length)
            chosenFiles(files);
    };
    // files (not a folder): a .zip alone, or a disc image's .cue and .bin
    const chosenFiles = async (files) => {
        const zip = files.length === 1 && /\.zip$/i.test(files[0].name) ? files[0] : null;
        showChosen(files.map((f) => ({name: f.name, file: f})));
        try {
            chosen(zip ? await zipFiles(zip) : files.map((f) => ({name: f.name, file: f})));
        } catch (e) {
            status(t('web.read_failed', zip ? zip.name : t('web.the_files'), e.message));
        }
    };
    const drop = $('drop');
    drop.ondragover = (e) => {
        e.preventDefault();
        drop.classList.add('over');
    };
    drop.ondragleave = () => drop.classList.remove('over');
    drop.ondrop = async (e) => {
        e.preventDefault();
        drop.classList.remove('over');
        const items = [...e.dataTransfer.items].map((i) => i.webkitGetAsEntry && i.webkitGetAsEntry()).filter(Boolean);
        if (items.every((it) => it.isFile))
            return chosenFiles([...e.dataTransfer.files]);
        const files = [];
        for (const it of items)
            await entryFiles(it, '', files);
        showChosen(files);
        chosen(files);
    };
    // later visits: straight into the game (?setup: this page first)
    if (!setup && await store.count() > 0) {
        // (the site's music and animated advisors this browser does not
        // have yet: kept now, not read from the site while the game plays)
        const g = await siteGame();
        if (g)
            await installFromSite(store, g, false).catch((e) => console.error(e));
        return play(store);
    }
    // a first visit to a site with the game (make web GAME=1): its copy
    // kept, then the game
    if (!setup && await store.count()===0) {
        try {
            const hosted=hostedPin(document);
            if(hosted){
                $('install').hidden=false;
                await installHostedFirst({pin:hosted,store,origin:location.origin,
                    verifyGame:files=>typeof findGame(files)!=='string',
                    progress:(done,total)=>installProgress(t('web.install_download',MB1(done),MB1(total)),done/total)});
                return play(store);
            }
        } catch(e) {
            console.error(e);$('install').hidden=true;status(t('web.copy_failed',e.message));
            return showSetup(store,true);
        }
    }
    const g = setup ? null : await siteGame();
    if (g) {
        try {
            await installFromSite(store, g, true);
            return play(store);
        } catch (e) {
            console.error(e);
            $('install').hidden = true;
            status(t('web.copy_failed', e.message));
        }
    }
    showSetup(store);
}

// Keep a shared session lock for this page's entire lifetime. Maintenance
// refuses concurrent updated pages; older pages must still be closed by owner.
holdHdGameSession(navigator.locks,main,()=>{
    const zh=/^zh/i.test(new URLSearchParams(location.search).get('lang')||navigator.language||'');
    status(zh?'HD 资源正在维护，请关闭维护页面后刷新游戏。':'HD resources are being maintained. Close the maintenance page and reload.');
});
