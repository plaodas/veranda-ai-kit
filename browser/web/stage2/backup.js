"use strict";

const BACKUP_KIND = "veranda-ai-kit-library";
const BACKUP_VERSION = 1;
const LOCAL_TEXT_BACKUP_VERSION = 3;
const BACKUP_LIMIT = 128 * 1024 * 1024;
const encoder = new TextEncoder();

function canonicalJSON(value) {
    if (Array.isArray(value)) return "[" + value.map(canonicalJSON).join(",") + "]";
    if (value !== null && typeof value === "object") {
        return "{" + Object.keys(value).sort().map(key =>
            JSON.stringify(key) + ":" + canonicalJSON(value[key])).join(",") + "}";
    }
    return JSON.stringify(value);
}

function backupPayload(data, version) {
    return {kind: BACKUP_KIND, version, data};
}

async function makeBackup(data) {
    const containsBreeding = data.records.some(record => record.kind === "selection") ||
        data.snapshots.some(row => row.slot === "initial");
    if (containsBreeding && !ASSETS.comparison) throw new Error("比較・育種の記録を含むため、対応する版から書き出してください。");
    const containsLocalText = data.individuals.some(row => usesLocalText(row.conditions.data));
    const payload = backupPayload(data, containsLocalText ? LOCAL_TEXT_BACKUP_VERSION :
        containsBreeding ? 2 : BACKUP_VERSION);
    const integrity = await sha256Hex(encoder.encode(canonicalJSON(payload)));
    const blob = new Blob([JSON.stringify({...payload, integrity})], {type: "application/json"});
    if (blob.size > BACKUP_LIMIT) throw new Error("一括ファイルの上限を超えました。個体ごとの書き出しをお試しください。");
    return blob;
}

function valid(condition, detail) {
    if (!condition) throw new Error("バックアップの内容を確認できません。 " + detail);
}

const object = value => value !== null && typeof value === "object" && !Array.isArray(value);
const identifier = value => typeof value === "string" && /^[\w-]{1,100}$/.test(value);
const hash = value => typeof value === "string" && /^[a-f0-9]{64}$/.test(value);
const date = value => typeof value === "string" && Number.isFinite(Date.parse(value));
const count = value => Number.isSafeInteger(value) && value >= 0;

