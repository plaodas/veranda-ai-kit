"use strict";

const ui = id => document.getElementById(id);
const stageView = globalThis.verandaView;
let db, selected, current, busy = false, training = false, stopReason, activeEngine, disconnected = false;
let refreshPending = false;
const fileUrls = new Map();

ui("training-text").onchange = chooseTrainingFile;
ui("reset-training-text").onclick = clearTrainingText;
ui("profile").onchange = updateTextPreview;
ui("notebook-preview").textContent = ASSETS.notebook;

function announce(message, failed = false) {
    ui("status").textContent = message;
    ui("status").dataset.failed = String(failed);
}

function displayError(error) {
    const messages = {
        QuotaExceededError: "保存容量が不足しています。直前に保存した記録は保持されています。必要に応じてファイルを退避してください。",
        VersionError: "このブラウザに新しい版の保存データがあります。対応する版を開いてください。保存データは保持されています。",
        SecurityError: "このページからブラウザの保存先を使えません。配布元の HTTPS ページを開いてください。",
    };
    announce(messages[error?.name] || error?.message || "操作を完了できませんでした。", true);
}

function controls() {
    const available = Boolean(db) && !disconnected;
    const writable = available && !busy && Boolean(navigator.locks);
    const compatible = current?.individual.conditions.engine === ASSETS.implementation &&
        Object.hasOwn(ASSETS.profiles, current.individual.profile);
    ui("refresh").disabled = !available || busy;
    ui("sow").disabled = !writable;
    ui("train").disabled = !writable || !compatible || current.individual.latestStep >= current.individual.conditions.limit;
    ui("observe").disabled = !writable || !compatible;
    ui("pause").disabled = !training || Boolean(stopReason);
    ui("export-all").disabled = !available || busy;
    ui("export-one").disabled = !available || busy || !current;
    ui("persist").hidden = !available || !navigator.storage?.persist || location.protocol === "file:";
    ui("import").disabled = !writable;
    if (!stageView) ui("details").hidden = !current;
    for (const button of ui("individuals").querySelectorAll("button")) button.disabled = busy || !available;
    stageView?.controls(writable);
}

async function updateStorageWarning() {
    try {
        const {usage, quota} = await navigator.storage.estimate();
        if (quota && usage / quota >= 0.8) {
            ui("storage-warning").textContent =
                "ブラウザの保存容量が残り少なくなっています。記録をバックアップしてください。";
        } else {
            ui("storage-warning").textContent = "";
        }
    } catch { /* Storage estimates are optional. */ }
}

function renderIndividual() {
    if (!current) return;
    const {individual, observations, records} = current;
    ui("individual-heading").textContent = individual.name || "無名の個体";
    ui("save-position").textContent = "保存済み " + individual.latestStep.toLocaleString("ja-JP") +
        " 更新／上限 " + individual.conditions.limit.toLocaleString("ja-JP") + " 更新";
    ui("conditions").textContent = JSON.stringify({conditions: individual.conditions, records}, null, 2);
    const fragments = observations.toSorted((a, b) => b.createdAt.localeCompare(a.createdAt)).map(obs => {
        const article = document.createElement("article");
        const heading = document.createElement("h4");
        const text = document.createElement("pre");
        heading.textContent = obs.step.toLocaleString("ja-JP") + " 更新 · " + new Date(obs.createdAt).toLocaleString("ja-JP");
        text.textContent = obs.text;
        article.append(heading, text);
        return article;
    });
    ui("observations").replaceChildren(...fragments);
    if (!observations.length) ui("observations").textContent = "保存された観察はまだありません。";
}

async function refresh(id = selected) {
    const all = (await listIndividuals(db)).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    if (stageView) id = stageView.individualId(id);
    selected = all.some(item => item.id === id) ? id : all[0]?.id;
    current = selected ? await readIndividual(db, selected) : undefined;
    if (stageView) {
        ui("training-progress").textContent = "";
        await stageView.render(all);
        await updateStorageWarning();
        return;
    }
    ui("individuals").replaceChildren(...all.map(item => {
        const row = document.createElement("li");
        const button = document.createElement("button");
        button.type = "button";
        button.textContent = (item.name || "無名の個体") + " · " + item.latestStep.toLocaleString("ja-JP") + " 更新";
        button.setAttribute("aria-pressed", String(item.id === selected));
        button.onclick = () => perform(() => refresh(item.id));
        row.append(button);
        return row;
    }));
    if (!all.length) ui("individuals").textContent = "保存された個体はまだありません。";
    ui("training-progress").textContent = "";
    renderIndividual();
    await updateStorageWarning();
}

