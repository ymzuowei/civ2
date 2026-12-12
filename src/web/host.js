// The browser's host for the game's module: the imports src/host/host.h
// describes (as host_sdl.c gives them natively) over a <canvas>, DOM input
// events, WebAudio and an in-page dialog, and the module's run made
// resumable.  The module (tools/build_web.py) is the portable build's
// civ2.wasm passed through Binaryen's asyncify: where the game blocks
// (waiting for input, sleeping, a message box, or busy with only quick looks
// at its input) the module's stack is unwound, the page's event loop runs
// (drawing, input, sound), and the stack is wound back to go on.

import {makeWasi, ExitStatus} from './wasi.js';
import {wasm32Offset, wasm32Bytes, wasm32Words, makeWasm32DataView} from './wasm32.js';
import {makeNet} from './net.js';

const EV = {NONE: 0, QUIT: 1, KEYDOWN: 2, KEYUP: 3, MOTION: 4, BUTTONDOWN: 5, BUTTONUP: 6, EXPOSED: 7, COMMAND: 8,
            WHEEL: 9, RESIZE: 10, CHAR: 11};
const ASYNC_SIZE = 1 << 20;        // the unwound stack's room
const YIELD_MS = 25;               // the longest the game keeps the page busy without a look at its input

// ---- keys: KeyboardEvent -> Windows virtual-key code (as host_sdl.c's vk_of_key) ----

const VK = {Enter: 0x0D, Escape: 0x1B, Backspace: 0x08, Tab: 0x09, Space: 0x20, ArrowUp: 0x26, ArrowDown: 0x28,
            ArrowLeft: 0x25, ArrowRight: 0x27, Home: 0x24, End: 0x23, PageUp: 0x21, PageDown: 0x22, Insert: 0x2D,
            Delete: 0x2E, ShiftLeft: 0xA0, ShiftRight: 0xA1, ControlLeft: 0xA2, ControlRight: 0xA3, AltLeft: 0xA4,
            AltRight: 0xA5, CapsLock: 0x14, NumpadEnter: 0x0D, NumpadAdd: 0x6B, NumpadSubtract: 0x6D,
            NumpadMultiply: 0x6A, NumpadDivide: 0x6F, Minus: 0xBD, Equal: 0xBB, BracketLeft: 0xDB,
            BracketRight: 0xDD, Semicolon: 0xBA, Quote: 0xDE, Backquote: 0xC0, Backslash: 0xDC, Comma: 0xBC,
            Period: 0xBE, Slash: 0xBF};
// the keypad without Num Lock: what its keys are then (e.key)
const KEYPAD_NAV = {Insert: 0x2D, End: 0x23, ArrowDown: 0x28, PageDown: 0x22, ArrowLeft: 0x25, Clear: 0x0C,
                    ArrowRight: 0x27, Home: 0x24, ArrowUp: 0x26, PageUp: 0x21, Delete: 0x2E};

export function vkOf(e) {
    const c = e.code || '';
    if (/^Numpad[0-9]$/.test(c) || c === 'NumpadDecimal') {
        if (/^[0-9.,]$/.test(e.key))
            return c === 'NumpadDecimal' ? 0x6E : 0x60 + +c.slice(6);
        return KEYPAD_NAV[e.key] || (c === 'Numpad5' ? 0x0C : 0);
    }
    if (e.key && e.key.length === 1 && /[a-z0-9]/i.test(e.key))
        return e.key.toUpperCase().charCodeAt(0);
    if (/^Key[A-Z]$/.test(c))
        return c.charCodeAt(3);
    if (/^Digit[0-9]$/.test(c))
        return c.charCodeAt(5);
    if (/^F([1-9]|1[0-2])$/.test(c))
        return 0x70 + +c.slice(1) - 1;
    return VK[c] || 0;
}

// ---- the mouse wheel: notches, fractions added up (as host_sdl.c) ----

export class Wheel {
    constructor() { this.rest = 0; }
    // positive away from the user; deltaMode 0 pixels (100 a notch), 1 lines (3 a notch), 2 pages
    notches(deltaY, deltaMode) {
        const y = -deltaY / (deltaMode === 1 ? 3 : deltaMode === 2 ? 1 : 100);
        if ((this.rest > 0 && y < 0) || (this.rest < 0 && y > 0))
            this.rest = 0;
        this.rest += y;
        const n = Math.trunc(this.rest) | 0;
        this.rest -= n;
        return n;
    }
}

// host.h's host_desktop_scale
export function desktopScale(w, h, scale) {
    const most = Math.min(Math.floor(w / 640), Math.floor(h / 480));
    if (scale < 1) {
        let best = 0;
        scale = 1;
        for (let k = 1; k <= most && (k === 1 || (Math.floor(w / k) >= 800 && Math.floor(h / k) >= 560)); k++) {
            let r = Math.floor(w / k) * Math.floor(h / k) / (1024 * 768);
            if (r < 1)
                r = 1 / r;
            if (k === 1 || r < best) {
                best = r;
                scale = k;
            }
        }
    }
    if (scale > most)
        scale = most;
    return scale < 1 ? 1 : scale;
}

// Keep the game's logical desktop stable when the browser viewport changes.
// In-game AVI playback and modal windows retain geometry; only the canvas
// presentation is scaled to the available viewport. The legacy dynamic
// desktop reflow is opt-in for diagnosis (?desktopResize=live).
export function liveDesktopResize(search = '') {
    return new URLSearchParams(search).get('desktopResize') === 'live';
}

