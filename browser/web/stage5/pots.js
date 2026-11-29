"use strict";

function setPotArchived(db, id, archived) {
    return transact(db, ["individuals"], "readwrite", async tx => {
        const store = tx.objectStore("individuals");
        const individual = await readRequest(store.get(id));
        if (!individual) throw new Error("個体が見つかりません。");
        if (Boolean(individual.archived) === archived) return;
        if (archived) individual.archived = true;
        else delete individual.archived;
        individual.updatedAt = new Date().toISOString();
        individual.revision++;
        await readRequest(store.put(individual));
    });
}

function countReviewsReferencing(store, id, observations) {
    return new Promise((resolve, reject) => {
        let matches = 0;
        const request = store.openCursor();
        request.onerror = () => reject(request.error);
        request.onsuccess = () => {
            const cursor = request.result;
            if (!cursor) { resolve(matches); return; }
            const record = cursor.value;
            if (record.kind === "selection") {
                if (!Array.isArray(record.order)) {
                    reject(new Error("参照を確認できない比較・選抜記録があります。"));
                    return;
                }
                if (record.order.some(entry => entry?.individualId === id ||
                    observations.has(entry?.observationId))) matches++;
            }
            cursor.continue();
        };
    });
}

async function inspectPotDeletion(tx, id) {
    const store = tx.objectStore("individuals");
    const records = tx.objectStore("records");
    const [individual, individuals, observationKeys, snapshotKeys, recordKeys] = await Promise.all([
        readRequest(store.get(id)), readRequest(store.getAll()),
        readRequest(tx.objectStore("observations").index("individual").getAllKeys(id)),
        readRequest(tx.objectStore("snapshots").index("individual").getAllKeys(id)),
        readRequest(records.index("individual").getAllKeys(id)),
    ]);
    if (!individual) throw new Error("個体が見つかりません。");
    const observations = new Set(observationKeys);
    const children = individuals.filter(other =>
        other.parent?.individualId === id || observations.has(other.parent?.observationId));
    const reviews = await countReviewsReferencing(records, id, observations);
    const blockers = [];
    if (children.length) blockers.push("この個体の観察を親として参照する子個体が " + children.length + " 体あります。");
    if (reviews) blockers.push("この個体の観察を候補として参照する比較・選抜記録が " + reviews + " 件あります。");
    const keys = {snapshots: snapshotKeys, observations: observationKeys, records: recordKeys};
    // Check the same set of records again when the user confirms, including edits in another tab.
    const token = JSON.stringify([id, individual.revision, keys]);
    return {individual, keys, blockers, token};
}

function previewPotDeletion(db, id) {
    return transact(db, STORE_NAMES, "readonly", tx => inspectPotDeletion(tx, id));
}

function deletePot(db, id, confirmation) {
    return transact(db, STORE_NAMES, "readwrite", async tx => {
        const removal = await inspectPotDeletion(tx, id);
        if (removal.blockers.length) throw new Error(removal.blockers.join(" "));
        if (removal.token !== confirmation) {
            throw new Error("確認後に個体または関連記録が更新されました。削除する内容をもう一度確認してください。");
        }
        const requests = [];
        for (const [name, keys] of Object.entries(removal.keys)) {
            const store = tx.objectStore(name);
            for (const key of keys) requests.push(store.delete(key));
        }
        requests.push(tx.objectStore("individuals").delete(id));
        await Promise.all(requests.map(readRequest));
    });
}
