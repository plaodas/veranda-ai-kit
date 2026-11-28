"use strict";

const main = document.querySelector("#main");
const mode = document.querySelector("#mode");
const token = document.querySelector("[name=veranda-session]").content;
const owner = crypto.randomUUID();
const states = {ready: "播種前", running: "栽培中", stopped: "休止中", complete: "観察できます", failed: "確認が必要"};
const encode = value => String(value ?? "").replace(/[&<>"']/g, char =>
  ({"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"})[char]);
const count = n => Number(n).toLocaleString("ja-JP");
const date = value => value ? new Date(value).toLocaleString("ja-JP", {dateStyle: "medium", timeStyle: "short"}) : "—";
const shownName = (name, id) => name || "個体 " + id.slice(0, 6);
const linkRun = (id, step) => "#run/" + id + (step == null ? "" : "/" + step);
const inputNumber = value => Number(value).toFixed(4);
const plant = stage => `<span class="plant stage-${stage}" aria-hidden="true"><i class="stem"></i></span>`;
let currentJob = null;
let noticeTimer;
let settings;
let renderVersion = 0;

try { mode.value = localStorage.getItem("veranda-mode") || "grow"; } catch {}
if (!mode.value) mode.value = "grow";

function alertUser(message, error = false) {
  const bar = document.querySelector("#notice");
  bar.textContent = message;
  bar.classList.toggle("error", error);
  bar.hidden = false;
  clearTimeout(noticeTimer);
  noticeTimer = setTimeout(() => { bar.hidden = true; }, error ? 8500 : 3500);
}

async function api(path, body) {
  const options = {headers: {"X-Veranda-Session": token}};
  if (body !== undefined) {
    options.method = "POST";
    options.headers["Content-Type"] = "application/json";
    options.body = JSON.stringify(body);
  }
  let result;
  try { result = await fetch("/api/" + path, options); }
  catch { throw new Error("ベランダとの接続が切れました。ランチャーを開き直してください。"); }
  if (!result.ok) throw new Error((await result.json()).error || "操作を完了できませんでした。");
  return result;
}

const json = async (path, body) => (await api(path, body)).json();

function action(element, callback) {
  element.addEventListener(element instanceof HTMLFormElement ? "submit" : "click", async event => {
    event.preventDefault();
    const control = event.submitter || element;
    if (control.disabled) return;
    if ("disabled" in control) control.disabled = true;
    try { await callback(event); }
    catch (error) { alertUser(error.message, true); }
    finally {
      if ("disabled" in control && !control.matches("[data-selection]")) control.disabled = false;
    }
  });
}

function go(hash) {
  if (location.hash === hash) refresh();
  else location.hash = hash;
}

function heading(title, text, back = "") {
  return `${back}<div class="page-head"><h1>${title}</h1>${text ? `<p class="muted">${text}</p>` : ""}</div>`;
}

function dataList(data, labels = {}) {
  return `<dl>${Object.entries(data).map(([key, value]) =>
    `<dt>${encode(labels[key] || key)}</dt><dd>${encode(value === "" ? "なし" :
      value && typeof value === "object" ? JSON.stringify(value) : (value ?? "—"))}</dd>`).join("")}</dl>`;
}

function homePage(home, version) {
  const hasRuns = home.runs.length > 0;
  const recent = home.bookmarks.slice(0, 3);
  main.innerHTML = `
    <section class="hero">
      <div>
        <p class="kit">Research Kit No.000</p>
        <h1>ベランダ</h1>
        <p>小さな言語モデルを育て、<br>そこに現れた言葉を観察する場所。</p>
        <a class="button primary" href="#new"><span aria-hidden="true">＋</span> ${hasRuns ? "新しい個体を播種" : "はじめての栽培"}</a>
      </div>
    </section>
    <div class="home-grid">
      <section aria-labelledby="plants">
        <div class="section-title"><h2 id="plants">ベランダの個体</h2>${hasRuns ? `<small>${home.runs.length} 個体</small>` : ""}</div>
        ${hasRuns ? `<div class="pot-grid">${home.runs.map(run => {
          const stage = run.step === 0 ? 0 : (run.step >= run.target ? 2 : 1);
          return `<a class="pot" href="${linkRun(run.id)}">${plant(stage)}
                <h3>${encode(shownName(run.name, run.id))}</h3>
                <p class="muted">${states[run.state]} · ${count(run.step)} / ${count(run.target)} 更新</p>
                <small>${run.observed ? "観察 " + date(run.observed) : "観察はまだありません"}</small>
              </a>`;
        }).join("")}</div><p><small>植物の姿は、各個体の学習進捗を示します。</small></p>` :
        `<div class="empty shelf">${plant(0)}<strong>まだ個体はありません</strong>
          <p>最初の個体を作ると、ここから観察に戻れます。</p></div>`}
      </section>
      <section aria-labelledby="bookmarks">
        <div class="section-title"><h2 id="bookmarks">観察のしおり</h2>${recent.length ? '<a href="#marks">すべて見る</a>' : ""}</div>
        <div class="panel marks-panel">
          ${recent.length ? recent.map(mark => `<p><a href="#marks/${mark.id}">${encode(Array.from(mark.excerpt).slice(0, 42).join(""))}</a>
              <br><small>${encode(shownName(mark.name, mark.run_id))} · Step ${mark.step}</small></p>`).join("") :
          '<p><span class="mark-icon" aria-hidden="true"></span>ふと気になった言葉を、ここに。</p><p class="muted">生成文の一節を選ぶと、日誌とは別にしおりを残せます。</p>'}
        </div>
      </section>
    </div>`;
  if (home.runs.some(run => run.state === "running")) {
    setTimeout(async () => {
      if (renderVersion !== version || document.hidden) return;
      try {
        const updated = await json("home");
        if (renderVersion === version) homePage(updated, version);
      } catch { /* Reopening the view retries the local connection. */ }
    }, 2200);
  }
}

function formFields(config, keys) {
  return `<div class="field-grid">${keys.map(key => {
    const value = encode(config[key]);
    const input = key === "prompt" ? `<input name="${key}" value="${value}" maxlength="160">` :
      `<input required name="${key}" type="number" min="${settings.limits[key][0]}" max="${settings.limits[key][1]}"
      step="${key === "learning_rate" || key === "temperature" ? "any" : "1"}" value="${value}">`;
    return `<label class="field">${settings.labels[key]}${input}</label>`;
  }).join("")}</div>`;
}

async function startRun(id, keep) {
  await json(`runs/${id}/start`, {owner, keep_running: keep});
  currentJob = {run_id: id, owner};
}

function keepOption() {
  return '<label><input type="checkbox" name="keep"> ブラウザを閉じた後も時間・更新数の上限まで続ける</label>';
}

async function importedText(file) {
  if (!file.size || file.size > 490000) throw new Error("選んだファイルに文章があり、490 KB以下であることを確認してください。");
  try { return new TextDecoder("utf-8", {fatal: true}).decode(await file.arrayBuffer()); }
  catch { throw new Error("UTF-8 のテキストとして読み込めませんでした。文字コードを確認してください。"); }
}

function newPage(parent, childStep, reviewId) {
  const isChild = childStep != null;
  const research = mode.value !== "grow";
  const title = isChild ? "新しい世代を作る" : (parent ? "実験条件を複製" : "播種");
  const config = parent?.config || settings.config;
  const keys = Object.keys(settings.labels).filter(key => !isChild || !["context","width","heads","layers","initialization_seed"].includes(key));
  const textPrompt = parent ? "元の実験の学習テキストを使います。別のテキストを選ぶと差し替えられます。"
    : "「窓辺の断片」を使います。研究モードでは自分のテキストに差し替えられます。";
  main.innerHTML = heading(title, isChild ? "指定した観察点の重みを引き継ぎ、最適化の状態を新しく始めます。" :
    "文字の続きを予測する小さなモデルを、乱数から初期化します。") + `
    <form id="create" class="stack">
      <section class="panel stack">
        <label class="field">個体の名前 <small>任意</small><input name="name" maxlength="50" placeholder="あとから名前を付けることもできます"></label>
        <p>${isChild ? `親 <a href="${linkRun(parent.id, childStep)}">${encode(shownName(parent.name, parent.id))} · Step ${childStep}</a>` :
          `<strong>肥料（学習テキスト）</strong><br><small>${textPrompt}</small>`}</p>
        ${research && !isChild ? `<label class="field">ローカルの UTF-8 テキスト<input type="file" name="file" accept=".txt,text/plain"></label>
          <label class="field">持ち込みテキストの出典<input maxlength="500" name="source" placeholder="作品名、作者、版など"></label>
          <details><summary>検証用テキストを別に指定する</summary><div class="stack">
          <label class="field">検証用の UTF-8 テキスト<input type="file" name="validation" accept=".txt,text/plain"></label>
          <label class="field">検証テキストの出典<input maxlength="500" name="validation_source" placeholder="作品名、作者、版など"></label>
          <small>指定しない場合は${parent?.data.validation_source ? "元の実験の検証ファイルを引き継ぎます。" : "学習テキストを行境界で分割します。"}</small>
          ${parent?.data.validation_source ? '<label><input type="checkbox" name="auto_validation"> 元の検証ファイルを使わず行境界で分割する</label>' : ""}
          </div></details>` : ""}
        ${research ? `<details open><summary>実験条件</summary>${formFields(config, keys)}</details>` :
          `<p>${count(config.steps)} 更新まで · 時間上限 ${count(config.seconds)} 秒 <small>（最後の観察と保存に追加の時間がかかる場合があります）</small></p>
            <details><summary>初回設定を見る</summary><div>${dataList(config, settings.labels)}</div></details>`}
      </section>
      <section class="panel">
        <p>学習と保存はこの端末で行います。ブラウザを閉じると学習は休止します。</p>
        <p>${keepOption()}</p>
        <div class="actions">
          <button class="primary" type="submit" value="start">${isChild ? "子を作って栽培を始める" : "播種して栽培を始める"}</button>
          <button type="submit" value="ready">設定だけ保存</button>
          <a href="${parent ? linkRun(parent.id) : "#home"}">戻る</a>
        </div>
      </section>
    </form>`;
  const form = document.querySelector("#create");
  action(form, async event => {
    const data = new FormData(form);
    const body = {name: data.get("name")};
    if (research) {
      body.config = Object.fromEntries(keys.map(key => [key, key === "prompt" ? data.get(key) : Number(data.get(key))]));
      const file = data.get("file");
      if (file?.name) {
        body.text = await importedText(file);
        body.source = data.get("source") || file.name;
      } else if (data.get("source")) {
        throw new Error("出典を登録するテキストファイルを選んでください。");
      }
      const validation = data.get("validation");
      if (validation?.name) {
        if (data.get("auto_validation")) throw new Error("検証用ファイルか行境界での分割のどちらかを選んでください。");
        body.validation_text = await importedText(validation);
        body.validation_source = data.get("validation_source") || validation.name;
      } else if (data.get("validation_source")) {
        throw new Error("出典を登録する検証ファイルを選んでください。");
      } else if (data.get("auto_validation")) body.validation_text = null;
    }
    if (isChild) body.step = childStep;
    if (isChild && reviewId) body.review_id = reviewId;
    const path = parent ? `runs/${parent.id}/${isChild ? "child" : "duplicate"}` : "runs";
    const {id} = await json(path, body);
    if (event.submitter?.value === "start") {
      try { await startRun(id, data.get("keep") === "on"); }
      catch (error) { alertUser(error.message, true); }
    }
    go(linkRun(id));
  });
}

function pointCard(point, label) {
  return `<article class="panel">
    <h3>${label} <span class="pill">Step ${count(point.step)}</span></h3>
    <label class="sr-only" for="output-${point.step}">Step ${point.step} の生成文</label>
    <textarea class="excerpt" id="output-${point.step}" readonly rows="4">${encode("\n" + point.output)}</textarea>
    <div class="actions"><button type="button" data-selection="${point.step}" disabled><span class="mark-icon" aria-hidden="true"></span>しおりを挟む</button></div>
  </article>`;
}

function enableBookmark(run, point) {
  const field = document.querySelector("#output-" + point.step);
  const button = document.querySelector(`[data-selection="${point.step}"]`);
  let range = null;
  function selection() {
    const start = field.selectionStart;
    const end = field.selectionEnd;
    const excerpt = field.value.slice(start, end);
    if (excerpt.trim()) {
      range = {start: Array.from(field.value.slice(0, start)).length,
        end: Array.from(field.value.slice(0, end)).length, excerpt};
      button.disabled = false;
    } else if (document.activeElement === field) {
      range = null;
      button.disabled = true;
    }
  }
  for (const event of ["select", "keyup", "pointerup"]) field.addEventListener(event, selection);
  action(button, async () => {
    try {
      if (!range) return;
      await json("bookmark", {run_id: run.id, step: point.step, ...range});
      alertUser("観察のしおりに保存しました。");
      range = null;
    } finally { button.disabled = !range; }
  });
}

function chart(points) {
  return `<details><summary>Loss の推移と数値</summary>
    <div class="table-wrap"><canvas class="chart" width="720" height="180" aria-hidden="true"></canvas>
    <table><thead><tr><th>更新数</th><th>訓練 Loss</th><th>検証 Loss（全）</th><th>検証 Loss（既知）</th><th>未知文字</th></tr></thead><tbody>
    ${points.map(point => {
      const {train, validation} = point.metrics;
      return `<tr><td>${count(point.step)}</td><td>${inputNumber(train.loss)}</td>
      <td>${inputNumber(validation.loss)}</td><td>${validation.known_loss == null ? "—" : inputNumber(validation.known_loss)}</td>
      <td>${validation.unknown} / ${validation.targets}</td></tr>`;
    }).join("")}
    </tbody></table></div>
    <p><small>横軸は更新数。Loss は次の文字の予測誤差（自然対数）です。緑は訓練、茶は検証（全）です。</small></p>
  </details>`;
}

function plot(canvas, points) {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const values = points.flatMap(point => [point.metrics.train.loss, point.metrics.validation.loss]);
  const low = Math.min(...values) - .1, high = Math.max(...values) + .1;
  const maxStep = points.at(-1).step || 1;
  const left = 44, right = 700, top = 14, bottom = 145;
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.font = "12px sans-serif";
  ctx.fillStyle = "#526458";
  for (let row = 0; row < 4; row += 1) {
    const y = top + (bottom - top) * row / 3;
    ctx.strokeStyle = "#dce1d5";
    ctx.beginPath(); ctx.moveTo(left, y); ctx.lineTo(right, y); ctx.stroke();
    ctx.fillText((high - (high - low) * row / 3).toFixed(2), 6, y + 4);
  }
  ctx.fillText("0", left, bottom + 20);
  ctx.fillText(String(maxStep), right - 25, bottom + 20);
  for (const [label, color] of [["train", "#365b43"], ["validation", "#a06543"]]) {
    const plotPoints = points.map(point => [left + (right - left) * point.step / maxStep,
      top + (bottom - top) * (high - point.metrics[label].loss) / (high - low)]);
    ctx.strokeStyle = ctx.fillStyle = color; ctx.lineWidth = 2;
    ctx.beginPath(); plotPoints.forEach(([x, y], i) => i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)); ctx.stroke();
    plotPoints.forEach(([x, y]) => { ctx.beginPath(); ctx.arc(x, y, 3, 0, 2 * Math.PI); ctx.fill(); });
  }
}

