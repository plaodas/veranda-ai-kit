"use strict";

const DB_NAME = "veranda-ai-kit";
const DB_VERSION = 2;
const CORE_STORES = {
    individuals: {keyPath: "id"},
    snapshots: {keyPath: ["individualId", "slot"]},
    observations: {keyPath: "id"},
};
const STORES = {...CORE_STORES, records: {keyPath: "id"}};
const STORE_NAMES = Object.keys(STORES);

function openLibrary(name = DB_NAME, onNotice = () => {}) {
    return new Promise((resolve, reject) => {
        const request = indexedDB.open(name, DB_VERSION);
        let upgradeError;
        request.onupgradeneeded = ({oldVersion}) => {
            const db = request.result;
            try {
                if (oldVersion === 1 && Object.keys(CORE_STORES).some(store => !db.objectStoreNames.contains(store))) {
                    throw new Error("旧版の保存データに必要な項目がありません。");
                }
                if (oldVersion < 1) {
                    for (const [store, options] of Object.entries(CORE_STORES)) {
                        const created = db.createObjectStore(store, options);
                        if (store !== "individuals") created.createIndex("individual", "individualId");
                    }
                }
                // V2 adds experiment records. Existing IDs, observations and model bytes stay in place.
                if (oldVersion < 2) {
                    db.createObjectStore("records", STORES.records).createIndex("individual", "individualId");
                }
            } catch (error) {
                upgradeError = new Error("保存データの更新を中止しました。更新前の記録は保持されています。", {cause: error});
                request.transaction.abort();
            }
        };
        request.onblocked = () => onNotice("更新を待っています。ほかの Veranda AI のタブを閉じてください。");
        request.onerror = () => reject(upgradeError || request.error);
        request.onsuccess = () => {
            const db = request.result;
            const close = message => {
                db.close();
                onNotice(message, true);
            };
            db.onversionchange = () => close("保存データの更新を受け付けました。このページを開き直してください。");
            db.onclose = () => close("保存先への接続が閉じました。このページを開き直してください。");
            if (STORE_NAMES.some(store => !db.objectStoreNames.contains(store))) {
                db.close();
                reject(new Error("保存データに必要な項目がありません。元のデータは保持されています。"));
                return;
            }
            resolve(db);
        };
    });
}

function readRequest(request) {
    return new Promise((resolve, reject) => {
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
    });
}

function transact(db, stores, mode, operation) {
    const tx = mode === "readwrite"
        ? db.transaction(stores, mode, {durability: "strict"})
        : db.transaction(stores, mode);
    const finished = new Promise((resolve, reject) => {
        tx.oncomplete = resolve;
        tx.onabort = () => reject(tx.error || new Error("保存処理が中断されました。"));
    });
    return (async () => {
        try {
            // Only IndexedDB requests may be awaited inside operation.
            const work = operation(tx);
            const [result] = await Promise.all([work, finished]);
            return result;
        } catch (error) {
            try { tx.abort(); } catch { /* Already closed. */ }
            await finished.catch(() => {});
            throw error;
        }
    })();
}

function writeLibrary(db, operation) {
    if (!navigator.locks) throw new Error("このブラウザでは安全な同時書き込みを確認できません。閲覧とバックアップをご利用ください。");
    return navigator.locks.request(db.name + "/write", {ifAvailable: true}, lock => {
        if (!lock) throw new Error("別のタブで保存または栽培を実行中です。このタブでは引き続き閲覧できます。");
        return operation();
    });
}

function listIndividuals(db) {
    return transact(db, ["individuals"], "readonly", tx => readRequest(tx.objectStore("individuals").getAll()));
}

