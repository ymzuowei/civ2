import assert from 'node:assert/strict';
import {MemFS} from '../wasi.js';
import {runGame} from '../host.js';

// Exercise runGame's real finally block when WASM loading rejects before
// instantiation. The lazy provider is deliberately instrumented so this
// checks runtime disposal, not a source-text pattern.
const listeners = () => ({addEventListener() {}});
const oldWindow = globalThis.window;
const oldDocument = globalThis.document;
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

let disposed = 0;
const provider = {
    lazy: true,
    async load() { throw new Error('load must not run before WASM startup'); },
    dispose() { disposed++; },
};
const failure = new Error('synthetic WASM startup rejection');
const stats = {};
try {
    await assert.rejects(runGame({
        canvas,
        fs: new MemFS(),
        args: [],
        env: {},
        wasm: Promise.reject(failure),
        councilClip: provider,
        stats,
    }), error => error === failure);
    assert.equal(disposed, 1, 'lazy provider must be disposed exactly once after WASM startup rejection');
    assert.equal(stats.councilShadow.sharedClipBytes, 0,
        'terminal teardown must clear retained provider-backed clip bytes');
} finally {
    if (oldWindow === undefined) delete globalThis.window;
    else globalThis.window = oldWindow;
    if (oldDocument === undefined) delete globalThis.document;
    else globalThis.document = oldDocument;
}
console.log('host teardown runtime: WASM startup rejection releases lazy provider');