// Canvas presentation only; the game's logical desktop stays unchanged.
// Integer mode preserves sharp pixel-art steps, fit mode uses the whole
// available viewport at a uniform (possibly fractional) scale.
// An opt-in larger original PC interface on big monitors. Change the
// logical desktop density only at initial host_open_maximized_window; never
// reflow it while an AVI/window animation is active. Explicit game scale
// settings still take priority over this browser presentation preference.
export function desktopUiScale(w, h, scale = 0, search = '') {
    const normal = desktopScale(w, h, scale);
    if (new URLSearchParams(search).get('ui') !== 'large' || scale > 0)
        return normal;
    const most = Math.min(Math.floor(w / 640), Math.floor(h / 480));
    return Math.max(normal, most);
}

// A large original game UI still needs room for native city/advisor dialogs.
// Increasing the integer UI scale without a minimum logical desktop can
// reduce 1440p to only 480 lines, clipping original modal windows. Allocate
// at least 800x560 logical pixels before fitting the canvas uniformly (the
// resulting side bars are intentional). This runs only once at startup.
export function initialDesktopGeometry(w, h, scale = 0, search = '') {
    const k = desktopUiScale(w, h, scale, search);
    // On sub-1080p/small screens no extra native UI scale is available.
    // Preserve the original desktop rather than increasing its logical
    // dimensions and unnecessarily shrinking the canvas.
    const large = scale < 1 && k > 1 && new URLSearchParams(search).get('ui') === 'large';
    return {
        width: Math.max(large ? 800 : 0, Math.floor(w / k)),
        height: Math.max(large ? 560 : 0, Math.floor(h / k)),
        scale: k
    };
}

export function canvasFitSize(w, h, vw, vh, dpr = 1, mode = 'integer') {
    const available = Math.min(Math.max(1, vw) / w, Math.max(1, vh) / h);
    const scale = mode === 'fit' || available < 1 ? available : Math.floor(available);
    return {width: w * scale / dpr, height: h * scale / dpr, scale};
}

export function displayModeFromSearch(search = '') {
    return new URLSearchParams(search).get('display') === 'fit' ? 'fit' : 'integer';
}

// ARGB (the game's 0xAARRGGBB words) -> the canvas's RGBA bytes, opaque
export function argbToRgba(src, dst, n) {
    for (let i = 0; i < n; i++) {
        const p = src[i];
        dst[i] = 0xff000000 | (p & 0xff00) | ((p & 0xff) << 16) | ((p >>> 16) & 0xff);
    }
}

// Only last-position hover updates are redundant.  Never merge across
// key/click/wheel events, nor during a button-held drag.  Exported for the
// media-free Node regression that protects menu and game input ordering.
export function enqueueInput(queue, event, coalesceHover = false) {
    if (coalesceHover && event[0] === EV.MOTION && queue.length && queue[queue.length - 1][0] === EV.MOTION) {
        queue[queue.length - 1] = event;
        return true;
    }
    queue.push(event);
    return false;
}

// R019: AudioContext.resume() is asynchronous after the first user gesture.
// A suspended context can still accept BufferSource scheduling. Its clock
// remains frozen until resume, so queued AVI PCM must not be reported consumed.
export function audioContextCanSchedule(context) {
    return !!context && (context.state === 'running' || context.state === 'suspended');
}

export function queuedAudioBytes(context, d) {
    if (!d || !audioContextCanSchedule(context))
        return 0;
    const left = d.end - context.currentTime;
    // A sample-perfect queue can round to N + 1e-12 after adding an
    // AudioContext.currentTime offset. Plain ceil() then reports one sample
    // more than waveOut actually wrote; the C host once subtracted that
    // from an unsigned total and falsely completed the whole AVI clip.
    // Keep ceil's conservative not-yet-played meaning, but remove only
    // sub-sample floating error (far smaller than a real sample period).
    const frames = Math.max(0, Math.ceil(left * d.freq - 1e-7));
    return frames * d.ch * (d.bits === 8 ? 1 : 2);
}

// ---- the run ----

// opts: {wasm: ArrayBuffer|Response|WebAssembly.Module (or a promise of one), onFrame: called at the first frame, fs: MemFS, canvas, args, env, messageBox(icon, title, text, labels, ids,
// enter, escape) -> Promise<id>, stats: {} (filled in as it runs: busyMs, resumes),
// relay: the network relay's address, or a function giving it (net.js; none: no network play),
// onRelayUnreachable(relay): a network game's connection could not reach it}
// -> the game's exit code
import {createCouncilNativeTrial} from './council_native_trial.js';