function runPage(run, requested, version) {
  const points = run.points;
  const point = (requested == null ? null : points.find(item => item.step === requested)) || points.at(-1);
  const initial = points.find(item => item.step === 0);
  const running = run.state === "running";
  const showInitial = initial && point?.step !== 0;
  const canStart = ["ready", "stopped", "failed"].includes(run.state);
  const progress = run.progress ?? point?.step ?? 0;
  main.innerHTML = heading(encode(shownName(run.name, run.id)),
    `${states[run.state]} · ${count(progress)} / ${count(run.config.steps)} 更新`, '<a href="#home">← ベランダ</a>') + `
    <div class="stack">
      <section class="panel">
        <div id="progress-box">
          <small id="progress-label">${states[run.state]} · ${count(progress)} / ${count(run.config.steps)} 更新</small>
          <progress aria-labelledby="progress-label" value="${progress}" max="${run.config.steps}"></progress>
        </div>
        ${run.reason ? `<p>${encode(run.reason)}</p>` : ""}
        <form id="rename" class="actions"><label class="field">個体の名前<input name="name" value="${encode(run.name)}" maxlength="50" placeholder="名前は任意です"></label><button>名前を保存</button></form>
        ${running ? '<div class="actions"><button id="stop">栽培を停止</button></div>' : ""}
        ${canStart ? `<form id="start" class="actions"><button class="primary">${run.state === "ready" || !point ? "播種して栽培を始める" : "栽培を再開"}</button>${keepOption()}</form>` : ""}
      </section>
      ${point ? `
      <section>
        <div class="section-title"><h2>観察</h2>
          <label>観察点 <select id="observation">${points.map(item => `<option value="${item.step}" ${item.step === point.step ? "selected" : ""}>Step ${count(item.step)}</option>`).join("")}</select></label>
        </div>
        <p class="muted">気になる文字を選び「しおりを挟む」を押すと、生成全文・観察点・条件への参照が残ります。</p>
        ${run.config.prompt ? `<p><small>入力</small> ${encode(run.config.prompt)}</p>` : ""}
        <div class="${showInitial ? "two" : "stack"}">
          ${showInitial ? pointCard(initial, run.parent ? "子の学習前" : "学習前") : ""}
          ${pointCard(point, point.step === 0 ? "学習前" : "保存済みの生成")}
        </div>
      </section>
      <div class="split">
        <section class="panel stack">
          <h2>栽培日誌</h2>
          <form id="journal" class="stack"><label class="field">Step ${count(point.step)} の観察<textarea required name="note" rows="3" maxlength="10000"></textarea></label>
            <div><button>日誌に保存</button></div></form>
          ${run.journal.map(entry => `<div><small>Step ${count(entry.step)} · ${date(entry.created)}</small><p class="note">${encode(entry.note)}</p></div>`).join("")}
        </section>
        <section class="panel stack">
          <h2>来歴と条件</h2>
          ${run.parent ? `<p>親 <a href="${linkRun(run.parent, run.parent_step)}">${run.parent.slice(0, 6)} · Step ${run.parent_step}</a></p>
            ${run.parent_review ? `<p><a href="#review/${run.parent_review}">親を選んだ記録</a></p>` : ""}` : '<p>乱数から初期化</p>'}
          <p><small>${encode(run.data.source)}</small></p>
          <details><summary>実験条件・実行環境</summary><div>${dataList(run.config, settings.labels)}${dataList(run.data)}${dataList(run.environment)}</div></details>
          <div class="actions"><a class="button" href="#duplicate/${run.id}">実験を複製</a><a class="button" href="#child/${run.id}/${point.step}">この個体から育種</a></div>
        </section>
      </div>
      <section class="panel stack">${chart(points)}
        <details><summary>研究記録を書き出す</summary>
          <div><label><input id="shared-text" type="checkbox"> 生成全文としおりの抜粋を含める</label>
          <p><small>JSON には日誌としおりのメモが含まれます。共有前に内容をご確認ください。</small></p>
          <div class="actions"><button id="download-json">JSON を保存</button><button id="download-csv">計測値 CSV を保存</button></div></div>
        </details>
      </section>` : ""}
    </div>`;
  action(document.querySelector("#rename"), async event => {
    await json(`runs/${run.id}/name`, {name: new FormData(event.target).get("name")});
    alertUser("個体名を保存しました。"); refresh();
  });
  if (canStart) action(document.querySelector("#start"), async event => {
    await startRun(run.id, new FormData(event.target).get("keep") === "on"); refresh();
  });
  if (running) {
    action(document.querySelector("#stop"), async () => {
      await json(`runs/${run.id}/stop`, {}); alertUser("停止と保存をリクエストしました。");
    });
    async function monitor() {
      if (renderVersion !== version) return;
      try {
        const updated = await json("runs/" + run.id);
        if (renderVersion !== version) return;
        if (updated.state !== "running") {
          const journal = document.querySelector("#journal textarea");
          const nameField = document.querySelector("#rename input");
          const selecting = document.activeElement?.matches(".excerpt, [data-selection]");
          if (journal?.value || nameField.value !== run.name || selecting) {
            const refreshButton = document.querySelector("#stop");
            refreshButton.textContent = "最新の観察を開く";
            refreshButton.replaceWith(refreshButton.cloneNode(true));
            document.querySelector("#stop").addEventListener("click", () => {
              if (journal?.value || nameField.value !== run.name) {
                alertUser("記入中の内容を先に保存してください。", true); return;
              }
              refresh();
            });
            document.querySelector("#progress-label").textContent = states[updated.state];
          } else refresh();
          return;
        }
        const value = updated.progress ?? updated.points.at(-1)?.step ?? 0;
        document.querySelector("#progress-label").textContent = `栽培中 · ${count(value)} / ${count(run.config.steps)} 更新`;
        document.querySelector("progress").value = value;
        if (!point && updated.points.length && document.activeElement === document.body) { refresh(); return; }
        setTimeout(monitor, 1000);
      } catch (error) { alertUser(error.message, true); }
    }
    setTimeout(monitor, 850);
  }
  if (!point) return;
  document.querySelector("#observation").addEventListener("change", event => go(linkRun(run.id, event.target.value)));
  if (showInitial) enableBookmark(run, initial);
  enableBookmark(run, point);
  action(document.querySelector("#journal"), async event => {
    await json("journal", {run_id: run.id, step: point.step, note: new FormData(event.target).get("note")});
    alertUser("栽培日誌に保存しました。"); refresh();
  });
  const canvas = document.querySelector("canvas");
  plot(canvas, points);
  for (const format of ["json", "csv"]) {
    action(document.querySelector("#download-" + format), async () => {
      const text = document.querySelector("#shared-text").checked ? "1" : "0";
      const response = await api(`export/${run.id}?text=${text}&format=${format}`);
      const uri = URL.createObjectURL(await response.blob());
      const anchor = document.createElement("a");
      anchor.href = uri; anchor.download = `veranda-${run.id.slice(0, 8)}.${format}`; anchor.click();
      setTimeout(() => URL.revokeObjectURL(uri), 1000);
    });
  }
}