function perform(action, write = false) {
    if (busy || !db || disconnected) return;
    busy = true;
    controls();
    return (async () => {
        try {
            if (write) await writeLibrary(db, action);
            else await action();
        } catch (error) {
            displayError(error);
            if (!disconnected) {
                const progress = ui("training-progress").textContent;
                try { await refresh(); } catch { /* Keep the original error. */ }
                if (progress) ui("training-progress").textContent = progress;
            }
        } finally {
            busy = false;
            controls();
            if (refreshPending) {
                refreshPending = false;
                perform(refresh);
            }
        }
    })();
}

function prepareLink(id, blob, filename) {
    const url = URL.createObjectURL(blob);
    const previous = fileUrls.get(id);
    const link = ui(id);
    link.href = url;
    link.download = filename;
    link.hidden = false;
    fileUrls.set(id, url);
    if (previous) URL.revokeObjectURL(previous);
}

function clearLink(id) {
    if (fileUrls.has(id)) URL.revokeObjectURL(fileUrls.get(id));
    fileUrls.delete(id);
    ui(id).removeAttribute("href");
    ui(id).hidden = true;
}

function recoverUnsaved(checkpoint) {
    if (!checkpoint) return;
    prepareLink("recovery-link", new Blob([JSON.stringify(checkpoint)], {type: "application/json"}),
        "veranda-recovery-" + checkpoint.step + ".json");
}

function requestStop(reason) {
    if (!training || stopReason) return;
    stopReason = reason;
    activeEngine?.pause();
    controls();
}

function storedCheckpoint(individual, latest) {
    if (latest?.checkpoint?.step !== individual.latestStep) {
        throw new Error("保存点と個体の更新数が一致しません。観察記録の閲覧とバックアップは可能です。");
    }
    return latest.checkpoint;
}

async function train() {
    const id = selected;
    let {individual, latest} = await readIndividual(db, id);
    const fromStep = individual.latestStep;
    if (fromStep >= individual.conditions.limit) throw new Error("この個体は学習の上限に達しています。");
    const goal = Math.min(fromStep + Number(ui("budget").value), individual.conditions.limit);
    const interval = individual.profile === "short" ? 5 : 25;
    const record = {id: crypto.randomUUID(), individualId: id, kind: "session",
        createdAt: new Date().toISOString(), fromStep, goal, browser: navigator.userAgent, build: ASSETS.build};
    let uncommitted, step = fromStep;
    training = true;
    stopReason = document.hidden ? "hidden" : undefined;
    controls();
    announce("学習状態を読み込んでいます。");
    try {
        await withEngine(individual.profile, individual.conditions.engine, async engine => {
            activeEngine = engine;
            await engine.restore(storedCheckpoint(individual, latest));
            while (!stopReason && step < goal) {
                const result = await engine.train(Math.min(step + interval, goal), progress => {
                    stageView?.progress(progress.step);
                    ui("training-progress").textContent =
                        progress.step + " 更新に到達 · 保存済み " + individual.latestStep + " 更新";
                });
                if (result.step === step) break;
                step = result.step;
                stageView?.progress(step);
                ui("training-progress").textContent = step + " 更新に到達 · 保存中";
                uncommitted = await engine.checkpoint();
                const reason = stopReason || (step === goal ? "completed" : "running");
                Object.assign(record, {toStep: step, lastLoss: result.lastLoss, reason, updatedAt: new Date().toISOString()});
                individual = await savePoint(db, individual, uncommitted, {record});
                uncommitted = undefined;
                ui("save-position").textContent = "保存済み " + step.toLocaleString("ja-JP") +
                    " 更新／上限 " + individual.conditions.limit.toLocaleString("ja-JP") + " 更新";
                if (record.reason === "running" && stopReason) {
                    record.reason = stopReason;
                    await updateSession(db, record);
                }
            }
        }, individual.conditions.data);
    } catch (error) {
        recoverUnsaved(uncommitted);
        throw error;
    } finally {
        activeEngine = undefined;
        training = false;
        stopReason = undefined;
        controls();
    }
    await refresh(id);
    announce("学習を停止しました。" + step.toLocaleString("ja-JP") + " 更新まで保存済みです。");
}

function updateSession(db, record) {
    return transact(db, ["records"], "readwrite", tx => readRequest(tx.objectStore("records").put(record)));
}

