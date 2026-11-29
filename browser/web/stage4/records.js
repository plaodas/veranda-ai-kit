"use strict";

const ANONYMOUS_FORMAT = "veranda-anonymous-reading";
const GENERATION_SETTINGS = {prompt: "", seed: 2029, temperature: 0.8, topK: 20, characters: 56};
const EVALUATION_METHODS = ["人間のみ", "外部AIを参考にした", "外部AIによる評価"];
const OTHER_DECISIONS = ["同率", "選抜なし", "評価不能"];

const candidateLabel = index => String.fromCharCode(65 + index);
const decisionLabels = length => Array.from({length}, (_, index) => candidateLabel(index)).concat(OTHER_DECISIONS);

async function chooseModelSeed(db, input) {
    if (input !== "") {
        const seed = Number(input);
        if (!Number.isInteger(seed) || seed < 1 || seed > 0xffffffff) {
            throw new Error("初期化シードは1〜4294967295の整数を入力してください。");
        }
        return seed;
    }
    const used = new Set((await listIndividuals(db)).map(individual => individual.conditions.seeds.model));
    const draws = new Uint32Array(1);
    let seed;
    do { seed = crypto.getRandomValues(draws)[0]; } while (!seed || used.has(seed));
    return seed;
}

function readCandidates(tx, entries) {
    return Promise.all(entries.map(async entry => {
        const [individual, observation] = await Promise.all([
            readRequest(tx.objectStore("individuals").get(entry.individualId)),
            readRequest(tx.objectStore("observations").get(entry.observationId)),
        ]);
        if (!individual || observation?.individualId !== individual.id) throw new Error("選んだ観察が見つかりません。");
        return {individual, observation};
    }));
}

function checkEntries(entries) {
    return Array.isArray(entries) && entries.length >= 2 && entries.length <= 6 &&
        entries.every(item => identifier(item?.individualId) && identifier(item?.observationId)) &&
        new Set(entries.map(entry => entry.individualId)).size === entries.length;
}

function verifyAnonymousConditions(candidates) {
    if (candidates.some(({individual, observation}) => individual.conditions.engine !== ASSETS.implementation ||
        observation.generation.seed !== GENERATION_SETTINGS.seed ||
        observation.generation.characters !== GENERATION_SETTINGS.characters)) {
        throw new Error("匿名比較には同じ生成条件を確認できる観察が必要です。名前付きの比較はそのまま使えます。");
    }
}

function randomPresentation(entries, seed) {
    let state = seed;
    // Start from a stable order so the saved seed reproduces the displayed order.
    const order = entries.toSorted((a, b) => a.individualId < b.individualId ? -1 : 1);
    for (let index = order.length - 1; index > 0; index--) {
        state ^= state << 13;
        state ^= state >>> 17;
        state ^= state << 5;
        const next = Math.floor((state >>> 0) / 4294967296 * (index + 1));
        [order[index], order[next]] = [order[next], order[index]];
    }
    return order;
}

function readComparison(db, entries) {
    if (!checkEntries(entries)) throw new Error("異なる個体を2〜6体選んでください。");
    return transact(db, ["individuals", "observations"], "readonly", tx => readCandidates(tx, entries));
}

function createReview(db, entries) {
    if (!checkEntries(entries)) throw new Error("異なる個体を2〜6体選んでください。");
    return transact(db, ["individuals", "observations", "records"], "readwrite", async tx => {
        verifyAnonymousConditions(await readCandidates(tx, entries));
        const seed = crypto.getRandomValues(new Uint32Array(1))[0] || 1;
        const review = {kind: "selection", id: crypto.randomUUID(), createdAt: new Date().toISOString(),
            presentationSeed: seed, order: randomPresentation(entries, seed), generation: GENERATION_SETTINGS,
            decision: null, revealedAt: null, note: "", method: null, details: ""};
        await readRequest(tx.objectStore("records").add(review));
        return review.id;
    });
}

async function readReview(db, id) {
    return transact(db, ["individuals", "observations", "records"], "readonly", async tx => {
        const review = await readRequest(tx.objectStore("records").get(id));
        if (review?.kind !== "selection") return null;
        const candidates = await readCandidates(tx, review.order);
        const panels = candidates.map(({observation}, index) => ({label: candidateLabel(index), text: observation.text}));
        if (!review.revealedAt) return {id, panels};
        return {id, panels, review, candidates};
    });
}

