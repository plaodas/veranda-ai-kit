"use strict";

const USER_TEXT_LIMIT = 64 * 1024;
const USER_VOCABULARY_LIMIT = 2046;
const USER_TEXT_KIND = "local-utf8";

function normalizeTrainingText(raw) {
    return raw.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n")
        .split("\n").filter(line => line.trim()).join("\n");
}

function usesLocalText(metadata) {
    return metadata?.kind === USER_TEXT_KIND;
}

function summarizeLocalText(raw, context) {
    if (/[\u0000-\u0008\u000b-\u000c\u000e-\u001f\u007f]/u.test(raw)) {
        throw new Error("テキストに利用できない制御文字が含まれています。UTF-8 のプレーンテキストとして保存し直してください。");
    }
    const normalized = normalizeTrainingText(raw);
    const lines = normalized.split("\n");
    if (lines.length < 2) throw new Error("空白だけの行を除き、学習用と保留用に分けられるように2行以上の文章を用意してください。");
    const split = splitBoundary(normalized);
    const chars = Array.from(normalized);
    if (split <= context) {
        throw new Error("学習側が短すぎます。文章を増やすか、文脈が短い練習用を選んでください。");
    }
    const vocabulary = new Set(chars.slice(0, split)).size;
    if (vocabulary > USER_VOCABULARY_LIMIT) {
        throw new Error("学習側の文字の種類が多すぎます。文字の種類を2,046以下に減らしてください。");
    }
    return {normalized, split, heldOut: chars.length - split, vocabulary};
}

async function sourceMetadata(rawText, bytes, sourceName, origin, license, basis = "uploaded") {
    return {kind: USER_TEXT_KIND, encoding: "UTF-8", normalization: "utf8-lines-v1", basis,
        rawText, rawSha256: await sha256Hex(bytes), sourceName, origin, license};
}

async function validateLocalText(data, context) {
    valid(data.encoding === "UTF-8" && data.normalization === "utf8-lines-v1" &&
        ["uploaded", "checkpoint"].includes(data.basis) &&
        typeof data.rawText === "string" && data.rawText.length <= USER_TEXT_LIMIT &&
        typeof data.sourceName === "string" && data.sourceName.length <= 255 &&
        typeof data.origin === "string" && data.origin.length <= 200 &&
        typeof data.license === "string" && data.license.length <= 300 && hash(data.rawSha256),
    "持ち込みテキストの出典または前処理情報が不正です。");
    const bytes = encoder.encode(data.rawText);
    valid(bytes.length && bytes.length <= USER_TEXT_LIMIT &&
        new TextDecoder("utf-8", {fatal: true, ignoreBOM: true}).decode(bytes) === data.rawText &&
        await sha256Hex(bytes) === data.rawSha256,
        "持ち込みテキストの原文と SHA-256 が一致しません。");
    return summarizeLocalText(data.rawText, context).normalized;
}

let draftText, inputChanged = 0;

function updateTextPreview() {
    const preview = ui("text-preview");
    const status = ui("text-status");
    preview.hidden = true;
    if (!draftText) return;
    try {
        const info = summarizeLocalText(draftText.rawText, ASSETS.profiles[ui("profile").value].context);
        status.textContent = "学習側 " + info.split + "文字 · 保留側 " + info.heldOut + "文字 · 学習側の文字種 " +
            info.vocabulary + "種類（予約2種を除く）。";
        preview.textContent = Array.from(info.normalized).slice(0, 600).join("");
        preview.hidden = false;
    } catch (error) { status.textContent = error.message; }
}

async function chooseTrainingFile() {
    const file = ui("training-text").files[0];
    const revision = ++inputChanged;
    draftText = undefined;
    ui("text-preview").hidden = true;
    if (!file) { ui("text-status").textContent = ""; return; }
    ui("text-status").textContent = "テキストを確認しています。";
    try {
        if (file.size === 0 || file.size > USER_TEXT_LIMIT) throw new Error("空でない64 KiB以下のテキストを選んでください。");
        const bytes = await file.arrayBuffer();
        let rawText;
        try { rawText = new TextDecoder("utf-8", {fatal: true, ignoreBOM: true}).decode(bytes); }
        catch { throw new Error("UTF-8として読み取れません。テキストエディターでUTF-8に変換してください。"); }
        const metadata = await sourceMetadata(rawText, bytes, file.name.slice(0, 255), "", "");
        if (revision !== inputChanged) return;
        draftText = metadata;
        updateTextPreview();
    } catch (error) {
        if (revision === inputChanged) ui("text-status").textContent = error.message;
    }
}

function selectedTrainingText(profile) {
    const input = ui("training-text");
    if (!input.files.length) return undefined;
    if (!draftText) {
        throw new Error("学習テキストの確認が終わっていません。表示された内容を確認するか、同梱テキストに戻してください。");
    }
    summarizeLocalText(draftText.rawText, ASSETS.profiles[profile].context);
    return {...draftText, origin: ui("text-origin").value.trim(), license: ui("text-rights").value.trim()};
}

function clearTrainingText() {
    ui("training-text").value = "";
    ui("text-origin").value = "";
    ui("text-rights").value = "";
    chooseTrainingFile();
}
