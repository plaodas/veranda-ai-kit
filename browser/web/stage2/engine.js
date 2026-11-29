"use strict";

function openEngine(profile, implementation = ASSETS.implementation, dataset) {
    const config = ASSETS.profiles[profile];
    if (!config || implementation !== ASSETS.implementation) {
        throw new Error("この学習エンジン版の保存点は続けられません。記録の閲覧と書き出しはできます。");
    }
    const url = URL.createObjectURL(new Blob([ASSETS.worker], {type: "text/javascript"}));
    let worker;
    try { worker = new Worker(url); }
    catch (error) { URL.revokeObjectURL(url); throw error; }
    let pending, failed, closed = false;
    function reject(error) {
        failed = error;
        pending?.reject(error);
        pending = undefined;
    }
    worker.addEventListener("message", ({data}) => {
        URL.revokeObjectURL(url);
        if (!pending) return;
        if (data.type === "progress") {
            pending.progress?.(data);
        } else if (data.type === "error" || data.type !== pending.expected) {
            reject(new Error(data.message || "学習処理の応答を確認できませんでした。"));
        } else {
            const {resolve} = pending;
            pending = undefined;
            resolve(data);
        }
    });
    // Empty error messages are common on Worker crashes. Always settle the active operation.
    const workerFailed = () => reject(new Error("学習処理が停止しました。最後に保存した地点から再開できます。"));
    worker.addEventListener("error", workerFailed);
    worker.addEventListener("messageerror", workerFailed);

    function send(command, expected, args = {}, transfer = [], progress) {
        if (closed || failed || pending) return Promise.reject(failed || new Error("学習処理を開始できません。"));
        return new Promise((resolve, rejectRequest) => {
            pending = {expected, resolve, reject: rejectRequest, progress};
            try { worker.postMessage({command, ...args}, transfer); }
            catch (error) { reject(error); }
        });
    }

    const binary = Uint8Array.from(atob(ASSETS.wasm), char => char.charCodeAt(0)).buffer;
    const {context, batch, target} = config;
    const source = usesLocalText(dataset) ? normalizeTrainingText(dataset.rawText) : config.source;
    return {
        ready: send("boot", "ready", {binary, source, context, batch, target, implementation}, [binary]),
        pause() {
            if (pending?.expected === "paused" && !closed) worker.postMessage({command: "pause"});
        },
        train(limit, progress) { return send("train", "paused", {limit}, [], progress); },
        initialize(seed) { return send("initialize-model", "initialized", {seed}); },
        async checkpoint() { return (await send("save", "saved")).checkpoint; },
        restore(checkpoint) { return send("restore", "restored", {checkpoint}); },
        generate() { return send("generate", "generated"); },
        close() {
            if (closed) return;
            closed = true;
            reject(new Error("学習処理を終了しました。"));
            worker.terminate();
            URL.revokeObjectURL(url);
        },
    };
}

async function withEngine(profile, implementation, operation, dataset) {
    const engine = openEngine(profile, implementation, dataset);
    try {
        const ready = await engine.ready;
        return await operation(engine, ready);
    } finally {
        engine.close();
    }
}

function splitBoundary(source) {
    const lines = source.split("\n");
    const chars = Array.from(source).length;
    let seen = 0, distance = Infinity, boundary = 0;
    for (const line of lines.slice(0, -1)) {
        seen += Array.from(line).length + 1;
        const next = Math.abs(5 * seen - 4 * chars);
        if (next < distance) { distance = next; boundary = seen; }
    }
    return boundary;
}

async function createIndividual(name, profile, ready, checkpoint, provenance, modelSeed = 42, dataset) {
    return {
        id: crypto.randomUUID(), generationId: crypto.randomUUID(), name, profile, parent: null,
        createdAt: new Date().toISOString(), latestStep: null, revision: 0,
        conditions: {
            engine: checkpoint.implementation, model: "Seed-S", parameters: ready.parameters,
            context: checkpoint.context, batch: checkpoint.batch, limit: checkpoint.limit,
            textSha256: await sha256Hex(new TextEncoder().encode(checkpoint.source)),
            splitCodePoints: splitBoundary(checkpoint.source), vocabulary: checkpoint.vocabulary,
            seeds: {model: modelSeed, batch: 144, generation: 2029, presentation: null},
            data: dataset ?? ASSETS.profiles[profile].data,
            arrays: {type: "float32", byteOrder: "little-endian", order: ["weights", "adamFirst", "adamSecond"]},
            build: ASSETS.build, browser: navigator.userAgent,
        },
        provenance,
    };
}