ui("create").onsubmit = event => {
    event.preventDefault();
    perform(async () => {
        const name = ui("name").value.trim();
        const profile = ui("profile").value;
        const dataset = selectedTrainingText(profile);
        const seedField = ui("model-seed");
        const modelSeed = seedField ? await chooseModelSeed(db, seedField.value) : undefined;
        let created;
        announce("個体を準備しています。");
        await withEngine(profile, ASSETS.implementation, async (engine, ready) => {
            if (modelSeed !== undefined) await engine.initialize(modelSeed);
            const checkpoint = await engine.checkpoint();
            const individual = await createIndividual(name, profile, ready, checkpoint, {kind: "seed"}, modelSeed, dataset);
            created = await savePoint(db, individual, checkpoint, {create: true});
        }, dataset);
        ui("name").value = "";
        if (seedField) seedField.value = "";
        clearTrainingText();
        stageView?.goToIndividual(created.id);
        await refresh(created.id);
        announce("個体を保存しました。");
    }, true);
};

ui("refresh").onclick = () => perform(refresh);
ui("train").onclick = () => perform(train, true);
ui("pause").onclick = () => requestStop("paused");
ui("observe").onclick = () => perform(async () => {
    const {individual, latest} = await readIndividual(db, selected);
    const checkpoint = storedCheckpoint(individual, latest);
    let observation;
    await withEngine(individual.profile, individual.conditions.engine, async engine => {
        await engine.restore(checkpoint);
        const generated = await engine.generate();
        observation = {id: crypto.randomUUID(), individualId: individual.id,
            createdAt: new Date().toISOString(), step: generated.step, text: generated.text,
            generation: {seed: 2029, characters: Array.from(generated.text).length},
        };
        await savePoint(db, individual, checkpoint, {observation});
    }, individual.conditions.data);
    stageView?.goToObservation(individual.id, observation.id);
    await refresh();
    announce("観察を保存しました。");
}, true);

function exportArchive(onlyId) {
    perform(async () => {
        const archive = await readArchive(db, onlyId);
        const file = await makeBackup(archive);
        const date = new Date().toISOString().slice(0, 10);
        prepareLink("backup-link", file, "veranda-" + (onlyId ? "individual-" : "library-") + date + ".json");
        announce("バックアップを準備しました。保存リンクを押してください。");
    });
}

ui("export-all").onclick = () => exportArchive();
ui("export-one").onclick = () => exportArchive(selected);
ui("persist").onclick = async () => {
    try {
        const granted = await navigator.storage.persist();
        announce(granted ? "ブラウザが自動整理から保存データを保護します。手動の消去に備えてバックアップも使えます。"
            : "ブラウザによる保護は有効になりませんでした。重要な記録はファイルに退避できます。");
    } catch (error) { displayError(error); }
};
ui("import").onchange = event => {
    const input = event.currentTarget;
    const file = input.files[0];
    input.value = "";
    if (!file) return;
    perform(async () => {
        if (file.size > BACKUP_LIMIT) throw new Error("ファイルが大きすぎます。個体ごとのバックアップをお試しください。");
        announce("ファイルを検証しています。");
        let raw;
        try { raw = JSON.parse(await file.text()); }
        catch { throw new Error("JSON を読み取れません。ファイルを確認してください。"); }
        if (raw?.kind === RESEARCH_JSON_KIND || raw?.kind === ANONYMOUS_FORMAT) {
            throw new Error("共有用 JSON です。復元にはバックアップのファイルを選んでください。");
        }
        if (raw?.kind === BACKUP_KIND) {
            const rows = await decodeBackup(raw);
            await mergeArchive(db, rows);
            await refresh(rows.individuals[0]?.id);
        } else {
            if (file.size > CHECKPOINT_LIMIT_BYTES) throw new Error("学習状態ファイルが大きすぎます。");
            const individual = await openLegacyCheckpoint(db, raw);
            await refresh(individual.id);
        }
        announce("ファイルを検証し、個体と記録を保存しました。");
    }, true);
};

document.addEventListener("visibilitychange", () => {
    if (document.hidden) requestStop("hidden");
});
window.addEventListener("focus", () => {
    if (stageView && !stageView.refreshOnFocus()) return;
    if (busy) refreshPending = true;
    else perform(refresh);
});
window.addEventListener("pagehide", () => {
    activeEngine?.close();
    for (const id of fileUrls.keys()) clearLink(id);
    db?.close();
});
window.addEventListener("pageshow", event => {
    if (event.persisted) location.reload();
});

(async () => {
    try {
        db = await openLibrary(DB_NAME, (message, closed) => {
            if (closed) {
                disconnected = true;
                requestStop("hidden");
                controls();
            }
            announce(message, Boolean(closed));
        });
        await refresh();
        announce(navigator.locks ? (stageView ? "" : "このブラウザの保存データを開きました。") :
            "このブラウザでは安全な同時書き込みを確認できません。閲覧とバックアップをご利用ください。");
    } catch (error) {
        displayError(error);
    }
    controls();
})();
