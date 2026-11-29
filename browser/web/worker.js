"use strict";

const MODEL_SEED = 42;
const DATA_SEED = 144;
const GENERATION_SEED = 2029;
let wasm, source, vocabulary, encoded, paragraphs, context, batchSize, target, dataRandom, implementation;
let running = false, checkpointBusy = false;

function random(state) {
    let x = state >>> 0 || 1;
    return {
        get state() { return x >>> 0; },
        next() {
            x ^= x << 13; x ^= x >>> 17; x ^= x << 5;
            return (x >>> 0) / 4294967296;
        }
    };
}

function floats(ptr, count = wasm.parameter_count()) {
    return new Float32Array(wasm.memory.buffer, ptr(), count);
}

function integers(ptr, count) {
    return new Uint32Array(wasm.memory.buffer, ptr(), count);
}

function setup(text, windowSize) {
    source = text.replace(/\r\n?/g, "\n").split("\n").filter(line => line.trim()).join("\n");
    context = windowSize;
    const lines = source.split("\n");
    const chars = Array.from(source).length;
    let seen = 0, split = 0, distance = Infinity;
    for (let i = 0; i < lines.length - 1; i++) {
        seen += Array.from(lines[i]).length + 1;
        const d = Math.abs(5 * seen - 4 * chars);
        if (d < distance) { distance = d; split = i + 1; }
    }
    const train = lines.slice(0, split).join("\n") + "\n";
    const charsInTrain = Array.from(train);
    vocabulary = [...new Set(charsInTrain)].sort((a, b) => a.codePointAt(0) - b.codePointAt(0));
    const lookup = new Map(vocabulary.map((char, i) => [char, i + 2]));
    encoded = Uint32Array.from(charsInTrain, char => lookup.get(char));
    paragraphs = [];
    for (let i = 0; i + context <= encoded.length; i++) {
        if (i === 0 || charsInTrain[i - 1] === "\n") paragraphs.push(i);
    }
    if (encoded.length <= context || !paragraphs.length || !wasm.configure(vocabulary.length + 2, context)) {
        throw new Error("学習テキストの長さまたはモデル設定を確認してください。");
    }
    wasm.initialize(MODEL_SEED);
    dataRandom = random(DATA_SEED);
}

function trainStep(trace) {
    const x = integers(wasm.input_ptr, batchSize * context);
    const y = integers(wasm.targets_ptr, batchSize * context);
    const first = paragraphs[Math.floor(dataRandom.next() * paragraphs.length)];
    x[0] = 0;
    x.set(encoded.subarray(first, first + context - 1), 1);
    y.set(encoded.subarray(first, first + context));
    for (let i = 1; i < batchSize; i++) {
        const start = Math.floor(dataRandom.next() * (encoded.length - context));
        x.set(encoded.subarray(start, start + context), i * context);
        y.set(encoded.subarray(start + 1, start + context + 1), i * context);
    }
    if (trace) {
        for (let i = 0; i < batchSize; i++) {
            const row = (wasm.step_count() * batchSize + i) * (context + 1);
            trace.set(x.subarray(i * context, (i + 1) * context), row);
            trace[row + context] = y[(i + 1) * context - 1];
        }
    }
    const loss = wasm.backward(batchSize, context);
    if (!Number.isFinite(loss) || !wasm.update()) throw new Error("学習値が有限でないため停止しました。");
    return loss;
}

function generate() {
    const rng = random(GENERATION_SEED);
    const tokens = [0];
    const start = performance.now();
    for (let i = 0; i < 56; i++) {
        const ids = tokens.slice(-context);
        integers(wasm.input_ptr, ids.length).set(ids);
        if (!wasm.forward(1, ids.length)) throw new Error("生成できませんでした。");
        const v = vocabulary.length + 2;
        const logits = floats(wasm.logits_ptr, ids.length * v).slice(-v);
        const top = Array.from(vocabulary, (_, n) => n + 2)
            .sort((a, b) => logits[b] - logits[a] || a - b).slice(0, 20);
        const weights = top.map(id => Math.exp((logits[id] - logits[top[0]]) / 0.8));
        let selected = rng.next() * weights.reduce((sum, value) => sum + value, 0);
        let index = 0;
        while (index < top.length - 1 && (selected -= weights[index]) >= 0) index++;
        tokens.push(top[index]);
    }
    return {text: tokens.slice(1).map(id => vocabulary[id - 2]).join(""), milliseconds: performance.now() - start};
}