async function validateArchive(data, version) {
    valid(object(data) && STORE_NAMES.every(name => Array.isArray(data[name])) &&
        Object.keys(data).length === STORE_NAMES.length, "記録の一覧がそろっていません。");

    const individuals = new Map();
    const localSource = new Map();
    for (const individual of data.individuals) {
        valid(object(individual) && identifier(individual.id) && !individuals.has(individual.id) &&
            identifier(individual.generationId) && typeof individual.name === "string" &&
            date(individual.createdAt) && date(individual.updatedAt) &&
            count(individual.latestStep) && Number.isSafeInteger(individual.revision) && individual.revision > 0 &&
            identifier(individual.profile) && object(individual.provenance), "個体の項目が不正です。");
        valid(individual.archived === undefined || typeof individual.archived === "boolean",
            "片付けの状態が不正です。");
        const c = individual.conditions;
        valid(object(c) && hash(c.engine) && hash(c.textSha256) && c.model === "Seed-S" &&
            count(c.splitCodePoints) && Number.isInteger(c.parameters) && c.parameters > 0 && c.parameters <= 200000 &&
            Number.isInteger(c.context) && c.context >= 1 && c.context <= 64 &&
            [2, 8].includes(c.batch) && [50, 5000].includes(c.limit) && individual.latestStep <= c.limit &&
            Array.isArray(c.vocabulary) && c.vocabulary.length > 0 && c.vocabulary.length <= 4094 &&
            c.vocabulary.every(char => typeof char === "string" && Array.from(char).length === 1) &&
            new Set(c.vocabulary).size === c.vocabulary.length && object(c.data) && object(c.seeds) &&
            c.arrays?.type === "float32" && c.arrays?.byteOrder === "little-endian" &&
            canonicalJSON(c.arrays.order) === '["weights","adamFirst","adamSecond"]',
        "実験条件または配列の仕様が不正です。");
        if (usesLocalText(c.data)) {
            valid(version === LOCAL_TEXT_BACKUP_VERSION, "持ち込みテキストにはバックアップ形式 v3 が必要です。");
            localSource.set(individual.id, await validateLocalText(c.data, c.context));
        }
        individuals.set(individual.id, individual);
    }

    const snapshots = new Map();
    const key = (id, slot) => id + "/" + slot;
    const verifiedSources = new Map();
    const profiles = new Map();
    for (const row of data.snapshots) {
        const individual = individuals.get(row?.individualId);
        const cp = row?.checkpoint;
        valid(individual && typeof row.slot === "string" &&
            (row.slot === "latest" || (ASSETS.comparison && row.slot === "initial" && individual.provenance.kind === "bred") ||
                /^observation:[\w-]{1,100}$/.test(row.slot)) &&
            !snapshots.has(key(row.individualId, row.slot)) &&
            object(cp) && typeof cp.source === "string" && cp.source.length <= CHECKPOINT_LIMIT_BYTES,
        "保存点の識別子または学習データが不正です。");
        const c = individual.conditions;
        let textHash = verifiedSources.get(cp.source);
        if (!textHash) {
            textHash = await sha256Hex(encoder.encode(cp.source));
            verifiedSources.set(cp.source, textHash);
        }
        valid(textHash === c.textSha256 && splitBoundary(cp.source) === c.splitCodePoints, "学習データが実験条件と一致しません。");
        if (localSource.has(individual.id)) {
            valid(cp.source === localSource.get(individual.id), "保存点の学習テキストが持ち込み原文と一致しません。");
        }

        let expected = {implementation: c.engine, source: cp.source, context: c.context,
            batch: c.batch, limit: c.limit, vocabulary: c.vocabulary};
        if (c.engine === ASSETS.implementation) {
            const profileKey = individual.profile + "/" + (localSource.has(individual.id) ? c.data.rawSha256 : "bundled");
            if (!profiles.has(profileKey)) {
                profiles.set(profileKey, await withEngine(individual.profile, c.engine,
                    async (engine, ready) => ({checkpoint: await engine.checkpoint(), count: ready.parameters}), c.data));
            }
            const reference = profiles.get(profileKey);
            valid(canonicalJSON(c.vocabulary) === canonicalJSON(reference.checkpoint.vocabulary) &&
                c.parameters === reference.count && c.context === reference.checkpoint.context &&
                c.batch === reference.checkpoint.batch && c.limit === reference.checkpoint.limit &&
                cp.source === reference.checkpoint.source, "現在のエンジンの学習条件と一致しません。");
            expected = reference.checkpoint;
        }
        await validateCheckpoint(cp, expected, c.parameters);
        valid(cp.step <= individual.latestStep &&
            (row.slot !== "latest" || cp.step === individual.latestStep), "保存済み更新数が一致しません。");
        snapshots.set(key(row.individualId, row.slot), row);
    }

    const observations = new Map();
    for (const obs of data.observations) {
        const row = snapshots.get(key(obs?.individualId, obs?.snapshot));
        valid(row && identifier(obs.id) && !observations.has(obs.id) && obs.snapshot === "observation:" + obs.id &&
            obs.step === row.checkpoint.step && date(obs.createdAt) && typeof obs.text === "string" &&
            obs.generation?.seed === 2029 && obs.generation?.characters === Array.from(obs.text).length,
        "観察点と生成文の対応を確認できません。");
        observations.set(obs.id, obs);
    }
    for (const row of snapshots.values()) {
        valid(["latest", "initial"].includes(row.slot) ||
            observations.get(row.slot.slice("observation:".length))?.individualId === row.individualId,
            "観察点の参照が見つかりません。");
    }
    const records = new Map();
    for (const record of data.records) {
        valid(identifier(record?.id) && !records.has(record.id) && date(record.createdAt),
            "実験記録の識別子が不正です。");
        records.set(record.id, record);
        if (record.kind === "selection" && ASSETS.comparison) {
            valid(validateSelection(record, individuals, observations), "選抜記録の参照先や条件を確認できません。");
            continue;
        }
        const individual = individuals.get(record?.individualId);
        valid(individual, "実験記録に対応する個体がありません。");
        if (record.kind === "session") {
            valid(date(record.updatedAt) && count(record.fromStep) && count(record.toStep) &&
                record.fromStep <= record.toStep && record.toStep <= individual.latestStep &&
                Number.isFinite(record.lastLoss) && record.lastLoss >= 0 &&
                ["running", "completed", "paused", "hidden"].includes(record.reason),
            "学習セッションが不正です。");
        } else if (record.kind === "journal" || record.kind === "bookmark") {
            const obs = observations.get(record.observationId);
            valid(typeof record.text === "string" && obs?.individualId === record.individualId,
                "メモと観察点の対応を確認できません。");
            if (record.kind === "bookmark") {
                const chars = Array.from(obs.text);
                valid(count(record.start) && count(record.end) && record.start < record.end && record.end <= chars.length &&
                    chars.slice(record.start, record.end).join("") === record.excerpt, "しおりの位置が不正です。");
            }
        } else {
            valid(false, "この実験記録の種類には対応していません。");
        }
    }
    for (const individual of individuals.values()) {
        valid(snapshots.has(key(individual.id, "latest")), "個体の最新保存点がありません。");
        if (individual.parent !== null) {
            const parent = observations.get(individual.parent?.observationId);
            const parentPoint = parent && snapshots.get(key(parent.individualId, parent.snapshot)).checkpoint;
            valid(parent && parent.individualId === individual.parent.individualId &&
                parent.individualId !== individual.id &&
                parentPoint.integrity === individual.parent.integrity,
            "親の観察点を確認できません。");
            if (ASSETS.comparison && individual.provenance.kind === "bred") {
                const initial = snapshots.get(key(individual.id, "initial"))?.checkpoint;
                valid(initial?.step === 0 && initial.batchRandom === individual.conditions.seeds.batch &&
                    initial.buffers[0] === parentPoint.buffers[0] && initial.buffers.slice(1).every(bytes => /^A+={0,2}$/.test(bytes)) &&
                    initial.source === parentPoint.source && initial.implementation === parentPoint.implementation &&
                    initial.context === parentPoint.context && initial.batch === parentPoint.batch &&
                    initial.limit === parentPoint.limit && canonicalJSON(initial.vocabulary) === canonicalJSON(parentPoint.vocabulary),
                "子の初期状態が親の観察と一致しません。");
                valid(individual.parent.reviewId === null ||
                    selectedBy(records.get(individual.parent.reviewId), parent.individualId, parent.id),
                "親の選抜記録が一致しません。");
            }
        }
        valid(individual.provenance.kind !== "bred" || individual.parent !== null, "子の来歴が見つかりません。");
        const lineage = new Set();
        for (let ancestor = individual; ancestor; ancestor = individuals.get(ancestor.parent?.individualId)) {
            valid(!lineage.has(ancestor.id), "個体の来歴が循環しています。");
            lineage.add(ancestor.id);
        }
    }
}

