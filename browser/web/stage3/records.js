"use strict";

function renameIndividual(db, id, name) {
    if (typeof name !== "string" || name.length > 80) throw new Error("名前は80文字以内で入力してください。");
    return transact(db, ["individuals"], "readwrite", async tx => {
        const store = tx.objectStore("individuals");
        const individual = await readRequest(store.get(id));
        if (!individual) throw new Error("個体が見つかりません。");
        if (individual.name === name) return;
        await readRequest(store.put({...individual, name, revision: individual.revision + 1,
            updatedAt: new Date().toISOString()}));
    });
}

function saveObservationRecord(db, individualId, observationId, entry) {
    return transact(db, ["observations", "records"], "readwrite", async tx => {
        const obs = await readRequest(tx.objectStore("observations").get(observationId));
        if (obs?.individualId !== individualId) throw new Error("元の観察を開き直してください。");
        if (entry.kind === "bookmark") {
            const excerpt = rangeOf(obs.text, entry.start, entry.end)?.excerpt;
            if (excerpt !== entry.excerpt) throw new Error("選んだ一節を確認できませんでした。");
        } else if (entry.kind !== "journal" || !entry.text.trim() || entry.text.length > 10000) {
            throw new Error("日誌には1〜10,000文字を入力してください。");
        }
        const row = {...entry, id: crypto.randomUUID(), individualId, observationId,
            createdAt: new Date().toISOString()};
        await readRequest(tx.objectStore("records").add(row));
        return row;
    });
}

function readShelf(db) {
    return transact(db, ["observations", "records"], "readonly", async tx => {
        const [observations, records] = await Promise.all([
            readRequest(tx.objectStore("observations").getAll()),
            readRequest(tx.objectStore("records").getAll()),
        ]);
        return {observations, marks: records.filter(record => record.kind === "bookmark")};
    });
}

function rangeOf(text, start, end) {
    const chars = Array.from(text);
    if (!Number.isInteger(start) || !Number.isInteger(end) || start < 0 || end > chars.length || start >= end) return;
    const excerpt = chars.slice(start, end).join("");
    if (excerpt.trim()) return {start, end, excerpt};
}

function rangeFromField(text, displayed, first, last) {
    // The textarea turns every CRLF or CR into a single LF. Count in the saved source.
    const offsets = [0];
    for (const token of text.matchAll(/\r\n|[\s\S]/g)) offsets.push(token.index + token[0].length);
    if (first === last || offsets.length !== displayed.length + 1) return;
    const excerpt = text.slice(offsets[first], offsets[last]);
    const start = Array.from(text.slice(0, offsets[first])).length;
    const end = Array.from(text.slice(0, offsets[last])).length;
    const range = rangeOf(text, start, end);
    if (range?.excerpt === excerpt) return range;
}