function experiment() {
    return {implementation, source, context, batch: batchSize, limit: target, vocabulary};
}

function checkpoint() {
    const buffers = [wasm.params_ptr, wasm.first_ptr, wasm.second_ptr].map(ptr =>
        encode(new Uint8Array(wasm.memory.buffer, ptr(), wasm.parameter_count() * 4)));
    return sealCheckpoint({...experiment(), step: wasm.step_count(), batchRandom: dataRandom.state, buffers});
}

async function restore(saved) {
    const arrays = await validateCheckpoint(saved, experiment(), wasm.parameter_count());
    [wasm.params_ptr, wasm.first_ptr, wasm.second_ptr].forEach((ptr, index) => floats(ptr).set(arrays[index]));
    wasm.set_step(saved.step);
    dataRandom = random(saved.batchRandom);
}

function measures(actual, expected, atol, rtol) {
    if (actual.length !== expected.length) throw new Error("照合用の配列サイズが一致しません。");
    let maxAbs = 0, squared = 0, mismatched = 0;
    for (let i = 0; i < actual.length; i++) {
        const error = Math.abs(actual[i] - expected[i]);
        if (!Number.isFinite(error)) throw new Error("照合用の値が有限ではありません。");
        maxAbs = Math.max(maxAbs, error);
        squared += error * error;
        if (error > atol + rtol * Math.abs(expected[i])) mismatched++;
    }
    return {items: actual.length, maxAbs, rmse: Math.sqrt(squared / actual.length), atol, rtol, mismatched};
}

function compare(fixture) {
    const {vocab, context, batch, length, data, name} = fixture;
    if (!wasm.configure(vocab, context)) throw new Error("照合用のモデル設定が不正です。");
    const input = new Uint32Array(decode(data.input).buffer);
    const targets = new Uint32Array(decode(data.targets).buffer);
    floats(wasm.params_ptr).set(floatData(data.initial));
    integers(wasm.input_ptr, batch * length).set(input);
    integers(wasm.targets_ptr, batch * length).set(targets);
    if (!wasm.forward(batch, length)) throw new Error("照合用の順伝播に失敗しました。");
    const forward = measures(floats(wasm.logits_ptr, batch * length * vocab), floatData(data.logits), 3e-6, 1e-5);
    const loss = measures([wasm.backward(batch, length)], [fixture.loss], 1e-5, 0);
    const gradients = measures(floats(wasm.gradients_ptr), floatData(data.gradients), 3e-6, 1e-4);
    if (!wasm.update()) throw new Error("照合用の重み更新に失敗しました。");
    const weights = measures(floats(wasm.params_ptr), floatData(data.weights), 8e-6, 1e-5);
    const firstMoment = measures(floats(wasm.first_ptr), floatData(data.first), 2e-7, 1e-4);
    const secondMoment = measures(floats(wasm.second_ptr), floatData(data.second), 2e-9, 1e-4);
    return {name, forward, loss, gradients, weights, firstMoment, secondMoment, parameterCount: wasm.parameter_count(),
        wasmMemoryBytes: wasm.memory.buffer.byteLength};
}

function compareTrajectory(fixture, reference) {
    const batch = fixture.batch, length = fixture.length;
    if (!wasm.configure(fixture.vocab, fixture.context)) throw new Error("照合用のモデル設定が不正です。");
    floats(wasm.params_ptr).set(floatData(fixture.data.initial));
    const rows = new Uint32Array(decode(reference.batches).buffer);
    const losses = [];
    for (let s = 0; s < 50; s++) {
        const x = integers(wasm.input_ptr, batch * length);
        const y = integers(wasm.targets_ptr, batch * length);
        for (let row = 0; row < batch; row++) {
            const start = (s * batch + row) * (length + 1);
            x.set(rows.subarray(start, start + length), row * length);
            y.set(rows.subarray(start + 1, start + length + 1), row * length);
        }
        losses.push(wasm.backward(batch, length));
        if (!wasm.update()) throw new Error("照合用の50更新に失敗しました。");
    }
    return {losses: measures(losses, reference.losses, 1e-3, 0),
        weights: measures(floats(wasm.params_ptr), floatData(reference.weights), 1e-4, 0)};
}