function marksPage(home, selected) {
  const marks = selected ? home.bookmarks.filter(mark => mark.id === selected) : home.bookmarks;
  main.innerHTML = heading("観察のしおり", "生成の途中で気になった言葉と、その出どころ。",
    selected ? '<a href="#marks">← すべてのしおり</a>' : '<a href="#home">← ベランダ</a>') +
    (marks.length ? marks.map(mark => {
      const characters = Array.from(mark.output);
      const source = [characters.slice(0, mark.start), characters.slice(mark.start, mark.end), characters.slice(mark.end)]
        .map(part => encode(part.join("")));
      return `<article class="mark-card">
        <p><span class="mark-icon" aria-hidden="true"></span><small>${encode(shownName(mark.name, mark.run_id))} · Step ${count(mark.step)} · ${date(mark.created)}</small></p>
        <blockquote>${encode(mark.excerpt)}</blockquote>
        <details ${selected ? "open" : ""}><summary>生成全文と実験条件</summary>
          <div><p class="saved-text">${source[0]}<mark>${source[1]}</mark>${source[2]}</p>
          ${dataList(mark.config, settings.labels)}</div>
        </details>
        <div class="actions"><a href="${linkRun(mark.run_id, mark.step)}">元の観察を開く</a></div>
      </article>`;
    }).join("") : '<div class="empty"><strong>しおりはまだありません</strong><p>個体の観察で、生成文の一節を選んでください。</p><a href="#home">ベランダに戻る</a></div>');
}