async function readIndividual(db, id) {
    return transact(db, STORE_NAMES, "readonly", async tx => {
        const [individual, latest, observations, records] = await Promise.all([
            readRequest(tx.objectStore("individuals").get(id)),
            readRequest(tx.objectStore("snapshots").get([id, "latest"])),
            readRequest(tx.objectStore("observations").index("individual").getAll(id)),
            readRequest(tx.objectStore("records").index("individual").getAll(id)),
        ]);
        if (!individual) throw new Error("個体が見つかりません。");
        return {individual, latest, observations, records};
    });
}

function savePoint(db, individual, checkpoint, {observation, record, create = false, keepInitial = false} = {}) {
    if (!checkpoint || !Number.isInteger(checkpoint.step)) throw new Error("有効な保存点を取得できませんでした。");
    return transact(db, STORE_NAMES, "readwrite", async tx => {
        const individuals = tx.objectStore("individuals");
        const snapshots = tx.objectStore("snapshots");
        const existing = await readRequest(individuals.get(individual.id));
        if (create ? existing : (!existing || individual.revision !== existing.revision ||
            checkpoint.step < existing.latestStep)) {
            throw new Error("保存済みの個体が更新されています。個体を開き直してください。");
        }
        const next = {...individual, updatedAt: new Date().toISOString(),
            latestStep: checkpoint.step, revision: individual.revision + 1};
        const requests = [
            individuals.put(next),
            snapshots.put({individualId: individual.id, slot: "latest", checkpoint}),
        ];
        if (create && keepInitial) {
            requests.push(snapshots.add({individualId: individual.id, slot: "initial", checkpoint}));
        }
        if (observation) {
            const historical = "observation:" + observation.id;
            requests.push(snapshots.add({individualId: individual.id, slot: historical, checkpoint}));
            requests.push(tx.objectStore("observations").add({...observation, snapshot: historical}));
        }
        if (record) requests.push(tx.objectStore("records").put(record));
        await Promise.all(requests.map(readRequest));
        return next;
    });
}

function readArchive(db, onlyId) {
    return transact(db, STORE_NAMES, "readonly", async tx => {
        const family = [];
        const reviews = new Map();
        if (onlyId) {
            const individuals = tx.objectStore("individuals");
            const seen = new Set();
            const pending = [onlyId];
            for (const id of pending) {
                if (seen.has(id)) continue;
                const row = await readRequest(individuals.get(id));
                if (!row) throw new Error("個体の来歴を確認できません。全体のバックアップをお試しください。");
                seen.add(id);
                family.push(row);
                if (row.parent) pending.push(row.parent.individualId);
                const reviewId = row.parent?.reviewId;
                if (reviewId && !reviews.has(reviewId)) {
                    const record = await readRequest(tx.objectStore("records").get(reviewId));
                    if (record?.kind !== "selection") throw new Error("親の選抜記録を確認できません。");
                    reviews.set(reviewId, record);
                    pending.push(...record.order.map(candidate => candidate.individualId));
                }
            }
        }
        const entries = await Promise.all(STORE_NAMES.map(async name => {
            const store = tx.objectStore(name);
            if (!onlyId) return [name, await readRequest(store.getAll())];
            if (name === "individuals") return [name, family];
            const sets = await Promise.all(family.map(row =>
                readRequest(store.index("individual").getAll(row.id))));
            return [name, name === "records" ? sets.flat().concat([...reviews.values()]) : sets.flat()];
        }));
        return Object.fromEntries(entries);
    });
}

function mergeArchive(db, data) {
    return transact(db, STORE_NAMES, "readwrite", async tx => {
        for (const name of STORE_NAMES) {
            const store = tx.objectStore(name);
            for (const row of data[name]) {
                const key = name === "snapshots" ? [row.individualId, row.slot] : row.id;
                const existing = await readRequest(store.get(key));
                if (existing) {
                    if (canonicalJSON(existing) !== canonicalJSON(row)) {
                        throw new Error("バックアップに同じ識別子を持つ別の記録があります。現在の記録を保持しました。");
                    }
                } else {
                    await readRequest(store.add(row));
                }
            }
        }
    });
}
