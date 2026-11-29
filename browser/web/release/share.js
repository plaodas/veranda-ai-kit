"use strict";

const RESEARCH_JSON_KIND = "veranda-research-record";

function publicConditions(c, provenance) {
    const selected = {
        model: c.model, parameters: c.parameters, context: c.context, batch: c.batch, limit: c.limit,
        engine: c.engine, build: c.build, browser: c.browser,
        seeds: {model: c.seeds.model, batch: c.seeds.batch, generation: c.seeds.generation},
        generation: c.engine === ASSETS.implementation ? GENERATION_SETTINGS : {seed: c.seeds.generation},
        source: {sha256: c.textSha256, trainingBoundary: c.splitCodePoints, vocabularySize: c.vocabulary.length,
            normalization: usesLocalText(c.data) ? c.data.normalization : "nonempty-lines"},
    };
    if (usesLocalText(c.data)) Object.assign(selected.source, {inputSha256: c.data.rawSha256,
        inputBasis: c.data.basis, encoding: c.data.encoding});
    if (provenance) Object.assign(selected.source, {origin: c.data.origin || "", rights: c.data.license || "",
        filename: c.data.sourceName || ""});
    return selected;
}

async function buildResearchJSON(db, id, fields) {
    const {individual, latest, observations, records} = await readIndividual(db, id);
    const ordered = observations.toSorted((a, b) => a.createdAt.localeCompare(b.createdAt));
    const points = new Map(ordered.map((observation, index) => [observation.id, "観察 " + (index + 1)]));
    const report = {kind: RESEARCH_JSON_KIND, version: 1, formatBuild: ASSETS.build};
    if (fields.has("conditions")) report.conditions = publicConditions(individual.conditions, fields.has("provenance"));
    if (fields.has("identity")) report.individual = {name: individual.name, id: individual.id, generationId: individual.generationId,
        parent: individual.parent ? {individualId: individual.parent.individualId,
            observationId: individual.parent.observationId, checkpointSha256: individual.parent.integrity} : null};
    if (fields.has("training")) report.training = {savedStep: individual.latestStep, checkpointSha256: latest?.checkpoint?.integrity,
        sessions: records.filter(item => item.kind === "session").map(item =>
            ({fromStep: item.fromStep, toStep: item.toStep, stop: item.reason, lastTrainingLoss: item.lastLoss}))};
    if (fields.has("observations")) report.observations = ordered.map(item =>
        ({point: points.get(item.id), step: item.step, characters: item.generation.characters,
            generation: {seed: item.generation.seed}, text: item.text}));
    if (fields.has("notes")) report.notes = records.filter(row => row.kind === "journal" || row.kind === "bookmark")
        .map(row => ({kind: row.kind, point: points.get(row.observationId), text: row.text,
            ...(row.kind === "bookmark" ? {excerpt: row.excerpt, start: row.start, end: row.end} : {})}));
    if (fields.has("selection")) {
        const reviewed = await transact(db, ["records"], "readonly", tx => readRequest(tx.objectStore("records").getAll()));
        report.selection = reviewed.filter(row => row.kind === "selection" && row.revealedAt).flatMap(row => {
            const index = row.order.findIndex(candidate => candidate.individualId === id);
            if (index < 0) return [];
            return [{point: points.get(row.order[index].observationId), presentedAs: candidateLabel(index),
                decision: row.decision, method: row.method, note: row.note, details: row.details}];
        });
    }
    return report;
}

function resetResearchPreview() {
    clearLink("research-download");
    ui("research-preview").textContent = "";
    ui("research-preview").hidden = true;
    ui("research-preview-label").hidden = true;
}

function renderResearchShare(individual) {
    resetResearchPreview();
    ui("research-form").reset();
    ui("research-provenance").disabled = false;
    ui("research-name").textContent = individual.name || "個体 " + individual.id.slice(0, 6);
    ui("research-form").onchange = () => {
        resetResearchPreview();
        ui("research-provenance").disabled = !ui("research-conditions").checked;
        if (ui("research-provenance").disabled) ui("research-provenance").checked = false;
    };
    ui("research-form").onsubmit = event => {
        event.preventDefault();
        const fields = new Set(new FormData(event.currentTarget).getAll("fields"));
        resetResearchPreview();
        perform(async () => {
            if (!fields.size) throw new Error("書き出す項目を少なくとも一つ選んでください。");
            const report = await buildResearchJSON(db, individual.id, fields);
            const content = JSON.stringify(report, null, 2) + "\n";
            if (location.hash !== "#share/" + individual.id) return;
            ui("research-preview").textContent = content;
            ui("research-preview").hidden = false;
            ui("research-preview-label").hidden = false;
            prepareLink("research-download", new Blob([content], {type: "application/json"}), "veranda-research-record.json");
        });
    };
}
