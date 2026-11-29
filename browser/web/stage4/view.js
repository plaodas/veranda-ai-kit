"use strict";

function createComparisonView({node, link, nameOf, runPath, newest, number, dateLabel, scientificConditions}) {
    let namedEntries, namedResults, namedFocus;

    const childPath = (individual, observation, review) => "#breed/" + individual.id + "/" + observation.id +
        (review ? "/" + review : "");

    function empty(text) {
        return node("p", "sheet", text);
    }

    function conditionRows(items) {
        const extractors = {
            "エンジンとモデル構造": item => [item.individual.conditions.engine, item.individual.conditions.model,
                item.individual.conditions.parameters, item.individual.conditions.vocabulary],
            "学習テキストと分割": item => [item.individual.conditions.textSha256, item.individual.conditions.splitCodePoints],
            "学習の設定": item => [item.individual.conditions.context, item.individual.conditions.batch,
                item.individual.conditions.limit, item.individual.conditions.seeds.model, item.individual.conditions.seeds.batch],
            "観察の更新数": item => item.observation.step,
            "生成条件": item => [item.individual.conditions.engine, item.observation.generation],
        };
        return Object.entries(extractors).filter(([, get]) => {
            const first = canonicalJSON(get(items[0]));
            return items.some(item => canonicalJSON(get(item)) !== first);
        }).map(([label]) => label);
    }

    function paintNamed() {
        const items = namedResults;
        if (!items?.length) return;
        const board = node("section", "comparison-results");
        const heading = node("h2", "", "名前付きの比較");
        heading.tabIndex = -1;
        const differences = conditionRows(items);
        board.append(heading, node("p", "muted", differences.length
            ? "異なる条件 · " + differences.join("、")
            : "記録されているモデル・学習・生成の設定と、観察の更新数は一致しています。"));
        const cards = node("div", "comparison-cards");
        for (const {individual, observation} of items) {
            const card = node("article", "sheet reading");
            card.append(node("h3", "", nameOf(individual)),
                node("small", "", number(observation.step) + " 更新 · " + dateLabel(observation.createdAt)),
                node("p", "passage", observation.text));
            const details = node("details", "disclosure");
            details.append(node("summary", "", "学習・生成の条件"), scientificConditions(individual.conditions),
                node("p", "muted", "観察の生成シード " + observation.generation.seed +
                    " · " + observation.generation.characters + " 文字"));
            const actions = node("div", "actions");
            actions.append(link("元の観察", runPath(individual.id, observation.id)));
            if (individual.conditions.engine === ASSETS.implementation) {
                actions.append(link("この観察を親にする", childPath(individual, observation)));
            }
            card.append(details, actions);
            cards.append(card);
        }
        board.append(cards);
        const result = ui("comparison-result");
        result.replaceChildren(board);
        if (namedFocus) {
            namedFocus = false;
            heading.focus();
        }
    }

    async function renderCompare(individuals) {
        const target = ui("comparison-content");
        if (namedEntries?.some(entry => !individuals.some(individual => individual.id === entry.individualId))) {
            namedEntries = namedResults = undefined;
        }
        const [{observations}, reviews] = await Promise.all([readShelf(db), listReviews(db)]);
        const byRun = new Map();
        for (const obs of newest(observations)) {
            if (!byRun.has(obs.individualId)) byRun.set(obs.individualId, []);
            byRun.get(obs.individualId).push(obs);
        }
        target.replaceChildren();
        if (byRun.size < 2) {
            target.append(empty("個体を2体以上選べるよう、それぞれの観察を保存してください。"),
                link("ベランダを開く", "#home", "back"));
        } else {
            const form = node("form", "sheet form-stack");
            const choices = node("div", "comparison-choices");
            form.id = "comparison-form";
            form.append(node("h2", "", "比べたい観察を選ぶ"),
                node("p", "muted", "異なる個体を2〜6体選び、それぞれの観察点を選びます。"));
            for (const individual of individuals) {
                const points = byRun.get(individual.id);
                if (!points?.length) continue;
                const choice = node("div", "comparison-choice");
                const label = node("label", "check-label");
                const checkbox = node("input");
                checkbox.type = "checkbox";
                checkbox.name = "candidate";
                checkbox.value = individual.id;
                const previous = namedEntries?.find(item => item.individualId === individual.id);
                checkbox.checked = Boolean(previous);
                label.append(checkbox, document.createTextNode(nameOf(individual)));
                const picker = node("select");
                picker.name = "point-" + individual.id;
                picker.setAttribute("aria-label", nameOf(individual) + "の観察点");
                for (const [index, point] of points.entries()) {
                    const option = node("option", "", number(point.step) + " 更新 · 観察 " + (points.length - index) +
                        " · " + dateLabel(point.createdAt));
                    option.value = point.id;
                    picker.append(option);
                }
                if (previous && points.some(point => point.id === previous.observationId)) picker.value = previous.observationId;
                choice.append(label, picker);
                choices.append(choice);
            }
            const actions = node("div", "actions");
            for (const [value, text] of [["open", "名前付きで比較"], ["blind", "匿名で比較・選抜"]]) {
                const button = node("button", value === "open" ? "primary" : "", text);
                button.type = "submit";
                button.value = value;
                button.id = "compare-" + value;
                if (value === "blind") button.dataset.write = "";
                actions.append(button);
            }
            form.append(choices, actions, node("p", "muted caption",
                "匿名比較では同じ生成条件を確認し、候補を並べ替えて提示します。"));
            form.onsubmit = event => {
                event.preventDefault();
                const blind = event.submitter?.value === "blind";
                const fields = new FormData(form);
                const entries = fields.getAll("candidate").map(individualId =>
                    ({individualId, observationId: fields.get("point-" + individualId)}));
                perform(async () => {
                    if (blind) {
                        const id = await createReview(db, entries);
                        namedEntries = namedResults = undefined;
                        history.pushState(null, "", "#review/" + id);
                        await refresh();
                    } else {
                        namedResults = await readComparison(db, entries);
                        namedEntries = entries;
                        namedFocus = true;
                        paintNamed();
                    }
                    announce("");
                }, blind);
            };
            target.append(form);
        }
        const result = node("div");
        result.id = "comparison-result";
        target.append(result);
        paintNamed();
        if (reviews.length) {
            const history = node("section", "sheet review-history");
            const list = node("ul");
            for (const item of newest(reviews)) {
                const row = node("li");
                row.append(link(dateLabel(item.createdAt) + " · " + (item.revealedAt ? item.decision : "開票前"),
                    "#review/" + item.id));
                list.append(row);
            }
            history.append(node("h2", "", "選抜の記録"), list);
            target.append(history);
        }
    }

    function paintDecision(target, id, panels) {
        const form = node("form", "sheet form-stack");
        form.id = "review-form";
        const choice = node("select");
        choice.id = "selection-decision";
        choice.required = true;
        const placeholder = node("option", "", "選択してください");
        placeholder.value = "";
        choice.append(placeholder);
        for (const value of decisionLabels(panels.length)) {
            const option = node("option", "", value.length === 1 ? "候補 " + value : value);
            option.value = value;
            choice.append(option);
        }
        const note = node("textarea");
        note.id = "selection-note";
        note.maxLength = 10000;
        note.rows = 3;
        const details = node("details", "disclosure");
        const method = node("select");
        method.id = "evaluation-method";
        for (const value of EVALUATION_METHODS) method.append(node("option", "", value));
        const description = node("textarea");
        description.id = "evaluation-details";
        description.maxLength = 25000;
        description.rows = 3;
        function field(label, control) {
            const wrapper = node("label", "form-stack", label);
            wrapper.append(control);
            return wrapper;
        }
        details.append(node("summary", "", "評価方法を記録する"),
            field("評価方法", method), field("条件やメモ（任意）", description));
        const button = node("button", "primary", "記録を確定して開票");
        button.id = "reveal";
        button.type = "submit";
        button.dataset.write = "";
        form.append(node("h2", "", "選抜を記録する"), field("選択", choice), field("理由や所感（任意）", note),
            details, node("p", "muted caption", "開票すると候補の名前が分かり、選択を含む記録が確定します。"), button);
        form.onsubmit = event => {
            event.preventDefault();
            perform(async () => {
                await revealReview(db, id, {decision: choice.value, note: note.value.trim(),
                    method: method.value, details: description.value.trim()});
                await refresh();
                announce("選択を保存し、候補を開票しました。");
                ui("review-outcome")?.focus();
            }, true);
        };
        target.append(form);
    }

    function shareAnonymous(target, panels) {
        const button = node("button", "", "匿名の候補文を JSON に準備");
        const save = node("a", "button", "候補文の JSON を保存");
        save.id = "anonymous-download";
        save.hidden = true;
        button.type = "button";
        button.id = "prepare-anonymous";
        button.onclick = () => {
            const content = {kind: ANONYMOUS_FORMAT, version: 1, panels};
            prepareLink(save.id, new Blob([JSON.stringify(content, null, 2)], {type: "application/json"}),
                "veranda-anonymous.json");
        };
        const actions = node("div", "actions");
        actions.append(button, save);
        target.append(actions);
    }

    function isolateAnonymous() {
        // Strip previously painted private material as well as hiding the other views.
        for (const id of ["individuals", "recent-marks", "glimpse-text", "individual-heading", "observations",
            "journal", "provenance", "conditions", "mark-list", "comparison-content", "breed-content",
            "save-position", "individual-state", "individual-plant", "training-progress"]) ui(id).replaceChildren();
        ui("glimpse-link").removeAttribute("href");
        ui("glimpse-link").textContent = "";
        ui("rename-name").value = "";
        ui("export-one").textContent = "開いていた個体のファイルを準備";
        ui("research-name").textContent = "";
        ui("research-back").href = "#home";
        ui("open-research").removeAttribute("href");
        if (ASSETS.potManagement) {
            for (const id of ["archived-pots", "archived-count", "deletion-impact"]) ui(id).replaceChildren();
            ui("archived-shelf").hidden = true;
        }
        clearLink("backup-link");
    }

    async function renderReview(id) {
        const target = ui("review-content");
        const data = await readReview(db, id);
        clearReviewLink();
        target.replaceChildren();
        if (!data) { target.append(empty("選抜の記録が見つかりません。")); return; }
        const {panels, review, candidates} = data;
        if (!review) {
            isolateAnonymous();
            target.append(node("p", "muted", "気になったところを、自分の問いに沿って読み比べてください。"));
        }
        const cards = node("div", "comparison-cards");
        for (const [index, panel] of panels.entries()) {
            const card = node("article", "sheet reading");
            const heading = node("h2", "", "候補 " + panel.label);
            if (review) {
                const {individual, observation} = candidates[index];
                heading.append(" · ", link(nameOf(individual), runPath(individual.id, observation.id)));
            }
            card.append(heading, node("p", "passage", panel.text));
            cards.append(card);
        }
        target.append(cards);
        if (!review) {
            paintDecision(target, id, panels);
            shareAnonymous(target, panels);
            return;
        }
        const outcome = node("section", "sheet form-stack");
        const chosen = /^[A-F]$/.test(review.decision) ? candidates[review.decision.charCodeAt(0) - 65] : null;
        const title = node("h2", "", chosen ? "選択した候補 " + review.decision : review.decision);
        title.id = "review-outcome";
        title.tabIndex = -1;
        outcome.append(title, node("p", "muted", "評価方法 · " + review.method));
        if (review.note) outcome.append(node("p", "passage", review.note));
        if (review.details) outcome.append(node("p", "passage", review.details));
        const conditions = node("details", "disclosure");
        conditions.append(node("summary", "", "提示順と生成条件"),
            node("p", "", "提示用シード " + review.presentationSeed),
            node("p", "", "生成シード " + review.generation.seed + " · 温度 " + review.generation.temperature +
                " · 上位 " + review.generation.topK + " 文字から選択 · " + review.generation.characters + " 文字生成 · 入力なし"));
        outcome.append(conditions);
        if (chosen && chosen.individual.conditions.engine === ASSETS.implementation) {
            outcome.append(link("選んだ観察を親にする", childPath(chosen.individual, chosen.observation, review.id), "button"));
        }
        target.append(outcome);
    }

    async function renderBreed(target) {
        const panel = ui("breed-content");
        panel.replaceChildren();
        try {
            const {individual, observation} = await readParent(db, target.id, target.obs, target.extra);
            const form = node("form", "sheet form-stack");
            form.id = "breed-form";
            if (individual.conditions.engine !== ASSETS.implementation) {
                panel.append(empty("この親のモデルを引き継ぐには、対応するエンジン版が必要です。"));
                return;
            }
            const title = node("h2", "", nameOf(individual) + "から子個体をつくる");
            const label = node("label", "form-stack", "子個体の名前（任意）");
            const input = node("input");
            input.id = "child-name";
            input.maxLength = 80;
            label.append(input);
            const button = node("button", "primary", "子個体をつくる");
            button.id = "breed-submit";
            button.type = "submit";
            button.dataset.write = "";
            form.append(title, link(number(observation.step) + " 更新の親の観察", runPath(individual.id, observation.id)),
                node("p", "muted", "選んだ時点の重みを引き継ぎます。子は0更新で保存され、栽培は個体の画面から始められます。"),
                label, button);
            form.onsubmit = event => {
                event.preventDefault();
                perform(async () => {
                    const child = await breedIndividual(db, {individualId: target.id, observationId: target.obs,
                        reviewId: target.extra, name: input.value.trim()});
                    history.pushState(null, "", runPath(child.id));
                    await refresh(child.id);
                    announce("子個体を保存しました。");
                }, true);
            };
            panel.append(form);
        } catch (error) {
            panel.append(empty(error.message));
        }
    }

    function clearReviewLink() {
        if (ui("anonymous-download")) clearLink("anonymous-download");
    }

    return {
        async render(target, individuals) {
            if (target.page !== "review") clearReviewLink();
            if (target.page === "compare") await renderCompare(individuals);
            if (target.page === "review") await renderReview(target.id);
            if (target.page === "breed") await renderBreed(target);
        },
        parentLink(individual, observation) {
            return link("この観察を親にする", childPath(individual, observation), "back");
        },
    };
}