function comparePage(home, runs) {
  const available = runs.filter(run => run.points.length);
  main.innerHTML = heading("比較・選抜", "観察点を選び、同じ条件や異なる条件で得られた生成を読み比べます。") + `
    <div class="stack">
      ${available.length < 2 ? '<div class="empty"><strong>比較できる個体がまだ揃っていません</strong><p>2つ以上の個体で観察点を保存すると比較できます。</p><a href="#home">ベランダを開く</a></div>' : `
      <form id="comparison" class="panel stack">
        <h2>観察点を選ぶ</h2>
        <div class="rows">${available.map(run => `<div class="choice"><label><input type="checkbox" name="candidate" value="${run.id}"> ${encode(shownName(run.name, run.id))}</label>
          <label class="field">観察点<select name="step-${run.id}">${[...run.points].reverse().map(point => `<option value="${point.step}">Step ${count(point.step)}</option>`).join("")}</select></label>
        </div>`).join("")}</div>
        <div class="actions"><button class="primary" value="open">比較する</button><button value="blind">匿名で比較・選抜</button></div>
        <small>匿名比較では、候補の名称、シード、Loss を開票まで伏せます。生成条件が揃った候補を使います。</small>
      </form><div id="comparison-result"></div>`}
      ${home.reviews.length ? `<section class="panel"><h2>匿名選抜の記録</h2>
        <ul>${home.reviews.map(review => `<li><a href="#review/${review.id}">${date(review.created)} · ${review.revealed ? encode(review.decision) : "開票前"}</a></li>`).join("")}</ul></section>` : ""}
    </div>`;
  if (available.length < 2) return;
  action(document.querySelector("#comparison"), async event => {
    const data = new FormData(event.target);
    const entries = data.getAll("candidate").map(run_id => ({run_id, step: Number(data.get("step-" + run_id))}));
    if (entries.length < 2 || entries.length > 6) throw new Error("比較する個体を2〜6つ選んでください。");
    if (event.submitter?.value === "blind") {
      const {id} = await json("review", {entries});
      go("#review/" + id);
      return;
    }
    const {items} = await json("comparison", {entries});
    const baseline = items[0];
    const differs = Object.keys(baseline.config).filter(key => items.some(item => item.config[key] !== baseline.config[key]));
    if (items.some(item => item.data.train_sha256 !== baseline.data.train_sha256 ||
                           item.data.validation_sha256 !== baseline.data.validation_sha256)) differs.push("学習・検証テキスト");
    if (items.some(item => item.point.step !== baseline.point.step)) differs.push("観察点");
    const result = document.querySelector("#comparison-result");
    if (!result) return;
    result.innerHTML = `<section class="panel stack"><h2>比較結果</h2>
      <p>${differs.length ? "異なる条件 · " + differs.map(key => encode(settings.labels[key] || key)).join("、") : "記録上の設定と観察点は同じです。"}</p>
      <div class="rows">${items.map(item => `<article class="choice">
        <h3><a href="${linkRun(item.point.run_id, item.point.step)}">${encode(shownName(item.name, item.point.run_id))}</a></h3>
        <small>Step ${count(item.point.step)}</small><p class="saved-text">${encode(item.point.output)}</p>
        <details><summary>条件</summary><div>${dataList(item.config, settings.labels)}${dataList(item.data)}</div></details>
      </article>`).join("")}</div></section>`;
  });
}

