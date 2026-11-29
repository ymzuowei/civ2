// The player's game files in the browser's IndexedDB: the copy of their
// installed Civilization II made on the first visit, and what the game writes
// to it since (saved games, CIV.INI, CIV2.DAT ...).  Keys are paths relative
// to the game's folder ("SOUND/DIVINE.WAV"), values {data: Uint8Array, mtime}.

// A second store, meta, notes what the copy of the game had ('game':
// {names, at}: its paths, when it was made), so that the player's own files
// can be told from the game's (saves.js).

// A third, hd, keeps the HD graphics' art (hdpack.js): the pack in chunks
// (keys 0, 1 ...) and 'info', its description; not the game's, so not
// cleared with it.

import {prepareHdCompaction} from './hdpack_compaction.js';

const DB = 'OpenCiv2', FILES = 'files', META = 'meta', HD = 'hd';

function req(r) {
    return new Promise((resolve, reject) => {
        r.onsuccess = () => resolve(r.result);
        r.onerror = () => reject(r.error);
    });
}

// onBlocked: another tab of this site holds an older version of the store
// open (its page from before an update), so the upgrade waits for it
export async function openStore(onBlocked) {
    const open = indexedDB.open(DB, 3);
    open.onblocked = () => onBlocked && onBlocked();
    open.onupgradeneeded = (e) => {
        if (e.oldVersion < 1)
            open.result.createObjectStore(FILES);
        if (e.oldVersion < 2)
            open.result.createObjectStore(META);
        if (e.oldVersion < 3)
            open.result.createObjectStore(HD);
    };
    const db = await req(open);
    // (a newer page in another tab upgrades the store: this one lets it)
    db.onversionchange = () => db.close();
    const tx = (mode) => db.transaction(FILES, mode).objectStore(FILES);
    const done = (t) => new Promise((resolve, reject) => {
        t.oncomplete = () => resolve();
        t.onerror = t.onabort = () => reject(t.error);
    });
    return {
        async count() {
            return req(tx('readonly').count());
        },
        async keys() {
            return req(tx('readonly').getAllKeys());
        },
        async all() {
            const s = tx('readonly');
            const [keys, values] = await Promise.all([req(s.getAllKeys()), req(s.getAll())]);
            return keys.map((k, i) => [k, values[i]]);
        },
        // entries: [[path, Uint8Array, mtime]]
        async putMany(entries) {
            const t = db.transaction(FILES, 'readwrite');
            const s = t.objectStore(FILES);
            for (const [k, data, mtime] of entries)
                s.put({data, mtime: mtime || Date.now()}, k);
            return done(t);
        },
        async remove(k) {
            const t = db.transaction(FILES, 'readwrite');
            t.objectStore(FILES).delete(k);
            return done(t);
        },
        async clear() {
            const t = db.transaction([FILES, META], 'readwrite');
            t.objectStore(FILES).clear();
            t.objectStore(META).clear();
            return done(t);
        },
        async getMeta(k) {
            return req(db.transaction(META, 'readonly').objectStore(META).get(k));
        },
        async setMeta(k, v) {
            const t = db.transaction(META, 'readwrite');
            t.objectStore(META).put(v, k);
            return done(t);
        },
        // T025: remove exactly one optional metadata record; never clear game files.
        async removeMeta(k) {
            const t = db.transaction(META, 'readwrite');
            t.objectStore(META).delete(k);
            return done(t);
        },
        async get(k) {
            return req(tx('readonly').get(k));
        },
        async hdGet(k) {
            return req(db.transaction(HD, 'readonly').objectStore(HD).get(k));
        },
        async hdPutMany(entries) {
            const t = db.transaction(HD, 'readwrite');
            const s = t.objectStore(HD);
            for (const [k, v] of entries)
                s.put(v, k);
            return done(t);
        },
        // Explicit maintenance only: normal gameplay never calls this.
        // The full site fallback must remain available for old runtime rollback.
        async hdPrepareCompaction(rollbackFull) {
            const s = db.transaction(HD, 'readonly').objectStore(HD);
            const [legacyInfo,legacyPruned,additiveInfo] = await Promise.all(
                ['info','pruned','t015-v1:info'].map(k=>req(s.get(k))));
            const plan=await prepareHdCompaction({rollbackFull,legacyInfo,legacyPruned,additiveInfo});
            return {summary:plan.summary, apply:options=>plan.apply(db,options)};
        },
        async hdClear() {
            const t = db.transaction(HD, 'readwrite');
            t.objectStore(HD).clear();
            return done(t);
        },
    };
}