function listReviews(db) {
    return transact(db, ["records"], "readonly", async tx => {
        const records = await readRequest(tx.objectStore("records").getAll());
        return records.filter(item => item.kind === "selection").map(({id, createdAt, revealedAt, decision}) =>
            ({id, createdAt, revealedAt, decision}));
    });
}

function revealReview(db, id, choice) {
    return transact(db, ["records"], "readwrite", async tx => {
        const records = tx.objectStore("records");
        const review = await readRequest(records.get(id));
        if (review?.kind !== "selection" || review.revealedAt) {
            throw new Error("開票済みの記録は確定しています。画面を開き直してください。");
        }
        if (!decisionLabels(review.order.length).includes(choice.decision) ||
            !EVALUATION_METHODS.includes(choice.method) || choice.note.length > 10000 || choice.details.length > 25000) {
            throw new Error("選択と評価方法を確認してください。");
        }
        const {decision, method, note, details} = choice;
        await readRequest(records.put({...review, decision, method, note, details, revealedAt: new Date().toISOString()}));
    });
}

function readParent(db, individualId, observationId, reviewId) {
    return transact(db, STORE_NAMES, "readonly", async tx => {
        const [individual, observation, review] = await Promise.all([
            readRequest(tx.objectStore("individuals").get(individualId)),
            readRequest(tx.objectStore("observations").get(observationId)),
            reviewId ? readRequest(tx.objectStore("records").get(reviewId)) : undefined,
        ]);
        if (!individual || observation?.individualId !== individualId) throw new Error("親の観察が見つかりません。");
        if (reviewId && !selectedBy(review, individualId, observationId)) throw new Error("この観察は選抜記録の親と一致しません。");
        const saved = await readRequest(tx.objectStore("snapshots").get([individualId, observation.snapshot]));
        if (!saved || saved.checkpoint.step !== observation.step) throw new Error("親の観察時点のモデルを確認できません。");
        return {individual, observation, checkpoint: saved.checkpoint};
    });
}

function selectedBy(review, individualId, observationId) {
    if (review?.kind !== "selection" || !review.revealedAt || !/^[A-F]$/.test(review.decision)) return false;
    const selected = review.order[review.decision.charCodeAt(0) - 65];
    return selected?.individualId === individualId && selected.observationId === observationId;
}

async function breedIndividual(db, {individualId, observationId, reviewId, name}) {
    const {individual, checkpoint} = await readParent(db, individualId, observationId, reviewId);
    return withEngine(individual.profile, individual.conditions.engine, async (engine, ready) => {
        // Reuse the existing initialized buffers and validator. The parent optimizer and RNG are discarded.
        const initial = await engine.checkpoint();
        await engine.restore(checkpoint);
        const childPoint = await sealCheckpoint({...initial,
            buffers: [checkpoint.buffers[0], initial.buffers[1], initial.buffers[2]]});
        const child = await createIndividual(name, individual.profile, ready, childPoint, {kind: "bred"}, null,
            individual.conditions.data);
        child.parent = {individualId, observationId, integrity: checkpoint.integrity, reviewId: reviewId ?? null};
        return savePoint(db, child, childPoint, {create: true, keepInitial: true});
    }, individual.conditions.data);
}

function validateSelection(record, individuals, observations) {
    if (Object.hasOwn(record, "individualId") || !checkEntries(record.order) || !Number.isInteger(record.presentationSeed) ||
        record.presentationSeed < 1 || record.presentationSeed > 0xffffffff ||
        canonicalJSON(record.generation) !== canonicalJSON(GENERATION_SETTINGS) ||
        typeof record.note !== "string" || record.note.length > 10000 ||
        typeof record.details !== "string" || record.details.length > 25000 ||
        canonicalJSON(randomPresentation(record.order, record.presentationSeed)) !== canonicalJSON(record.order)) return false;
    const engines = new Set();
    if (!record.order.every(({individualId, observationId}) => {
        const individual = individuals.get(individualId), obs = observations.get(observationId);
        if (!individual || obs?.individualId !== individualId ||
            obs.generation.seed !== record.generation.seed || obs.generation.characters !== record.generation.characters) return false;
        engines.add(individual.conditions.engine);
        return true;
    }) || engines.size !== 1) return false;
    return record.revealedAt === null ?
        record.decision === null && record.method === null && record.note === "" && record.details === "" :
        date(record.revealedAt) && decisionLabels(record.order.length).includes(record.decision) &&
            EVALUATION_METHODS.includes(record.method);
}