function reviewPage(review) {
  main.innerHTML = heading("匿名で比較・選抜", review.revealed ? "開票済みの評価記録です。" : "生成文を読み、選択と理由を保存してから候補の来歴を開きます。",
    '<a href="#compare">← 比較・選抜</a>') + `
    <div class="stack">
      <div class="rows">${review.panels.map(panel => `<article class="panel">
        <h3>候補 ${panel.label}${review.revealed ? ` · <a href="${linkRun(panel.run_id, panel.step)}">${encode(shownName(panel.name, panel.run_id))}</a>` : ""}</h3>
        <p class="saved-text">${encode(panel.output)}</p>
      </article>`).join("")}</div>
      ${review.revealed ? `<section class="panel"><h2>${encode(review.decision)}</h2><p class="note">${encode(review.note)}</p>
        <p><small>評価方法</small> ${encode(review.method)}</p>
        ${review.evaluation_details ? `<p class="note">${encode(review.evaluation_details)}</p>` : ""}
        ${review.panels.filter(panel => panel.label === review.decision).map(panel => `<div class="actions"><a class="button" href="#child/${panel.run_id}/${panel.step}/${review.id}">選抜個体から育種</a></div>`).join("")}</section>` :
      `<form class="panel stack" id="review"><h2>記録して開票</h2><label class="field">選抜結果<select name="decision" required>
         <option value="">選択してください</option>${review.panels.map(panel => `<option value="${panel.label}">候補 ${panel.label}</option>`).join("")}
         <option>同率</option><option>選抜なし</option><option>評価不能</option></select></label>
         <label class="field">理由や所感<textarea name="note" rows="4" required maxlength="10000"></textarea></label>
         <details><summary>評価方法を記録する</summary><div class="stack">
           <label class="field">方法<select name="method"><option>人間のみ</option><option>人間とAIの対話</option><option>AI単独</option></select></label>
           <label class="field">評価の条件<textarea name="evaluation_details" rows="3" maxlength="25000"></textarea></label>
           <small>AIを使った場合はモデル、提示内容、指示と応答、評価順を記録します。キットから送信は行いません。</small>
         </div></details>
         <div><button class="primary">保存して開票</button></div></form>`}
    </div>`;
  if (!review.revealed) {
    action(document.querySelector("#review"), async event => {
      const data = Object.fromEntries(new FormData(event.target));
      await json("review/" + review.id, data);
      go("#review/" + review.id);
    });
  }
}

