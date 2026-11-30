"use strict";

globalThis.verandaView = (() => {
    const pageNames = {home: "ベランダ", new: "新しい個体を播種", run: "個体", marks: "観察のしおり",
        guide: "栽培指南書", growing: "人工知能を育てるということ",
        backup: "保存とバックアップ", share: "研究記録を書き出す"};
    const number = value => value.toLocaleString("ja-JP");
    const dateLabel = value => new Date(value).toLocaleString("ja-JP", {dateStyle: "medium", timeStyle: "short"});
    const nameOf = individual => individual.name || "個体 " + individual.id.slice(0, 6);
    const runPath = (id, obs) => "#run/" + id + (obs ? "/" + obs : "");
    const newest = items => items.toSorted((a, b) => b.createdAt.localeCompare(a.createdAt) || a.id.localeCompare(b.id));
    const drafts = new Map();
    let lastRoute, lastRenderedRun, writable = false, updateMarkControls = () => {};
    const firstStepsPreference = "veranda-first-steps-hidden";
    let firstStepsHidden = false;
    try { firstStepsHidden = localStorage.getItem(firstStepsPreference) === "1"; }
    catch { /* Keep the default when the browser blocks preference storage. */ }
    const comparison = ASSETS.comparison ? createComparisonView({
        node, link, nameOf, runPath, newest, number, dateLabel, scientificConditions,
    }) : undefined;
    if (comparison) Object.assign(pageNames, {compare: "比較・選抜", review: "匿名で比較・選抜", breed: "親の観察から育種"});
    const potManagement = ASSETS.potManagement ? createPotManagement({node, link, nameOf, runPath, number}) : undefined;

    function node(tag, className, text) {
        const element = document.createElement(tag);
        if (className) element.className = className;
        if (text !== undefined) element.textContent = text;
        return element;
    }

    function link(text, href, className) {
        const anchor = node("a", className, text);
        anchor.href = href;
        return anchor;
    }

    function route() {
        const [page, id, obs, extra, trailing] = location.hash.slice(1).split("/");
        if (!page) return {page: "home"};
        if (!Object.hasOwn(pageNames, page) || trailing || [id, obs, extra].some(key => key && !identifier(key)) ||
            (["run", "review", "breed", "share"].includes(page) && !id) || (page === "breed" && !obs) ||
            (id && !["run", "marks", "review", "breed", "share"].includes(page)) || (obs && !["run", "breed"].includes(page)) ||
            (extra && page !== "breed")) return {page: "missing"};
        return {page, id, obs, extra};
    }

    function go(path) {
        if (location.hash !== path) history.pushState(null, "", path);
    }

    function plant(individual) {
        const step = individual?.latestStep ?? 0;
        const stage = !step ? 0 : step === individual.conditions.limit ? 2 : 1;
        const pot = node("span", "plant stage-" + stage);
        pot.setAttribute("aria-hidden", "true");
        pot.append(node("i", "stem"));
        return pot;
    }

    function stageLabel(individual) {
        if (!individual.latestStep) return "学習前";
        return individual.latestStep >= individual.conditions.limit ? "目標の更新数に到達" : "休止中";
    }

    function paintHome(individuals, shelf) {
        const hasIndividuals = individuals.length > 0;
        potManagement?.showArchived(individuals);
        if (potManagement) individuals = individuals.filter(individual => !individual.archived);
        const byId = new Map(individuals.map(individual => [individual.id, individual]));
        const latestByIndividual = new Map();
        const observations = newest(shelf.observations);
        for (const obs of observations) {
            if (!latestByIndividual.has(obs.individualId)) latestByIndividual.set(obs.individualId, obs);
        }
        const empty = node("div", "empty-shelf");
        empty.append(plant(), node("p", "", potManagement ? "棚に並んでいる個体はありません。" : "まだ個体はありません。"));
        const pots = individuals.map(individual => {
            const pot = link("", runPath(individual.id), "pot");
            const latest = latestByIndividual.get(individual.id);
            pot.append(plant(individual), node("h3", "", nameOf(individual)), node("p", "muted",
                stageLabel(individual) + " · " + number(individual.latestStep) + " 更新"));
            if (latest) pot.append(node("small", "", "観察 " + dateLabel(latest.createdAt)));
            return pot;
        });
        ui("individuals").replaceChildren(...(pots.length ? pots : [empty]));
        ui("plant-caption").hidden = !pots.length;
        ui("new-link").textContent = hasIndividuals ? "新しい個体を播種" : "種をまく";
        const latest = observations.find(obs => byId.has(obs.individualId));
        ui("glimpse").hidden = !latest;
        if (latest) {
            const individual = byId.get(latest.individualId);
            ui("glimpse-text").textContent = latest.text;
            ui("glimpse-link").href = runPath(individual.id, latest.id);
            ui("glimpse-link").textContent = nameOf(individual) + "の観察を開く";
        }
        const marks = newest(shelf.marks).filter(mark => byId.has(mark.individualId));
        ui("recent-marks").replaceChildren(...(marks.length ? marks.slice(0, 3).map(mark => {
            const row = node("p");
            row.append(link(mark.excerpt, "#marks/" + mark.id), node("small", "", nameOf(byId.get(mark.individualId))));
            return row;
        }) : [node("p", "muted", "気になった一節を、観察からここに残せます。")]));
        ui("all-marks").hidden = !marks.length;
    }

    function paintObservation(individual, observations, obs, requestedObs) {
        const panel = ui("observations");
        panel.replaceChildren();
        updateMarkControls = () => {};
        if (!obs) {
            panel.append(node("p", "muted", "まだ観察はありません。"));
            return;
        }
        if (requestedObs && requestedObs !== obs.id) panel.append(node("p", "muted", "指定された観察は見つかりませんでした。"));
        const pickerLabel = node("label", "", "観察点");
        pickerLabel.htmlFor = "observation-point";
        const picker = node("select");
        picker.id = "observation-point";
        const sameStep = new Map();
        for (const point of observations) sameStep.set(point.step, (sameStep.get(point.step) || 0) + 1);
        const position = new Map(sameStep);
        for (const point of observations) {
            const ordinal = position.get(point.step);
            position.set(point.step, ordinal - 1);
            const suffix = sameStep.get(point.step) > 1 ? "（" + ordinal + "件目）" : "";
            const option = node("option", "", number(point.step) + " 更新" + suffix + " · " + dateLabel(point.createdAt));
            option.value = point.id;
            picker.append(option);
        }
        picker.value = obs.id;
        picker.onchange = () => { location.hash = runPath(individual.id, picker.value); };
        const fieldLabel = node("label", "sr-only", "生成された文章");
        fieldLabel.htmlFor = "observation-text";
        const field = node("textarea", "excerpt");
        field.id = "observation-text";
        field.rows = 4;
        field.readOnly = true;
        field.value = obs.text;
        field.setAttribute("aria-describedby", "selection-hint");
        const hint = node("p", "muted caption", "気になる文字を選んで、しおりを挟めます。");
        hint.id = "selection-hint";
        const save = node("button", "bookmark-button");
        save.type = "button";
        save.id = "save-mark";
        save.append(node("span", "mark-icon"), document.createTextNode("しおりを挟む"));
        save.firstChild.setAttribute("aria-hidden", "true");
        const details = node("details", "disclosure");
        const rangeFields = node("div", "range-fields");
        const length = Array.from(obs.text).length;
        const first = node("input"), last = node("input");
        for (const [index, input, label] of [["first", first, "最初の文字"], ["last", last, "最後の文字"]]) {
            input.id = "range-" + index;
            input.type = "number";
            input.min = "1";
            input.max = String(length);
            input.inputMode = "numeric";
            const wrapper = node("label", "", label);
            wrapper.append(input);
            rangeFields.append(wrapper);
        }
        details.append(node("summary", "", "文字番号で範囲を選ぶ"),
            node("p", "muted caption", "先頭を1として、最初と最後の文字番号（1〜" + length + "）を指定します。"), rangeFields);
        const preview = node("p", "range-preview", "");
        preview.id = "range-preview";
        preview.setAttribute("aria-live", "polite");
        preview.hidden = true;
        let selectedRange;
        function setRange(value) {
            selectedRange = value;
            preview.hidden = !value;
            preview.textContent = value?.excerpt ?? "";
            updateMarkControls();
        }
        updateMarkControls = () => { save.disabled = !writable || !selectedRange; };
        const capture = () => {
            const value = rangeFromField(obs.text, field.value, field.selectionStart, field.selectionEnd);
            if (value || document.activeElement === field) setRange(value);
        };
        for (const event of ["select", "keyup", "pointerup", "selectionchange"]) field.addEventListener(event, capture);
        document.onselectionchange = () => { if (document.activeElement === field) capture(); };
        for (const input of [first, last]) input.oninput = () => setRange(first.value && last.value ?
            rangeOf(obs.text, Number(first.value) - 1, Number(last.value)) : undefined);
        save.onclick = () => {
            const picked = selectedRange;
            if (!picked) return;
            perform(async () => {
                const mark = await saveObservationRecord(db, individual.id, obs.id, {kind: "bookmark", text: "", ...picked});
                setRange();
                const shelved = link("しおりを開く", "#marks/" + mark.id);
                ui("saved-mark").replaceChildren(shelved);
                announce("観察のしおりに保存しました。");
                shelved.focus();
            }, true);
        };
        const actions = node("div", "actions");
        const saved = node("span");
        saved.id = "saved-mark";
        actions.append(save, saved);
        panel.append(pickerLabel, picker, fieldLabel, field, hint, details, preview, actions);
        if (comparison && individual.conditions.engine === ASSETS.implementation) {
            panel.append(comparison.parentLink(individual, obs));
        }
        updateMarkControls();
    }

    function paintJournal(individual, obs, records) {
        const panel = ui("journal");
        panel.replaceChildren();
        if (obs) {
            const form = node("form", "form-stack");
            const label = node("label", "", number(obs.step) + " 更新の観察について");
            label.htmlFor = "journal-note";
            const entry = node("textarea");
            entry.id = "journal-note";
            entry.rows = 3;
            entry.maxLength = 10000;
            entry.required = true;
            entry.value = drafts.get(obs.id) || "";
            entry.oninput = () => drafts.set(obs.id, entry.value);
            const save = node("button", "", "日誌に保存");
            save.type = "submit";
            save.id = "save-journal";
            save.dataset.write = "";
            const action = node("div");
            action.append(save);
            form.append(label, entry, action);
            form.onsubmit = event => {
                event.preventDefault();
                const text = entry.value.trim();
                perform(async () => {
                    await saveObservationRecord(db, individual.id, obs.id, {kind: "journal", text});
                    drafts.delete(obs.id);
                    await refresh();
                    announce("栽培日誌に保存しました。");
                    ui("journal-note")?.focus({preventScroll: true});
                }, true);
            };
            panel.append(form);
        } else {
            panel.append(node("p", "muted", "文章を生成すると、観察について日誌を残せます。"));
        }
        for (const row of newest(records.filter(record => record.kind === "journal"))) {
            const entry = node("article", "journal-entry");
            const point = current.observations.find(item => item.id === row.observationId);
            if (point) entry.append(link(number(point.step) + " 更新の観察", runPath(individual.id, point.id)));
            entry.append(node("small", "", dateLabel(row.createdAt)), node("p", "", row.text));
            panel.append(entry);
        }
    }

    function scientificConditions(conditions) {
        const rows = Object.entries({
            "モデル": conditions.model, "パラメータ数": number(conditions.parameters), "文脈長": conditions.context,
            "バッチサイズ": conditions.batch, "更新上限": number(conditions.limit),
            "学習テキストの出典": conditions.data.origin || "—", "利用条件": conditions.data.license || "—",
            ...(usesLocalText(conditions.data) ? {
                "取り込んだファイル": conditions.data.sourceName || "—",
                "文字コード・前処理": conditions.data.encoding + " / " + conditions.data.normalization,
                "保存した入力の SHA-256": conditions.data.rawSha256,
            } : {}),
            "テキスト SHA-256": conditions.textSha256, "学習用分割位置（文字）": conditions.splitCodePoints,
            "語彙（予約文字を除く）": conditions.vocabulary.join(" "), "乱数シード": JSON.stringify(conditions.seeds),
            "エンジンの識別子": conditions.engine, "作成時のアプリ": conditions.build,
            "作成時のブラウザ": conditions.browser, "配列の仕様": JSON.stringify(conditions.arrays),
        });
        const list = node("dl", "conditions");
        for (const [label, value] of rows) list.append(node("dt", "", label), node("dd", "", value ?? "—"));
        return list;
    }

    async function paintLineage(individual, individuals) {
        const label = ui("individual-lineage");
        label.replaceChildren();
        label.hidden = true;
        const parentRef = individual.parent;
        if (!parentRef) return;
        const byId = new Map(individuals.map(item => [item.id, item]));
        const parent = byId.get(parentRef.individualId);
        const observation = await transact(db, ["observations"], "readonly", tx =>
            readRequest(tx.objectStore("observations").get(parentRef.observationId)));
        const seen = new Set();
        let ancestor = individual;
        while (ancestor && !seen.has(ancestor.id)) {
            seen.add(ancestor.id);
            if (!ancestor.parent) break;
            ancestor = byId.get(ancestor.parent.individualId);
        }
        const generation = ancestor && !ancestor.parent ? "第" + number(seen.size) + "世代" : "世代未確認";
        label.append(generation + " · 親 ");
        if (parent && observation?.individualId === parent.id) {
            label.append(link(nameOf(parent), runPath(parent.id, observation.id)),
                " · " + number(observation.step) + "更新時点の状態を継承");
        } else {
            label.append(parent ? nameOf(parent) : "個体を確認できません", " · 観察時点未確認");
        }
        label.hidden = false;
    }

    function paintRun(individual, observations, records, target) {
        const ordered = newest(observations);
        const obs = ordered.find(point => point.id === target.obs) || ordered[0];
        const focused = document.activeElement?.id;
        document.onselectionchange = null;
        ui("individual-heading").textContent = nameOf(individual);
        ui("individual-plant").replaceChildren(plant(individual));
        ui("individual-state").textContent = (potManagement && individual.archived ? "片付け済み · " : "") + stageLabel(individual);
        ui("save-position").textContent = "保存済み " + number(individual.latestStep) + " 更新／上限 " +
            number(individual.conditions.limit) + " 更新";
        ui("growth").max = individual.conditions.limit;
        ui("growth").value = individual.latestStep;
        ui("train").textContent = individual.latestStep ? "栽培を再開" : "栽培を始める";
        const incompatible = individual.conditions.engine !== ASSETS.implementation ||
            !Object.hasOwn(ASSETS.profiles, individual.profile);
        if (incompatible) ui("training-progress").textContent = "このエンジン版の記録を閲覧できます。再開には対応版が必要です。";

        if (focused !== "rename-name" || lastRenderedRun !== individual.id) ui("rename-name").value = individual.name;
        if (lastRenderedRun !== individual.id) ui("rename-details").open = false;
        lastRenderedRun = individual.id;

        const provenance = ui("provenance");
        provenance.replaceChildren(node("p", "muted", "作成 " + dateLabel(individual.createdAt)));
        if (individual.parent) {
            provenance.append(link("親個体の観察を開く", runPath(individual.parent.individualId, individual.parent.observationId)));
            if (comparison && individual.parent.reviewId) {
                provenance.append(node("br"), link("親を選んだ記録", "#review/" + individual.parent.reviewId));
            }
        } else {
            provenance.append(node("p", "", individual.provenance.kind === "poc-checkpoint" ?
                "試験用の保存状態から復元" : "記録された乱数シードで初期化"));
        }
        const details = ui("conditions");
        details.replaceChildren(scientificConditions(individual.conditions));
        ui("open-research").href = "#share/" + individual.id;
        const sessions = records.filter(record => record.kind === "session").toSorted((a, b) => a.toStep - b.toStep);
        if (sessions.length) {
            const list = node("ul", "loss-list");
            for (const run of sessions) {
                const reason = {running: "記録時は実行中", paused: "一時停止", completed: "指定した更新数に到達", hidden: "画面が非表示"}[run.reason];
                list.append(node("li", "", number(run.fromStep) + " → " + number(run.toStep) +
                    " 更新 · 訓練 Loss " + run.lastLoss.toFixed(4) + " · " + reason));
            }
            details.append(node("h3", "", "学習セッション"), list);
        }
        paintObservation(individual, ordered, obs, target.obs);
        paintJournal(individual, obs, records);
        potManagement?.renderIndividual(individual);
        if (focused === "observation-point") ui("observation-point")?.focus({preventScroll: true});
    }

    function paintMarks(individuals, shelf, id) {
        const view = ui("mark-list");
        view.replaceChildren();
        ui("marks-back").href = id ? "#marks" : "#home";
        ui("marks-back").textContent = id ? "← すべてのしおり" : "← ベランダ";
        const observations = new Map(shelf.observations.map(obs => [obs.id, obs]));
        const people = new Map(individuals.map(individual => [individual.id, individual]));
        const marks = newest(shelf.marks).filter(mark => !id || mark.id === id);
        if (!marks.length) {
            const empty = node("div", "sheet");
            empty.append(node("p", "", id ? "このしおりは見つかりませんでした。" : "しおりはまだありません。個体の観察から一節を選べます。"),
                link("ベランダを開く", "#home"));
            view.append(empty);
        }
        for (const mark of marks) {
            const individual = people.get(mark.individualId);
            const obs = observations.get(mark.observationId);
            if (!individual || !obs) continue;
            const article = node("article", "mark-card", "");
            article.append(node("small", "", nameOf(individual) + " · " + number(obs.step) + " 更新 · " + dateLabel(mark.createdAt)),
                node("blockquote", "", mark.excerpt));
            const details = node("details", "disclosure");
            details.open = Boolean(id);
            const text = node("p", "passage");
            const chars = Array.from(obs.text);
            text.append(chars.slice(0, mark.start).join(""), node("mark", "", chars.slice(mark.start, mark.end).join("")),
                chars.slice(mark.end).join(""));
            details.append(node("summary", "", "生成全文と実験条件"), text, scientificConditions(individual.conditions));
            article.append(details, link("元の観察を開く", runPath(individual.id, obs.id)));
            view.append(article);
        }
    }

    async function render(individuals) {
        const target = route();
        const missingIndividual = ["run", "share"].includes(target.page) && current?.individual.id !== target.id;
        const actual = missingIndividual ? "missing" : target.page;
        const panel = actual === "run" ? ui("details") : ui(actual);
        if (actual !== "run") document.onselectionchange = null;
        if (actual === "home") paintHome(individuals, await readShelf(db));
        if (actual === "marks") paintMarks(individuals, await readShelf(db), target.id);
        if (actual === "run") {
            paintRun(current.individual, current.observations, current.records, target);
            await paintLineage(current.individual, individuals);
        } else {
            ui("individual-lineage").replaceChildren();
            ui("individual-lineage").hidden = true;
        }
        if (actual === "share") {
            ui("research-back").href = runPath(target.id);
            renderResearchShare(current.individual);
        } else resetResearchPreview();
        if (actual === "guide" && !ui("notebook-download").hasAttribute("href")) {
            prepareLink("notebook-download", new Blob([ASSETS.notebook], {type: "text/markdown;charset=utf-8"}),
                "veranda-research-notebook.md");
        }
        if (comparison) await comparison.render(target, individuals);
        if (actual === "missing") {
            const heading = node("h1", "", "場所が見つかりません");
            heading.tabIndex = -1;
            panel.replaceChildren(heading, link("ベランダへ戻る", "#home"));
        }
        if (actual === "backup") ui("export-one").textContent = current ?
            nameOf(current.individual) + "のファイルを準備" : "個体のファイルを準備";
        for (const element of document.querySelectorAll("[data-view], #missing")) element.hidden = element !== panel;
        for (const anchor of document.querySelectorAll("[data-nav]")) {
            const section = {run: "home", new: "home", review: "compare", breed: "compare", growing: "guide"}[actual] || actual;
            if (anchor.dataset.nav === section) {
                anchor.setAttribute("aria-current", "page");
            } else anchor.removeAttribute("aria-current");
        }
        document.title = (pageNames[actual] || "ベランダ") + " · Veranda AI Kit";
        const routeKey = [actual, target.id, target.obs, target.extra].join("/");
        if (lastRoute !== routeKey && lastRoute !== undefined) {
            const heading = actual === "run" && target.obs ? ui("observation-heading") : panel.querySelector("h1");
            heading.focus({preventScroll: true});
            if (actual === "run" && target.obs) heading.scrollIntoView({block: "nearest"});
            else window.scrollTo(0, 0);
        }
        lastRoute = routeKey;
    }

    function displayFirstSteps() {
        for (const hint of document.querySelectorAll("[data-first-step]")) {
            hint.hidden = firstStepsHidden || !hint.textContent;
        }
        for (const toggle of document.querySelectorAll("[data-first-steps-toggle]")) {
            toggle.textContent = firstStepsHidden ? "補助説明を表示" : "補助説明を隠す";
            toggle.setAttribute("aria-expanded", String(!firstStepsHidden));
        }
    }

    function updateFirstSteps() {
        const individual = current?.individual;
        const compatible = individual?.conditions.engine === ASSETS.implementation &&
            Object.hasOwn(ASSETS.profiles, individual.profile);
        const step = individual?.latestStep;
        const observed = current?.observations.some(point => point.step === step);
        let cultivation = "", observation = "";
        if (compatible) {
            if (training) cultivation = "途中で止めたいときは「一時停止」を押せます。";
            else if (step === 0) cultivation = "「栽培を始める」を押すと、選んだ文章で学習します。初めは10更新で試せます。";
            else if (step < individual.conditions.limit) cultivation = "もう少し育てたいときは、保存したところから栽培を再開できます。";
            if (observed) observation = step === 0 ? "いまの文章は学習前のものです。学習後にも生成すると、読み比べられます。" :
                "気づいたことは日誌に残せます。一節だけ残したいときは、観察のしおりを使えます。";
            else observation = step === 0 ? "「文章を生成」で、学習前にどんな文をつくるか観察できます。" :
                "「文章を生成」で、いまの学習状態でつくった文を読めます。生成した文はここに残ります。";
        }
        ui("cultivation-hint").textContent = cultivation;
        ui("observation-hint").textContent = observation;
        displayFirstSteps();
    }

    for (const toggle of document.querySelectorAll("[data-first-steps-toggle]")) {
        toggle.onclick = () => {
            firstStepsHidden = !firstStepsHidden;
            try { localStorage.setItem(firstStepsPreference, firstStepsHidden ? "1" : "0"); }
            catch { /* The control still works while this page stays open. */ }
            displayFirstSteps();
        };
    }

    function controls(canWrite) {
        writable = canWrite;
        for (const button of document.querySelectorAll("[data-write]")) button.disabled = !writable;
        ui("pause").hidden = !training;
        ui("train").hidden = training;
        if (training) ui("individual-state").textContent = "栽培中";
        updateFirstSteps();
        updateMarkControls();
        potManagement?.controls(writable);
    }

    window.addEventListener("hashchange", () => {
        if (busy) {
            refreshPending = true;
            if (training && (route().page !== "run" || route().id !== selected)) requestStop("paused");
            return;
        }
        perform(refresh);
    });

    document.querySelector(".skip-link").onclick = event => {
        event.preventDefault();
        document.querySelector("main > :is([data-view], #missing):not([hidden]) h1")?.focus();
    };
    document.getElementById("rename").onsubmit = event => {
        event.preventDefault();
        const name = ui("rename-name").value.trim();
        perform(async () => {
            await renameIndividual(db, selected, name);
            ui("rename-details").open = false;
            await refresh();
            announce("個体の名前を保存しました。");
            ui("individual-heading").focus({preventScroll: true});
        }, true);
    };

    return {
        individualId: id => ["run", "share"].includes(route().page) ? route().id : id,
        render, controls, progress: step => { ui("growth").value = step; },
        goToIndividual: id => go(runPath(id)),
        goToObservation: (id, obs) => go(runPath(id, obs)),
        refreshOnFocus: () => route().page === "home",
    };
})();
