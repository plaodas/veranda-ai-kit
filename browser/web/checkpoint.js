"use strict";

const CHECKPOINT_SCHEMA = 2;
const CHECKPOINT_LIMIT_BYTES = 2_000_000;
const FIELDS = ["schema", "implementation", "source", "context", "batch", "limit",
    "vocabulary", "step", "batchRandom", "buffers"];

async function sha256Hex(data) {
    const digest = await crypto.subtle.digest("SHA-256", data);
    return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
}

function canonicalPayload(record) {
    return Object.fromEntries(FIELDS.map(key => [key, record[key]]));
}

async function checksum(record) {
    return sha256Hex(new TextEncoder().encode(JSON.stringify(canonicalPayload(record))));
}

function encode(bytes) {
    let raw = "";
    for (let i = 0; i < bytes.length; i += 8192) raw += String.fromCharCode(...bytes.subarray(i, i + 8192));
    return btoa(raw);
}

function decode(b64) {
    return Uint8Array.from(atob(b64), char => char.charCodeAt(0));
}

function floatData(b64) {
    return new Float32Array(decode(b64).buffer);
}

async function sealCheckpoint(data) {
    const record = canonicalPayload({schema: CHECKPOINT_SCHEMA, ...data});
    record.integrity = await checksum(record);
    return record;
}

async function validateCheckpoint(saved, expected, count) {
    if (!saved || typeof saved !== "object" || Array.isArray(saved) || saved.schema !== CHECKPOINT_SCHEMA) {
        throw new Error("この版の保存形式に対応していません。");
    }
    if (Object.keys(saved).length !== FIELDS.length + 1 ||
        ![...FIELDS, "integrity"].every(key => Object.hasOwn(saved, key))) {
        throw new Error("保存ファイルに不足または未知の項目があります。");
    }
    for (const key of ["implementation", "source", "context", "batch", "limit"]) {
        if (saved[key] !== expected[key]) throw new Error("保存ファイルの実装版または学習条件が一致しません。");
    }
    if (!Array.isArray(saved.vocabulary) || saved.vocabulary.length !== expected.vocabulary.length ||
        !saved.vocabulary.every((char, i) => char === expected.vocabulary[i]) ||
        !Number.isInteger(saved.step) || saved.step < 0 || saved.step > expected.limit ||
        !Number.isInteger(saved.batchRandom) || saved.batchRandom < 1 || saved.batchRandom > 0xffffffff) {
        throw new Error("保存されている語彙、更新数、または乱数状態が不正です。");
    }
    const b64Length = 4 * Math.ceil((4 * count) / 3);
    if (!Array.isArray(saved.buffers) || saved.buffers.length !== 3 ||
        !saved.buffers.every(buffer => typeof buffer === "string" && buffer.length === b64Length) ||
        typeof saved.integrity !== "string" || !/^[0-9a-f]{64}$/.test(saved.integrity)) {
        throw new Error("保存された配列の長さまたは検査値が不正です。");
    }
    if (await checksum(saved) !== saved.integrity) {
        throw new Error("保存ファイルの SHA-256 が一致しません。");
    }
    return saved.buffers.map((buffer, index) => {
        let values;
        try { values = floatData(buffer); }
        catch { throw new Error("保存された配列を読み取れません。"); }
        const bytes = new Uint8Array(values.buffer);
        if (values.length !== count || encode(bytes) !== buffer ||
            values.some(value => !Number.isFinite(value) || (index === 2 && value < 0))) {
            throw new Error("保存された配列に不正な値があります。");
        }
        return values;
    });
}

function parseCheckpoint(text) {
    if (new TextEncoder().encode(text).length > CHECKPOINT_LIMIT_BYTES) {
        throw new Error("保存ファイルが大きすぎます。");
    }
    try { return JSON.parse(text); }
    catch { throw new Error("保存ファイルを JSON として読み取れません。"); }
}