function guidePage(home) {
  main.innerHTML = heading("栽培指南書", "まず一度育て、気になったところから自分の問いに進めます。") + `
    <div class="stack">
      <section class="panel stack"><h2>最初の栽培</h2>
        <ol><li>ベランダで「はじめての栽培」を開きます。</li>
        <li>播種（モデルの初期化）と栽培（学習）を開始します。名前は任意です。</li>
        <li>学習前と保存後の生成を見比べ、ふと気になった言葉にしおりを挟みます。栽培日誌にも記録できます。</li></ol>
        <div><a class="button primary" href="#new">播種の画面を開く</a></div>
      </section>
      <section class="panel stack"><h2>自由研究帳</h2>
        <p>同じ条件を複製し、初期化シードだけを変えてみます。結果を比べる前に、揃えた条件と変えた条件を書き出しておきます。</p>
        <details><summary>研究計画のひな形</summary><div><p>問い／比較する観察点／固定する条件／変える条件／反復数／評価の基準／記録すること／限界／次の問い</p></div></details>
        <p>モデルが学ぶのは次に来る文字の予測です。生成された断片と、観察者の感じたことを日誌に残せます。Loss は次の文字の予測誤差です。</p>
      </section>
      <section class="panel"><h2>端末内の保存先</h2><p><code>${encode(home.path)}</code></p></section>
      ${mode.value === "dev" ? `<section class="panel stack"><h2>開発モード</h2><p>画面と同じ保存先を CLI から使えます。ブラウザ版を終了してから実行してください。</p><code>python -m veranda_kit --help</code><code>python -m veranda_kit new --config 設定.json</code><code>python -m veranda_kit train 個体ID</code></section>` : ""}
    </div>`;
}