export async function runGame(opts) {
    const {canvas, fs} = opts;
    const councilTrace = !!opts.councilTrace;
    let councilTrial;
    const councilStats=()=>{if(opts.stats&&councilTrial)opts.stats.councilShadow=councilTrial.stats();};
    councilTrial=createCouncilNativeTrial(opts.councilClip||null,{onChange:councilStats,render:opts.councilRender===true});
    opts.councilClip=null;
    const closeCouncil=()=>{councilTrial.close();councilStats();};
    const modern=opts.independentMedia||null;
    let modernWidth=0,modernHeight=0;
    councilStats();
    const memoryTrace = !!opts.memoryTrace;
    const perfTrace = !!opts.perfTrace;
    let lastPerfSample = null;
    let lastMemoryLog = 0;
    let musicPlayCount = 0;
    const ctx = canvas.getContext('2d', {alpha: false});
    // (the game's text: Windows-1252, or its translation's code page)
    let latin = new TextDecoder('windows-1252');
    try {
        latin = new TextDecoder(opts.codepage || 'windows-1252');
    } catch (e) { /* (a code page the browser has not) */ }
    let exports, memory, asyncData = 0;
    const access = makeWasm32DataView(() => memory);
    const dv = () => access;
    const cstr = (p) => {
        const m = new Uint8Array(memory.buffer);
        const start = wasm32Offset(p, 1, m.byteLength);
        let e = start;
        while (e < m.byteLength && m[e])
            e++;
        if (e === m.byteLength)
            throw new RangeError('Unterminated WASM32 text string');
        return latin.decode(m.subarray(start, e));
    };

    // -- input: events queued for the game; a wait resolved by the next one
    const queue = [];
    let openingActive = false;
    const openingInput = type => [EV.KEYDOWN, EV.KEYUP, EV.CHAR, EV.MOTION, EV.BUTTONDOWN, EV.BUTTONUP, EV.WHEEL, EV.COMMAND].includes(type);
    const inputTiming = {count: 0, total: 0, max: 0, coalesced: 0, queueHigh: 0};
    let waiter = null;
    const push = (type, vk = 0, x = 0, y = 0, button = 0, coalesceHover = false) => {
        if (openingActive && openingInput(type)) return;
        const event = [type, vk, x, y, button];
        // Preserve all down/up/drag/keyboard boundaries and their order.
        // When no buttons are held, intermediate hover coordinates are
        // obsolete if the previous queued event is another hover motion.
        // This prevents high-rate mouse movement from delaying later menu
        // clicks while the single-threaded WASM game is busy drawing.
        const merged = enqueueInput(queue, event, coalesceHover && type === EV.MOTION);
        if (perfTrace && merged)
            inputTiming.coalesced++;
        if (perfTrace) {
            if (queue.length > inputTiming.queueHigh)
                inputTiming.queueHigh = queue.length;
            if (type === EV.BUTTONDOWN || type === EV.BUTTONUP || type === EV.KEYDOWN || type === EV.KEYUP)
                event.queuedAt = performance.now();
        }
        if (waiter)
            waiter();
    };
    const take = (out) => {
        const e = queue.shift();
        if (perfTrace && e.queuedAt !== undefined) {
            const lag = performance.now() - e.queuedAt;
            inputTiming.count++;
            inputTiming.total += lag;
            if (lag > inputTiming.max)
                inputTiming.max = lag;
        }
        const v = dv();
        e.forEach((x, i) => v.setInt32(out + 4 * i, x, true));
        return 1;
    };

    // -- the desktop on the canvas: w x h desktop pixels, shown at a whole
    //    number of device pixels each where it fits, else shrunk
    //    HD graphics: the canvas density times larger (host_present_hd)
    let screenW = 640, screenH = 480, follows = false, image = null, density = 1, shown = 1;
    const dpr = () => window.devicePixelRatio || 1;
    const viewport = () => [Math.floor(window.innerWidth * dpr()), Math.floor(window.innerHeight * dpr())];
    // (whole device pixels for each of the canvas's: crisp; else smoothed)
    const rendering = () => {
        canvas.style.imageRendering = shown >= density && shown % density === 0 ? '' : 'auto';
    };
    const displayMode = () => displayModeFromSearch(window.location.search);
    const fit = () => {
        const [vw, vh] = viewport();
        const size = canvasFitSize(screenW, screenH, vw, vh, dpr(), displayMode());
        shown = size.scale;
        canvas.style.width = size.width + 'px';
        canvas.style.height = size.height + 'px';
        rendering();
        cursorCache.clear();
        applyCursor();
    };
    const setDensity = (d) => {
        density = d;
        canvas.width = screenW * d;
        canvas.height = screenH * d;
        image = ctx.createImageData(canvas.width, canvas.height);
        rendering();
    };
    const setDesktop = (w, h) => {
        screenW = w;
        screenH = h;
        setDensity(1);
        fit();
    };
    // The canvas resizes smoothly; the game desktop does not. Changing the
    // desktop in the middle of AVI playback can resize/rearrange modal game
    // windows, leaving their contents in an inconsistent coordinate system.
    // Keep native reflow available as an explicit legacy-mode escape hatch.
    const dynamicDesktopResize = liveDesktopResize(window.location.search);
    // The Display control changes presentation immediately without a native
    // desktop resize, restarting the game, or modifying its save data.
    window.addEventListener('civ2-display-change', fit);
    document.addEventListener('fullscreenchange', fit);
    window.addEventListener('resize', () => {
        fit();
        if (follows && dynamicDesktopResize) {
            const [vw, vh] = viewport();
            push(EV.RESIZE, 0, Math.max(vw, 640), Math.max(vh, 480));
        }
    });
    document.addEventListener('visibilitychange', () => {
        if (!document.hidden)
            push(EV.EXPOSED);
    });
    const desktopXY = (e) => {
        const r = canvas.getBoundingClientRect();
        return [Math.floor((e.clientX - r.left) * screenW / r.width), Math.floor((e.clientY - r.top) * screenH / r.height)];
    };
    const button = (b) => (b === 0 ? 1 : b === 2 ? 2 : 3);
    canvas.addEventListener('pointermove', (e) => {
        const [x, y] = desktopXY(e);
        push(EV.MOTION, 0, x, y, 0, e.buttons === 0);
    });
    canvas.addEventListener('pointerdown', (e) => {
        canvas.focus();
        canvas.setPointerCapture(e.pointerId);
        resumeAudio();
        const [x, y] = desktopXY(e);
        push(EV.BUTTONDOWN, 0, x, y, button(e.button));
        e.preventDefault();
    });
    canvas.addEventListener('pointerup', (e) => {
        const [x, y] = desktopXY(e);
        push(EV.BUTTONUP, 0, x, y, button(e.button));
        e.preventDefault();
    });
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    const wheel = new Wheel();
    canvas.addEventListener('wheel', (e) => {
        const n = wheel.notches(e.deltaY, e.deltaMode);
        if (n)
            push(EV.WHEEL, 0, 0, 0, n);
        e.preventDefault();
    }, {passive: false});
    const held = new Set();
    const key = (e, down) => {
        if (e.metaKey || dialogOpen || openingActive)
            return;         // the system's (Command) shortcuts; the message box's own keys
        // a letter beyond ASCII (the keyboard layout's: ĉ, é ...): the
        // character, not its key (the game maps it into its code page)
        if (e.key && e.key.length === 1 && e.key.charCodeAt(0) >= 0x80 &&
            ((!e.ctrlKey && !e.altKey) || (e.getModifierState && e.getModifierState('AltGraph')))) {
            e.preventDefault();
            if (down)
                push(EV.CHAR, e.key.charCodeAt(0));
            return;
        }
        const vk = vkOf(e);
        if (!vk)
            return;
        e.preventDefault();
        if (down)
            held.add(vk);
        else
            held.delete(vk);
        push(down ? EV.KEYDOWN : EV.KEYUP, vk);
    };
    window.addEventListener('keydown', (e) => {
        resumeAudio();
        key(e, true);
    });
    window.addEventListener('keyup', (e) => key(e, false));
    window.addEventListener('blur', () => {
        // keys let go while the page was not looking: up, not stuck down
        for (const vk of held)
            push(EV.KEYUP, vk);
        held.clear();
    });

    // ARGB rows (the game's) onto the canvas, w x h
    function present(pixels, stride, w, h) {
        if (!image)
            return;
        const dst = new Uint32Array(image.data.buffer);
        if (stride === w * 4)
            argbToRgba(wasm32Words(memory, pixels, w * h), dst, w * h);
        else
            for (let y = 0; y < h; y++)
                argbToRgba(wasm32Words(memory, pixels + y * stride, w), dst.subarray(y * w), w);
        ctx.putImageData(image, 0, 0);
        if (opts.stats) {
            opts.stats.memoryBytes = memory.buffer.byteLength;
            opts.stats.memoryPeakBytes = Math.max(opts.stats.memoryPeakBytes || 0, opts.stats.memoryBytes);
        }
        if (memoryTrace && performance.now() - lastMemoryLog >= 60000) {
            lastMemoryLog = performance.now();
            // These live native allocations are intentionally separate from
            // the WASM linear-memory high-water (which cannot shrink on free).
            const gdiBytes = exports.plat_diag_bitmap_bytes?.();
            const hdBytes = exports.plat_diag_hd_bytes?.();
            const bitmapObjects = exports.plat_diag_bitmap_count?.();
            const hdPlanes = exports.plat_diag_hd_planes?.();
            const closedWindows = exports.plat_diag_closed_windows?.();
            if (opts.stats)
                Object.assign(opts.stats, {
                    gdiBytesLive: gdiBytes, hdBytesLive: hdBytes,
                    bitmapObjectsLive: bitmapObjects, hdPlanesLive: hdPlanes, closedWindows
                });
            console.info('civ2-memory-linear', {
                atMs: Math.round(lastMemoryLog),
                MiB: Math.round(memory.buffer.byteLength / 1048576),
                peakMiB: Math.round((opts.stats?.memoryPeakBytes || memory.buffer.byteLength) / 1048576),
                gdiMiB: gdiBytes === undefined ? null : Math.round(gdiBytes / 1048576),
                hdPlaneMiB: hdBytes === undefined ? null : Math.round(hdBytes / 1048576),
                bitmapObjects, hdPlanes, closedWindows,
                musicPlays: musicPlayCount,
                hdFrames: opts.stats?.hdFrames || 0
            });
        }
        if (perfTrace) {
            // One diagnostic sample per five seconds, NEVER per rendered frame.
            // Native counters distinguish real HD composition time, JS host
            // presentation, and each exact frame-skip gate without changing
            // the game's timing, animation speed or frame pacing.
            const at = performance.now();
            if (!lastPerfSample || at - lastPerfSample.at >= 5000) {
                const curr = {
                    at,
                    calls: exports.plat_diag_present_calls(),
                    drawn: exports.plat_diag_present_drawn(),
                    minimum: exports.plat_diag_present_min_interval_skips(),
                    budget: exports.plat_diag_present_budget_skips(),
                    unchanged: exports.plat_diag_present_unchanged_skips(),
                    compose: exports.plat_diag_present_compose_us(),
                    frameSync: exports.plat_diag_present_frame_sync_us(),
                    host: exports.plat_diag_present_host_us(),
                    opaque: exports.plat_diag_hd_picture_solid(),
                    alpha: exports.plat_diag_hd_picture_alpha()
                };
                if (lastPerfSample) {
                    // Exported native counters are wrapping u32 values.
                    const diff = (key) => (curr[key] - lastPerfSample[key]) >>> 0;
                    const frames = diff('drawn');
                    const secs = (at - lastPerfSample.at) / 1000;
                    const sample = {
                        seconds: +secs.toFixed(1),
                        presentedFps: +(frames / secs).toFixed(1),
                        nativeComposeMs: frames ? +(diff('compose') / frames / 1000).toFixed(2) : null,
                        nativeFrameSyncMs: frames ? +(diff('frameSync') / frames / 1000).toFixed(2) : null,
                        browserHostMs: frames ? +(diff('host') / frames / 1000).toFixed(2) : null,
                        presentCalls: diff('calls'),
                        frames,
                        minimumSkips: diff('minimum'),
                        budgetSkips: diff('budget'),
                        unchangedSkips: diff('unchanged'),
                        inputEvents: inputTiming.count,
                        inputQueueAvgMs: inputTiming.count ? +(inputTiming.total / inputTiming.count).toFixed(1) : null,
                        inputQueueMaxMs: inputTiming.count ? +inputTiming.max.toFixed(1) : null,
                        inputQueueHighWater: inputTiming.queueHigh,
                        hoverCoalesced: inputTiming.coalesced,
                        opaquePictureCopies: diff('opaque'),
                        alphaPicturePaints: diff('alpha')
                    };
                    inputTiming.count = inputTiming.total = inputTiming.max = 0;
                    inputTiming.queueHigh = inputTiming.coalesced = 0;
                    if (opts.stats)
                        opts.stats.nativePerf = sample;
                    console.info('civ2-native-present', sample);
                }
                lastPerfSample = curr;
            }
        }
        if (opts.onFrame) {
            const f = opts.onFrame;
            opts.onFrame = null;
            f();
        }
    }

    // -- cursors: CSS cursors, the game's images scaled as the desktop is
    const SYSTEM_CURSORS = ['default', 'text', 'wait', 'crosshair', 'nwse-resize', 'nesw-resize', 'ew-resize',
                            'ns-resize', 'move', 'not-allowed', 'pointer'];
    const cursors = [null];
    const cursorCache = new Map();
    let cursorNow = 0, cursorShown = true;
    const cursorSlot = (c) => {
        let i = cursors.indexOf(undefined, 1);
        if (i < 0)
            i = cursors.length;
        cursors[i] = c;
        return i;
    };
    const cursorCss = (c) => {
        if (c.css)
            return c.css;
        const r = canvas.getBoundingClientRect();
        const k = Math.max(1, Math.round(r.width / screenW));
        const key = c.id + ':' + k;
        if (!cursorCache.has(key)) {
            const s = (c.w * k <= 128 && c.h * k <= 128) ? k : 1;
            const cv = document.createElement('canvas');
            cv.width = c.w * s;
            cv.height = c.h * s;
            const g = cv.getContext('2d');
            const src = document.createElement('canvas');
            src.width = c.w;
            src.height = c.h;
            src.getContext('2d').putImageData(new ImageData(c.rgba, c.w, c.h), 0, 0);
            g.imageSmoothingEnabled = false;
            g.drawImage(src, 0, 0, cv.width, cv.height);
            cursorCache.set(key, `url(${cv.toDataURL()}) ${c.x * s} ${c.y * s}, default`);
        }
        return cursorCache.get(key);
    };
    let cursorIds = 0;
    function applyCursor() {
        const c = cursors[cursorNow];
        canvas.style.cursor = !cursorShown ? 'none' : c ? cursorCss(c) : 'default';
    }

    // -- sound: PCM queued on WebAudio sources, one after the other
    // A context created/resumed by a real click *before* starting the WASM
    // game remains eligible for audible AVI playback after asynchronous load.
    let audio = opts.audioContext || null;
    const devices = [null];
    function resumeAudio() {
        if (audio && audio.state === 'suspended')
            audio.resume();
    }
    const music = {source: null, playing: false, token: 0};
    // T017: three-stage mixer. Existing master mute/level remains a common
    // bus; music (CD tracks) and effects (PCM waveOut and AVI soundtrack)
    // have their own gain stages. Changing one never changes the other.
    // Gain nodes are created lazily after the existing user gesture path.
    let masterGain = null, musicGain = null, effectsGain = null;
    let unsubscribeVolume = () => {};
    function audioDestination(channel = 'effects') {
        if (!audio)
            return null;
        if (!masterGain) {
            masterGain = audio.createGain();
            masterGain.gain.value = opts.audioVolume?.gain ?? 1;
            masterGain.connect(audio.destination);
            if (opts.audioVolume)
                unsubscribeVolume = opts.audioVolume.subscribe((master) => {
                    masterGain.gain.value = master;
                    if (musicGain)
                        musicGain.gain.value = opts.audioVolume.musicGain;
                    if (effectsGain)
                        effectsGain.gain.value = opts.audioVolume.effectsGain;
                });
        }
        if (channel === 'music') {
            if (!musicGain) {
                musicGain = audio.createGain();
                musicGain.gain.value = opts.audioVolume?.musicGain ?? 1;
                musicGain.connect(masterGain);
            }
            return musicGain;
        }
        if (!effectsGain) {
            effectsGain = audio.createGain();
            effectsGain.gain.value = opts.audioVolume?.effectsGain ?? 1;
            effectsGain.connect(masterGain);
        }
        return effectsGain;
    }

    // -- network play: through the relay (opts.relay: 'ws://host:port')
    const net = makeNet(opts.relay, globalThis.WebSocket, opts.onRelayUnreachable);

    // Explicit loopback replay diagnostics only; never exposed in normal sessions.
    const t015MediaStats = globalThis.window?.civ2TestStandaloneMedia === true && opts.stats ?
        (opts.stats.t015IndependentMedia = {openingStarted:0,openingVideoFrames:0,openCalls:0,frameCalls:0,audioCalls:0,audioBytes:0}) : null;
    // -- the module's imports
    const host = {
        host_init: () => 1,
        host_quit: ()=>{closeCouncil();modern?.close();},
        host_modern_close: ()=>{modernWidth=modernHeight=0;modern?.close();},
        host_modern_audio: (offset,ptr,len)=>{
            try{
                const ok=!!modern?.audio(offset>>>0,wasm32Bytes(memory,ptr,len));
                if(ok&&t015MediaStats){t015MediaStats.audioCalls++;t015MediaStats.audioBytes+=(len>>>0);}
                return ok?1:0;
            }catch{return 0;}
        },
        host_council_close: closeCouncil,
        host_council_take: (frame,width,height,ptr,len) => {
            try{return councilTrial.take(frame>>>0,width>>>0,height>>>0,wasm32Bytes(memory,ptr,len))?1:0;}
            catch(_){return 0;}
        },
        host_base_path: (buf, size) => {
            if (size)
                wasm32Bytes(memory, buf, 1)[0] = 0;
            return 0;
        },
        host_open_window: (w, h) => {
            setDesktop(w, h);
            return 1;
        },
        host_open_maximized_window: (pw, ph, scale) => {
            let [cw, ch] = viewport();
            if (cw < 640 || ch < 480) {
                cw = 1024;
                ch = 768;
            }
            const size = initialDesktopGeometry(cw, ch, scale, window.location.search);
            setDesktop(size.width, size.height);
            follows = true;
            dv().setInt32(pw, screenW, true);
            dv().setInt32(ph, screenH, true);
            return size.scale;
        },
        host_open_native_window: () => 0,
        host_display_size: (pw, ph) => {
            dv().setInt32(pw, Math.floor(screen.width * dpr()), true);
            dv().setInt32(ph, Math.floor(screen.height * dpr()), true);
            return 1;
        },
        host_usable_size: (pw, ph) => {
            const [w, h] = viewport();
            dv().setInt32(pw, w, true);
            dv().setInt32(ph, h, true);
            return 1;
        },
        host_menu_begin: () => {},
        host_menu_add: () => {},
        host_menu_end: () => {},
        // HD graphics (docs/HD-GRAPHICS.md): the frame density times the
        // desktop's size each way, on a canvas of that size shown where the
        // desktop is (at the device's pixels where the density is the
        // desktop's scale: Auto)
        host_present_hd: (pixels, stride, d) => {
            const t = performance.now();
            if (d !== density || canvas.width !== screenW * d || canvas.height !== screenH * d)
                setDensity(d);
            present(pixels, stride, canvas.width, canvas.height);
            if (opts.stats) {
                opts.stats.hdFrames = (opts.stats.hdFrames || 0) + 1;
                opts.stats.hdMs = (opts.stats.hdMs || 0) + performance.now() - t;
            }
        },
        host_present: (pixels, stride) => {
            if (density !== 1)
                setDensity(1);
            present(pixels, stride, screenW, screenH);
        },
        host_resize_desktop: (w, h) => {
            if (w !== screenW || h !== screenH)
                setDesktop(w, h);
        },
        host_minimize: () => {},
        host_user_dir: () => 0,
        // HD graphics' art for the OpenCiv2 Options dialog (src/game/
        // options.cpp): never downloaded by the game here, but by the page
        // when it is loaded again (main.js, hdpack.js): kept in this browser
        // (HOST_HD_DONE), on the site (HOST_HD_LATER, its size in KB) or
        // neither (HOST_HD_FAILED, and why)
        host_hd_fetch: (op, info, msg, size) => {
            const art = opts.hdArt || {};
            const state = art.kept ? 0 : art.siteSize ? 2 : -1;
            if (info) {
                dv().setInt32(info, 0, true);
                dv().setInt32(info + 4, 0, true);
                dv().setInt32(info + 8, Math.round((art.kept || art.siteSize || 0) / 1024), true);
            }
            if (msg && size > 0) {
                const text = new TextEncoder().encode(state < 0 ? '@hd.err.no_site_art' : '');
                const n = Math.min(text.length, size - 1);
                const out = wasm32Bytes(memory, msg, size);
                out.set(text.subarray(0, n));
                out[n] = 0;
            }
            return state;
        },
        host_time_us: () => BigInt(Math.round(performance.now() * 1000)),
        host_cursor_system: (kind) => cursorSlot({css: SYSTEM_CURSORS[kind] || 'default'}),
        host_cursor_image: (argb, w, h, x, y) => {
            const rgba = new Uint8ClampedArray(w * h * 4);
            const src = wasm32Words(memory, argb, w * h), dst = new Uint32Array(rgba.buffer);
            for (let i = 0; i < w * h; i++) {
                const p = src[i];
                dst[i] = (p & 0xff00ff00) | ((p & 0xff) << 16) | ((p >>> 16) & 0xff);
            }
            return cursorSlot({id: ++cursorIds, rgba, w, h, x, y});
        },
        host_cursor_set: (c) => {
            if (cursors[c]) {
                cursorNow = c;
                applyCursor();
            }
        },
        host_cursor_free: (c) => {
            if (c > 0 && cursors[c]) {
                cursors[c] = undefined;
                if (cursorNow === c)
                    cursorNow = 0;
            }
        },
        host_cursor_show: (show) => {
            cursorShown = !!show;
            applyCursor();
        },
        host_audio_init: () => {
            try {
                audio = audio || new AudioContext();
                return 1;
            } catch (e) {
                return 0;
            }
        },
        host_audio_open: (freq, ch, bits) => {
            if (!audio)
                return 0;
            return devices.push({freq, ch, bits, sources: new Set(), end: 0}) - 1;
        },
        host_audio_queue: (dev, data, len) => {
            const d = devices[dev];
            // Preserve AVI PCM during the asynchronous first-gesture resume.
            // BufferSource nodes remain scheduled while the AudioContext clock is
            // suspended; dropping them makes waveOut falsely report completion.
            if (!d || !audioContextCanSchedule(audio))
                return;
            if (councilTrace && audio.state === 'suspended')
                console.info('council-trace webaudio-queued-suspended',
                    {dev, atMs: Math.round(performance.now())});
            const bps = d.bits === 8 ? 1 : 2, frames = Math.floor(len / (bps * d.ch));
            if (!frames)
                return;
            const buf = audio.createBuffer(d.ch, frames, d.freq);
            const bytes = wasm32Bytes(memory, data, frames * bps * d.ch);
            const words = bps === 2 ? new Int16Array(bytes.slice().buffer) : null;
            for (let c = 0; c < d.ch; c++) {
                const out = buf.getChannelData(c);
                for (let i = 0; i < frames; i++)
                    out[i] = bps === 2 ? words[i * d.ch + c] / 32768 : (bytes[i * d.ch + c] - 128) / 128;
            }
            const src = audio.createBufferSource();
            src.buffer = buf;
            src.connect(audioDestination('effects'));
            // Late PCM scheduling can result when synchronous WASM seeks
            // hold the page thread while the WebAudio clock keeps advancing.
            // Log time metadata only, never copyrighted audio content.
            if (councilTrace && d.end > 0 && audio.currentTime - d.end > 0.05)
                console.info('council-trace webaudio-queue-gap', {
                    dev, gapMs: Math.round((audio.currentTime - d.end) * 1000),
                    atMs: Math.round(performance.now())
                });
            const at = Math.max(audio.currentTime, d.end);
            src.start(at);
            d.end = at + buf.duration;
            d.sources.add(src);
            src.onended = () => d.sources.delete(src);
        },
        host_audio_queued: (dev) => {
            const d = devices[dev];
            return queuedAudioBytes(audio, d);
        },
        host_audio_clear: (dev) => {
            const d = devices[dev];
            if (!d)
                return;
            for (const s of d.sources)
                try { s.stop(); } catch (e) { /* not started */ }
            d.sources.clear();
            d.end = 0;
        },
        host_audio_close: (dev) => {
            host.host_audio_clear(dev);
            devices[dev] = null;
        },
        host_music_play: (file, len) => {
            host.host_music_stop();
            if (!audio)
                return 0;
            const token = ++music.token;
            const bytes = wasm32Bytes(memory, file, len).slice();
            musicPlayCount++;
            if (memoryTrace)
                console.info('civ2-memory-music', {
                    play: musicPlayCount, inputBytes: len >>> 0,
                    wasmMiB: Math.round(memory.buffer.byteLength / 1048576)
                });
            music.playing = true;
            audio.decodeAudioData(bytes.buffer).then((buf) => {
                if (token !== music.token)
                    return;
                const src = audio.createBufferSource();
                src.buffer = buf;
                src.connect(audioDestination('music'));
                src.onended = () => {
                    if (token === music.token)
                        music.playing = false;
                };
                src.start();
                music.source = src;
            }, () => {
                if (token === music.token)
                    music.playing = false;
            });
            return 1;
        },
        host_music_stop: () => {
            music.token++;
            music.playing = false;
            if (music.source)
                try { music.source.stop(); } catch (e) { /* not started */ }
            music.source = null;
        },
        host_music_playing: () => (music.playing ? 1 : 0),
        // network play: through a relay (net.js); without one, none
        host_net_local_addr: (buf, size) => {
            if (size <= 0)
                return 0;
            const b = new TextEncoder().encode(net.localAddr()).subarray(0, size - 1);
            const out = wasm32Bytes(memory, buf, size);
            out.set(b);
            out[b.length] = 0;
            return b.length;
        },
        host_net_udp_open: (port) => net.udpOpen(port),
        host_net_udp_send: (h, ip, port, p, n) => net.udpSend(h, n),
        host_net_udp_recv: () => -1,
        host_net_tcp_open: (port) => net.tcpOpen(port),
        host_net_tcp_listen: (h) => net.tcpListen(h),
        host_net_tcp_accept: (h, ipOut) => {
            const r = net.tcpAccept(h);
            if (r === -1)
                return -1;
            if (ipOut)
                dv().setUint32(ipOut, r[1], true);
            return r[0];
        },
        host_net_tcp_connect: (h, ip, port) => net.tcpConnect(h, ip >>> 0, port),
        host_net_tcp_state: (h) => net.tcpState(h),
        host_net_tcp_send: (h, p, n) => net.tcpSend(h, wasm32Bytes(memory, p, n)),
        host_net_tcp_recv: (h, p, n) => {
            const r = net.tcpRecv(h, n);
            if (typeof r === 'number')
                return r;
            wasm32Bytes(memory, p, r.length).set(r);
            return r.length;
        },
        host_net_close: (h) => net.close(h),
    };

    // -- the imports that may block: a promise unwinds the module's stack,
    //    its value is what the import returns once the stack is wound back
    let lastYield = performance.now();
    let pending = null, resumeValue = 0, dialogOpen = false;
    // (a message to itself: the page's turn at once, where setTimeout would
    // wait 4 ms once timeouts nest, as these do)
    const channel = new MessageChannel(), soonQueue = [];
    channel.port1.onmessage = () => soonQueue.shift()();
    const yieldNow = () => new Promise((resolve) => {
        soonQueue.push(resolve);
        channel.port2.postMessage(0);
    });
    const sleepMs = async (ms) => {
        if (ms > 4)
            return new Promise((resolve) => setTimeout(resolve, ms));
        const end = performance.now() + ms;
        do
            await yieldNow();
        while (performance.now() < end);
    };
    const blocking = {
        host_modern_open: (id,ptr)=>{
            if(!modern)return 0;
            try{
                const name=cstr(id);
                modernWidth=modernHeight=0;
                return modern.open(name).then(info=>()=> {
                    if(info===null)return 2; /* exact allow-listed legacy fallback */
                    if(!info)return 0;
                    try{
                        if(!Number.isInteger(info[0])||info[0]<1||info[0]>1024||!Number.isInteger(info[1])||info[1]<1||info[1]>768)return 0;
                        modernWidth=info[0];modernHeight=info[1];
                        wasm32Words(memory,ptr,info.length).set(info);
                        if(t015MediaStats)t015MediaStats.openCalls++;
                        return 1;
                    }
                    catch{modern.close();return 0;}
                },()=>()=>0);
            }catch{return 0;}
        },
        host_modern_frame: (frame,ptr,len)=>{
            if(!modern)return 0;
            return modern.frame(frame>>>0).then(result=>()=> {
                if(result?.empty)return 2;
                if(!result?.rgba||result.rgba.byteLength!==(len>>>0))return 0;
                try{
                    wasm32Bytes(memory,ptr,len).set(result.rgba);
                    if(t015MediaStats)t015MediaStats.frameCalls++;
                    return 1;
                }catch{return 0;}
            },()=>()=>0);
        },
        host_hrld_frame: (frame,rgbaPtr,maskPtr)=>{
            if(!modern||!modernWidth||!modernHeight)return 0;
            const rgbaBytes=modernWidth*modernHeight*4,maskBytes=modernWidth*modernHeight;
            return modern.frame(frame>>>0).then(result=>()=>{
                if(result?.empty)return 2;
                if(!result?.rgba||result.rgba.byteLength!==rgbaBytes||
                   !(result.mask instanceof Uint8Array)||result.mask.byteLength!==maskBytes)return 0;
                try{
                    wasm32Bytes(memory,rgbaPtr,rgbaBytes).set(result.rgba);
                    wasm32Bytes(memory,maskPtr,maskBytes).set(result.mask);
                    return 3;
                }catch{return 0;}
            },()=>()=>0);
        },
        host_council_open: (ptr, len) => {
            if (!councilTrial.available()) return 0;
            try {
                return councilTrial.open(wasm32Bytes(memory, ptr, len)).then(ok => () => {councilStats();return ok?1:0;});
            } catch (_) { councilTrial.close(); return 0; }
        },
        host_council_frame: (frame,last,width,height) => {
            const ok=councilTrial.schedule(frame>>>0,last>>>0,width>>>0,height>>>0);
            councilStats();
            return ok?1:0;
        },
        host_opening_video: () => {
            if (typeof opts.openingVideo !== 'function' || openingActive) return 0;
            openingActive = true;
            const discardInput = () => {
                for (let i = queue.length - 1; i >= 0; i--) if (openingInput(queue[i])) queue.splice(i, 1);
                held.clear();
            };
            discardInput();
            return Promise.resolve().then(() => opts.openingVideo(() => ({rect: canvas.getBoundingClientRect(), width: screenW, height: screenH}))).catch(() => 0).then(result => () => {
                discardInput(); openingActive = false; canvas.focus();
                return result === 1 || result === 2 ? result : 0;
            });
        },
        host_poll_event: (out) => {
            if (queue.length)
                return take(out);
            if (performance.now() - lastYield < YIELD_MS)
                return 0;
            return yieldNow().then(() => () => (queue.length ? take(out) : 0));
        },
        host_wait_event: (out, timeout) => {
            if (queue.length)
                return take(out);
            if (timeout === 0)
                return blocking.host_poll_event(out);
            return new Promise((resolve) => {
                const t = timeout > 0 ? setTimeout(() => {
                    waiter = null;
                    resolve();
                }, timeout) : 0;
                waiter = () => {
                    clearTimeout(t);
                    waiter = null;
                    resolve();
                };
            }).then(() => () => (queue.length ? take(out) : 0));
        },
        host_delay_ms: (ms) => sleepMs(ms).then(() => () => 0),
        // The restart the OpenCiv2 Options dialog offers (its choices that
        // need one): the page loaded again (opts.restart, main.js); 2 says
        // so, and the game waits for it
        host_restart: (now) => (now ? opts.restart().then(() => new Promise(() => {})) : 2),
        host_message_box: (icon, title, text, n, labels, ids, enter, escape) => {
            const l = [], id = [];
            for (let i = 0; i < Math.min(n, 8); i++) {
                l.push(cstr(dv().getUint32(labels + 4 * i, true)));
                id.push(dv().getInt32(ids + 4 * i, true));
            }
            dialogOpen = true;
            return opts.messageBox(icon, cstr(title), cstr(text), l, id, enter, escape).then((r) => () => {
                dialogOpen = false;
                return r;
            });
        },
    };
    for (const [name, fn] of Object.entries(blocking)) {
        host[name] = (...args) => {
            if (exports.asyncify_get_state() === 2) {      // winding back: the waited-for result
                exports.asyncify_stop_rewind();
                return resumeValue();
            }
            const r = fn(...args);
            if (!(r instanceof Promise))
                return r;
            const v = dv();
            v.setUint32(asyncData, asyncData + 8, true);
            v.setUint32(asyncData + 4, asyncData + ASYNC_SIZE, true);
            exports.asyncify_start_unwind(asyncData);
            pending = r;
            return 0;
        };
    }

    const wasi = makeWasi(fs, opts.args, opts.env, () => memory);
    const imports = {host, wasi_snapshot_preview1: wasi};
    try {
    const wasm = await opts.wasm;
    const {instance} = wasm instanceof WebAssembly.Module ? {instance: await WebAssembly.instantiate(wasm, imports)}
        : wasm instanceof Response
        ? await WebAssembly.instantiateStreaming(wasm.clone(), imports).catch(
            async () => WebAssembly.instantiate(await wasm.arrayBuffer(), imports))
        : await WebAssembly.instantiate(wasm, imports);
    exports = instance.exports;
    memory = exports.memory;
    asyncData = exports.malloc(ASYNC_SIZE);
    if (!asyncData)
        throw new Error('no memory for the module');

    // -- the run: _start, and again after each wait, until the game exits
    let code = 0;
    const stats = opts.stats || {};
    stats.busyMs = 0;           // time in the game's code
    stats.resumes = 0;          // its stack wound back after a wait
    let councilLongTasks = 0;  // bounded metadata-only diagnostics, opt-in
    for (;;) {
        const t = performance.now();
        try {
            exports._start();
        } catch (e) {
            if (e instanceof ExitStatus) {
                code = e.code;
                break;
            }
            if (opts.stats)
                opts.stats.memoryCrashBytes = memory.buffer.byteLength;
            if (memoryTrace)
                console.warn('civ2-memory-crash', {
                    MiB: Math.round(memory.buffer.byteLength / 1048576),
                    kind: e.name
                });
            throw e;
        } finally {
            const busy = performance.now() - t;
            stats.busyMs += busy;
            if (councilTrace && busy >= 50 && councilLongTasks++ < 40)
                console.info('council-trace wasm-block', {
                    busyMs: Math.round(busy), atMs: Math.round(performance.now())
                });
        }
        if (exports.asyncify_get_state() !== 1)
            break;              // returned from main
        exports.asyncify_stop_unwind();
        stats.resumes++;
        resumeValue = await pending;
        lastYield = performance.now();
        exports.asyncify_start_rewind(asyncData);
    }
    } finally {
        host.host_music_stop();
        unsubscribeVolume();
        musicGain?.disconnect();
        effectsGain?.disconnect();
        masterGain?.disconnect();
        councilTrial.dispose();
        councilStats();
    }
    return code;
}
