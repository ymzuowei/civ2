import assert from 'node:assert/strict';
import {MemFS, ExitStatus} from '../wasi.js';
import {runGame} from '../host.js';

// Exercise runGame's real terminal finally block across startup rejection,
// an unexpected _start exception, and the WASI-style ExitStatus exit.
const listeners = () => ({addEventListener() {}});
const oldWindow = globalThis.window;
const oldDocument = globalThis.document;
const oldMessageChannel = globalThis.MessageChannel;
const oldInstantiate = WebAssembly.instantiate;
class TestMessageChannel {
    constructor() {
        this.port1 = {onmessage: null, close() {}};
        this.port2 = {postMessage() {}, close() {}};
    }
    close() {
        this.port1.close();
        this.port2.close();
    }
}
const canvas = {
    style: {},
    getContext: () => ({}),
    addEventListener() {},
};
globalThis.window = {
    ...listeners(),
    devicePixelRatio: 1,
    innerWidth: 1024,
    innerHeight: 768,
    location: {search: ''},
};
globalThis.document = {
    ...listeners(),
    hidden: false,
};
// The test never unwinds Asyncify; a no-op channel avoids Node event-loop handles.
globalThis.MessageChannel = TestMessageChannel;

function providerFixture() {
    let disposed = 0;
    return {
        provider: {
            lazy: true,
            async load() { throw new Error('load must not run in this test'); },
            dispose() { disposed++; },
        },
        disposed: () => disposed,
    };
}

function options(provider, stats, wasm) {
    return {
        canvas,
        fs: new MemFS(),
        args: [],
        env: {},
        wasm,
        councilClip: provider,
        stats,
    };
}

function fakeWasm(start) {
    const memory = new WebAssembly.Memory({initial: 1});
    const exports = {
        memory,
        malloc: () => 1024,
        asyncify_get_state: () => 0,
        _start: start,
    };
    WebAssembly.instantiate = async () => ({instance: {exports}});
    return {};
}

async function assertReleased(fixture, stats, message) {
    assert.equal(fixture.disposed(), 1, message + ': provider disposed exactly once');
    assert.equal(stats.councilShadow.sharedClipBytes, 0,
        message + ': retained provider-backed clip bytes cleared');
}

try {
    // Startup rejection occurs before WebAssembly instantiation.
    {
        const fixture = providerFixture();
        const stats = {};
        const failure = new Error('synthetic WASM startup rejection');
        await assert.rejects(runGame(options(fixture.provider, stats, Promise.reject(failure))),
            error => error === failure);
        await assertReleased(fixture, stats, 'WASM startup rejection');
    }

    // A non-ExitStatus exception from the actual _start call must propagate,
    // while still running terminal cleanup.
    {
        const fixture = providerFixture();
        const stats = {};
        const failure = new Error('synthetic _start failure');
        const wasm = fakeWasm(() => { throw failure; });
        await assert.rejects(runGame(options(fixture.provider, stats, Promise.resolve(wasm))),
            error => error === failure);
        await assertReleased(fixture, stats, '_start exception');
    }

    // ExitStatus is the expected WASI termination path and resolves to its code.
    {
        const fixture = providerFixture();
        const stats = {};
        const wasm = fakeWasm(() => { throw new ExitStatus(7); });
        const code = await runGame(options(fixture.provider, stats, Promise.resolve(wasm)));
        assert.equal(code, 7, 'runGame must preserve the WASI exit code');
        await assertReleased(fixture, stats, 'ExitStatus exit');
    }
} finally {
    WebAssembly.instantiate = oldInstantiate;
    if (oldWindow === undefined) delete globalThis.window;
    else globalThis.window = oldWindow;
    if (oldDocument === undefined) delete globalThis.document;
    else globalThis.document = oldDocument;
    if (oldMessageChannel === undefined) delete globalThis.MessageChannel;
    else globalThis.MessageChannel = oldMessageChannel;
}

console.log('host teardown runtime: startup rejection, _start exception, and ExitStatus all release lazy provider');