async function refresh() {
  const version = ++renderVersion;
  const [route, id, suffix, reviewId] = (location.hash.slice(1) || "home").split("/");
  const target = route === "run" ? "home" : route === "review" ? "compare" : route;
  for (const link of document.querySelectorAll("nav a")) {
    if (link.hash === "#" + target) link.setAttribute("aria-current", "page");
    else link.removeAttribute("aria-current");
  }
  try {
    settings ||= await json("defaults");
    if (version !== renderVersion) return;
    if (route === "guide") {
      const home = await json("home");
      if (version === renderVersion) guidePage(home);
      return;
    }
    if (route === "new") return newPage(null, null);
    if (["run","duplicate","child"].includes(route) && /^[a-f0-9]{32}$/.test(id)) {
      const run = await json("runs/" + id);
      if (version !== renderVersion) return;
      if (route === "run") return runPage(run, suffix == null ? null : Number(suffix), version);
      return newPage(run, route === "child" ? Number(suffix) : null, reviewId);
    }
    if (route === "review" && /^[a-f0-9]{32}$/.test(id)) {
      const review = await json("review/" + id);
      if (version === renderVersion) reviewPage(review);
      return;
    }
    const home = await json("home");
    if (version !== renderVersion) return;
    if (route === "marks") return marksPage(home, id);
    if (route === "compare") {
      const runs = await Promise.all(home.runs.filter(run => run.observed).map(run => json("runs/" + run.id)));
      if (version === renderVersion) comparePage(home, runs);
      return;
    }
    homePage(home, version);
  } catch (error) {
    if (version !== renderVersion) return;
    main.innerHTML = heading("画面を開けませんでした", encode(error.message)) + '<button id="retry">もう一度開く</button>';
    document.querySelector("#retry").onclick = refresh;
  }
}

mode.addEventListener("change", () => {
  try { localStorage.setItem("veranda-mode", mode.value); } catch {}
  if (mode.value === "dev") go("#guide");
  else refresh();
});
document.querySelector(".skip").addEventListener("click", event => {
  event.preventDefault(); main.focus();
});
window.addEventListener("hashchange", () => {
  window.scrollTo(0, 0);
  refresh();
});
setInterval(() => {
  if (currentJob) json("pulse", currentJob).catch(() => {});
}, 4500);
window.addEventListener("pagehide", () => {
  if (currentJob) navigator.sendBeacon("/api/pulse", JSON.stringify({...currentJob, token, leaving: true}));
});
document.addEventListener("visibilitychange", () => {
  if (!document.hidden && !location.hash) refresh();
});
refresh();