function publish(type, extras = {}) {
    postMessage({type, step: wasm.step_count(), memory: wasm.memory.buffer.byteLength, ...extras});
}

function trainTo(limit, audit) {
    running = true;
    const start = performance.now();
    const watch = new Set(audit?.watch || []);
    const states = new Set(audit?.states || []);
    const saved = new Set(audit?.saved || []);
    const trace = audit?.trackBatches ? new Uint32Array(limit * batchSize * (context + 1)) : null;
    let computeMs = 0, firstLoss, lastLoss;

    async function tick() {
        try {
            const deadline = performance.now() + 24;
            while (running && wasm.step_count() < limit) {
                const before = performance.now();
                lastLoss = trainStep(trace);
                computeMs += performance.now() - before;
                if (firstLoss === undefined) firstLoss = lastLoss;
                const step = wasm.step_count();
                if (watch.has(step)) {
                    const snapshot = {loss: lastLoss, computeMs, wallMs: performance.now() - start,
                        weights: floats(wasm.params_ptr).slice()};
                    if (states.has(step)) {
                        snapshot.first = floats(wasm.first_ptr).slice();
                        snapshot.second = floats(wasm.second_ptr).slice();
                    }
                    if (saved.has(step)) snapshot.checkpoint = await checkpoint();
                    publish("milestone", snapshot);
                }
                if (performance.now() >= deadline || audit === undefined) break;
            }
            if (!running || wasm.step_count() >= limit) {
                // The SHA runs only after the measured training interval.
                const wallMs = performance.now() - start;
                const batchSha256 = trace ? await sha256Hex(new Uint8Array(trace.buffer)) : undefined;
                running = false;
                publish("paused", {computeMs, wallMs, firstLoss, lastLoss, batchSha256});
            } else {
                publish("progress", {loss: lastLoss});
                setTimeout(tick, 0);
            }
        } catch (error) {
            running = false;
            publish("error", {message: error.message});
        }
    }
    tick();
}

self.onmessage = async ({data}) => {
    try {
        if (data.command === "pause") { running = false; return; }
        if (running || checkpointBusy) throw new Error("学習または保存処理が完了するまでお待ちください。");
        switch (data.command) {
            case "boot":
                wasm = (await WebAssembly.instantiate(data.binary)).instance.exports;
                implementation = data.implementation;
                batchSize = data.batch ?? 8;
                target = data.target ?? 50;
                if (![2, 8].includes(batchSize) || ![50, 5000].includes(target)) {
                    throw new Error("PoC の対象外のバッチサイズまたは更新上限です。");
                }
                setup(data.source, data.context || 24);
                publish("ready", {parameters: wasm.parameter_count(), vocabulary: vocabulary.length + 2});
                break;
            case "train":
                if (!Number.isInteger(data.limit) || data.limit <= wasm.step_count() || data.limit > target) {
                    throw new Error("学習済みステップと上限を確認してください。");
                }
                trainTo(data.limit, data.audit);
                break;
            case "generate": publish("generated", generate()); break;
            case "save":
            case "restore":
                checkpointBusy = true;
                try {
                    if (data.command === "save") publish("saved", {checkpoint: await checkpoint()});
                    else { await restore(data.checkpoint); publish("restored"); }
                } finally { checkpointBusy = false; }
                break;
            case "reference-initial": {
                const values = floatData(data.params);
                if (wasm.step_count() || values.length !== wasm.parameter_count() ||
                    values.some(value => !Number.isFinite(value))) throw new Error("照合用初期重みが不正です。");
                floats(wasm.params_ptr).set(values);
                publish("reference-ready");
                break;
            }
            case "compare": {
                const sourceBefore = source, contextBefore = context;
                let results;
                try { results = data.fixtures.map(compare); }
                finally { setup(sourceBefore, contextBefore); }
                publish("comparison", {results});
                break;
            }
            case "trajectory": {
                const sourceBefore = source, contextBefore = context;
                let result;
                try { result = compareTrajectory(data.fixture, data.reference); }
                finally { setup(sourceBefore, contextBefore); }
                publish("trajectory", {result});
                break;
            }
            default: throw new Error("未対応の操作です。");
        }
    } catch (error) {
        postMessage({type: "error", message: error.message});
    }
};