async function decodeBackup(raw) {
    valid(object(raw) && raw.kind === BACKUP_KIND && [BACKUP_VERSION, 2, LOCAL_TEXT_BACKUP_VERSION].includes(raw.version),
        "この版のバックアップ形式には対応していません。");
    valid(Object.keys(raw).length === 4 && hash(raw.integrity), "SHA-256 の項目が不正です。");
    valid(await sha256Hex(encoder.encode(canonicalJSON(backupPayload(raw.data, raw.version)))) === raw.integrity,
        "SHA-256 が一致しません。");
    await validateArchive(raw.data, raw.version);
    return raw.data;
}

async function openLegacyCheckpoint(db, raw) {
    const profile = Object.keys(ASSETS.profiles).find(key => {
        const config = ASSETS.profiles[key];
        return raw?.context === config.context && raw.batch === config.batch && raw.limit === config.target;
    });
    if (!profile || raw.schema !== CHECKPOINT_SCHEMA || raw.implementation !== ASSETS.implementation) {
        throw new Error("この保存ファイルの形式・エンジン版・学習条件には対応していません。");
    }
    let dataset;
    if (typeof raw.source === "string" && raw.source !== normalizeTrainingText(ASSETS.profiles[profile].source)) {
        const bytes = encoder.encode(raw.source);
        if (bytes.length > USER_TEXT_LIMIT) throw new Error("保存点の学習テキストが64 KiBを超えています。");
        summarizeLocalText(raw.source, raw.context);
        dataset = await sourceMetadata(raw.source, bytes, "", "チェックポイントに含まれる正規化済みテキスト",
            "", "checkpoint");
    }
    return withEngine(profile, raw.implementation, async (engine, ready) => {
        await engine.restore(raw);
        const individual = await createIndividual("ファイルから復元した個体", profile, ready, raw,
            {kind: "poc-checkpoint", integrity: raw.integrity}, null, dataset);
        return savePoint(db, individual, raw, {create: true});
    }, dataset);
}
