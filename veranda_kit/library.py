"""Local experiment records and explicit, cancellable cultivation jobs."""

import hashlib
import json
import platform
import random
import secrets
import sqlite3
import sys
import threading
import time
import uuid
from contextlib import contextmanager
from datetime import datetime, timezone
from itertools import accumulate
from pathlib import Path


STARTER = Path(__file__).with_name("starter.txt")
DEFAULT = {
    "steps": 50, "seconds": 120, "observe_every": 25, "initialization_seed": 42,
    "batch_seed": 144, "generation_seed": 2029, "context": 24, "width": 40, "heads": 4,
    "layers": 1, "batch_size": 8, "evaluation_windows": 8, "learning_rate": 0.0003,
    "prompt": "", "length": 56, "temperature": 0.8, "top_k": 20,
}
LIMITS = {
    "steps": (1, 5000), "seconds": (1, 3600), "observe_every": (1, 5000),
    "initialization_seed": (0, 2**32 - 1), "batch_seed": (0, 2**32 - 1),
    "generation_seed": (0, 2**32 - 1), "context": (8, 96), "width": (8, 96),
    "heads": (1, 8), "layers": (1, 3), "batch_size": (1, 16),
    "evaluation_windows": (1, 32), "length": (1, 256), "top_k": (1, 128),
    "learning_rate": (0.000001, 0.03), "temperature": (0.05, 3),
}
LABELS = {
    "steps": "更新数", "seconds": "時間上限", "observe_every": "観察間隔",
    "initialization_seed": "初期化シード", "batch_seed": "バッチシード",
    "generation_seed": "生成シード", "context": "文脈長", "width": "モデル幅",
    "heads": "注意ヘッド数", "layers": "層数", "batch_size": "バッチサイズ",
    "evaluation_windows": "評価窓数", "length": "生成文字数", "top_k": "候補文字数",
    "learning_rate": "学習率", "temperature": "温度", "prompt": "生成の入力",
}


def now():
    return datetime.now(timezone.utc).isoformat()


def timer_digest(data):
    if isinstance(data, str):
        data = data.encode("utf-8")
    return hashlib.sha256(data).hexdigest()


def settings(supplied):
    if not isinstance(supplied, dict) or supplied.keys() - DEFAULT.keys():
        raise ValueError("実験条件に未対応の設定があります。")
    cfg = DEFAULT | supplied
    for key, (low, high) in LIMITS.items():
        value = cfg[key]
        allowed = (int,) if type(DEFAULT[key]) is int else (int, float)
        if type(value) not in allowed or not low <= value <= high:
            raise ValueError(f"{LABELS[key]}は {low} から {high} の範囲で指定してください。")
    if cfg["width"] % cfg["heads"]:
        raise ValueError("モデル幅は注意ヘッド数で割り切れる値にしてください。")
    if not isinstance(cfg["prompt"], str) or len(cfg["prompt"]) > 160:
        raise ValueError("生成の入力は160文字までです。")
    return cfg


def plain(value, limit, label):
    if not isinstance(value, str) or len(value) > limit:
        raise ValueError(f"{label}は{limit}文字までです。")
    return value


def normalize(raw, label):
    text = plain(raw, 120_000, label).replace("\r\n", "\n").replace("\r", "\n")
    return "\n".join(line for line in text.split("\n") if line.strip())


def dataset(raw, source, context, validation_raw=None, validation_source=None):
    train = normalize(raw, "学習テキスト")
    boundary = None
    if validation_raw is None:
        lines = train.splitlines(keepends=True)
        if len(lines) < 2:
            raise ValueError("改行で区切った段落を2つ以上入れるか、検証ファイルを指定してください。")
        offsets = list(accumulate(map(len, lines)))[:-1]
        boundary = min(offsets, key=lambda offset: abs(5 * offset - 4 * len(train)))
        train, validation = train[:boundary], train[boundary:]
    else:
        validation = normalize(validation_raw, "検証テキスト")
    vocab = sorted(set(train))
    if min(len(train), len(validation)) <= context or not 2 <= len(vocab) <= 4096:
        raise ValueError("各分割は文脈長より長く、訓練側の文字種類は2〜4,096種類必要です。文章を足すか文脈長を短くしてください。")
    if {line.strip() for line in train.splitlines()} & {line.strip() for line in validation.splitlines()}:
        raise ValueError("訓練用と検証用に同じ行があります。重複行を取り除いてください。")
    metadata = {
        "source": source, "preprocessing": "UTF-8; LF; omit blank lines",
        "split": "separate validation text" if validation_raw is not None else "line boundary near 80%",
        "validation_source": validation_source, "validation_raw_sha256": timer_digest(validation_raw) if validation_raw is not None else None,
        "boundary": len(train), "raw_sha256": timer_digest(raw), "train_sha256": timer_digest(train),
        "validation_sha256": timer_digest(validation), "vocab_sha256": timer_digest(json.dumps(vocab, ensure_ascii=False)),
        "train_characters": len(train), "validation_characters": len(validation),
    }
    return train, validation, vocab, metadata


SCHEMA = """
CREATE TABLE IF NOT EXISTS run (
    id TEXT PRIMARY KEY, name TEXT NOT NULL, created TEXT NOT NULL, state TEXT NOT NULL,
    config TEXT NOT NULL, data TEXT NOT NULL, parent TEXT, parent_step INTEGER, parent_hash TEXT, parent_review TEXT,
    raw TEXT NOT NULL, validation_raw TEXT, train TEXT NOT NULL, validation TEXT NOT NULL, vocabulary TEXT NOT NULL,
    environment TEXT NOT NULL DEFAULT '{}', reason TEXT NOT NULL DEFAULT ''
);
CREATE TABLE IF NOT EXISTS point (
    run_id TEXT NOT NULL REFERENCES run(id), step INTEGER NOT NULL, created TEXT NOT NULL,
    metrics TEXT NOT NULL, output TEXT NOT NULL, checkpoint BLOB NOT NULL, sha256 TEXT NOT NULL,
    PRIMARY KEY(run_id, step)
);
CREATE TABLE IF NOT EXISTS bookmark (
    id TEXT PRIMARY KEY, run_id TEXT NOT NULL, step INTEGER NOT NULL, start INTEGER NOT NULL,
    end INTEGER NOT NULL, excerpt TEXT NOT NULL, note TEXT NOT NULL, created TEXT NOT NULL,
    FOREIGN KEY(run_id, step) REFERENCES point(run_id, step)
);
CREATE TABLE IF NOT EXISTS journal (
    id TEXT PRIMARY KEY, run_id TEXT NOT NULL, step INTEGER NOT NULL, note TEXT NOT NULL,
    created TEXT NOT NULL, FOREIGN KEY(run_id, step) REFERENCES point(run_id, step)
);
CREATE TABLE IF NOT EXISTS review (
    id TEXT PRIMARY KEY, created TEXT NOT NULL, entries TEXT NOT NULL, seed INTEGER NOT NULL,
    decision TEXT, note TEXT NOT NULL DEFAULT '', revealed INTEGER NOT NULL DEFAULT 0,
    method TEXT, evaluation_details TEXT
);
CREATE TABLE IF NOT EXISTS session (
    id TEXT PRIMARY KEY, run_id TEXT NOT NULL REFERENCES run(id), started TEXT NOT NULL,
    ended TEXT, start_step INTEGER NOT NULL, end_step INTEGER, reason TEXT,
    environment TEXT NOT NULL
);
PRAGMA user_version = 1;
"""


class Library:
    def __init__(self, root):
        self.root = Path(root)
        self.root.mkdir(parents=True, exist_ok=True)
        self.database = self.root / "veranda.sqlite3"
        self.guard = threading.RLock()
        self.thread = None
        self.active = None
        self.closing = False
        with self.connect() as db:
            if db.execute("PRAGMA user_version").fetchone()[0] not in (0, 1):
                raise ValueError("この版では保存データを開けません。作成した版に切り替えてください。")
            db.executescript(SCHEMA)
            db.execute("UPDATE run SET state='stopped', reason='前回は途中で終了しました。保存済みの地点から再開できます。' WHERE state='running'")
            db.execute("""UPDATE session SET ended=?, reason='実行が中断されました。', end_step=COALESCE(
                       (SELECT MAX(step) FROM point WHERE point.run_id=session.run_id),0) WHERE ended IS NULL""", (now(),))

    @contextmanager
    def connect(self):
        db = sqlite3.connect(self.database, timeout=10)
        db.row_factory = sqlite3.Row
        db.execute("PRAGMA foreign_keys = ON")
        try:
            with db:
                yield db
        finally:
            db.close()

    def _run(self, db, run_id):
        row = db.execute("SELECT * FROM run WHERE id=?", (run_id,)).fetchone()
        if row is None:
            raise ValueError("指定した個体が見つかりません。")
        run = dict(row)
        for field in ("config", "data", "environment", "vocabulary"):
            run[field] = json.loads(run[field])
        return run

    def create(self, body, parent=None, parent_step=None):
        name = plain(body.get("name", ""), 50, "個体名").strip()
        with self.connect() as db:
            base = self._run(db, parent) if parent else None
            changes = body.get("config", {})
            if not isinstance(changes, dict):
                raise ValueError("実験条件の形式を確認してください。")
            cfg = settings((base["config"] if base else {}) | changes)
            raw = body.get("text", base["raw"] if base else STARTER.read_text(encoding="utf-8"))
            source = plain(body.get("source", base["data"]["source"] if base else
                                    ("持ち込みテキスト" if "text" in body else "窓辺の断片（キット同梱）")), 500, "出典")
            validation_raw = body.get("validation_text", base["validation_raw"] if base else None)
            validation_source = None
            if validation_raw is not None:
                previous_source = base["data"].get("validation_source") if base else None
                validation_source = plain(body.get("validation_source", previous_source or "持ち込み検証テキスト"), 500, "検証テキストの出典")
            train, validation, vocabulary, metadata = dataset(raw, source, cfg["context"], validation_raw, validation_source)
            parent_hash = None
            review_id = body.get("review_id") if base else None
            if base:
                parent_hash = self._point(db, parent, parent_step)["sha256"]
                if vocabulary != base["vocabulary"] or any(cfg[key] != base["config"][key] for key in ("width", "layers", "context", "heads")):
                    raise ValueError("子は親と同じモデル構造と文字語彙を使います。")
                if review_id:
                    review = self.review(review_id)
                    if not any(panel.get("run_id") == parent and panel.get("step") == parent_step
                               and panel["label"] == review["decision"] for panel in review["panels"]):
                        raise ValueError("選抜記録と親の観察点が一致しません。")
            run_id = uuid.uuid4().hex
            db.execute("""INSERT INTO run(id,name,created,state,config,data,parent,parent_step,parent_hash,parent_review,
                       raw,validation_raw,train,validation,vocabulary) VALUES(?,?,?,'ready',?,?,?,?,?,?,?,?,?,?,?)""",
                       (run_id, name, now(), json.dumps(cfg), json.dumps(metadata), parent, parent_step, parent_hash, review_id,
                        raw, validation_raw, train, validation, json.dumps(vocabulary, ensure_ascii=False)))
        return run_id

    def rename(self, run_id, name):
        name = plain(name, 50, "個体名").strip()
        with self.connect() as db:
            self._run(db, run_id)
            db.execute("UPDATE run SET name=? WHERE id=?", (name, run_id))

    def _point(self, db, run_id, step):
        row = db.execute("""SELECT run_id, step, created, metrics, output, sha256 FROM point
                         WHERE run_id=? AND step=?""", (run_id, step)).fetchone()
        if row is None:
            raise ValueError("指定した観察点が見つかりません。")
        item = dict(row)
        item["metrics"] = json.loads(item["metrics"])
        return item

    def point(self, run_id, step):
        with self.connect() as db:
            return self._point(db, run_id, step)

    def list(self):
        with self.connect() as db:
            return [dict(row) for row in db.execute("""SELECT run.id, name, run.created, state, parent, reason,
                json_extract(config,'$.steps') target, COALESCE(MAX(point.step),0) step, MAX(point.created) observed
                FROM run LEFT JOIN point ON run.id=point.run_id GROUP BY run.id ORDER BY run.created DESC""")]

    def detail(self, run_id):
        with self.connect() as db:
            run = self._run(db, run_id)
            for field in ("raw", "validation_raw", "validation", "train", "vocabulary"):
                del run[field]
            steps = db.execute("SELECT step FROM point WHERE run_id=? ORDER BY step", (run_id,)).fetchall()
            run["points"] = [self._point(db, run_id, row["step"]) for row in steps]
            run["journal"] = [dict(row) for row in db.execute("SELECT * FROM journal WHERE run_id=? ORDER BY created DESC", (run_id,))]
            run["sessions"] = [dict(row) | {"environment": json.loads(row["environment"])} for row in db.execute(
                "SELECT * FROM session WHERE run_id=? ORDER BY started", (run_id,))]
        with self.guard:
            if self.active and self.active["run_id"] == run_id:
                run["progress"] = self.active["step"]
        return run

    def duplicate(self, run_id, body):
        with self.connect() as db:
            run = self._run(db, run_id)
        return self.create({"text": run["raw"], "source": run["data"]["source"],
                            "validation_text": run["validation_raw"],
                            "validation_source": run["data"].get("validation_source"), **body,
                            "config": run["config"] | body.get("config", {})})

    def bookmark(self, body):
        run_id, step = body.get("run_id"), body.get("step")
        start, end = body.get("start"), body.get("end")
        note = plain(body.get("note", ""), 2000, "しおりのひとこと")
        with self.connect() as db:
            output = self._point(db, run_id, step)["output"]
            if type(start) is not int or type(end) is not int or not 0 <= start < end <= len(output):
                raise ValueError("生成文の一部分を選んでください。")
            excerpt = output[start:end]
            if excerpt != body.get("excerpt") or not excerpt.strip():
                raise ValueError("選んだ範囲を保存できません。生成文の中から選び直してください。")
            mark_id = uuid.uuid4().hex
            db.execute("INSERT INTO bookmark VALUES(?,?,?,?,?,?,?,?)",
                       (mark_id, run_id, step, start, end, excerpt, note, now()))
        return mark_id

    def bookmarks(self, run_id=None):
        with self.connect() as db:
            return [dict(row) | {"config": json.loads(row["config"])} for row in db.execute(
                """SELECT bookmark.*, run.name, run.config, point.output, point.sha256
                   FROM bookmark JOIN run ON run.id=bookmark.run_id
                   JOIN point ON point.run_id=bookmark.run_id AND point.step=bookmark.step
                   WHERE (? IS NULL OR bookmark.run_id=?) ORDER BY bookmark.created DESC""", (run_id, run_id))]

    def journal(self, body):
        note = plain(body.get("note", ""), 10_000, "日誌").strip()
        if not note:
            raise ValueError("日誌に観察を入力してください。")
        with self.connect() as db:
            run_id, step = body.get("run_id"), body.get("step")
            self._point(db, run_id, step)
            db.execute("INSERT INTO journal VALUES(?,?,?,?,?)", (uuid.uuid4().hex, run_id, step, note, now()))

    def export(self, run_id, include_text=False):
        run = self.detail(run_id)
        run["bookmarks"] = self.bookmarks(run_id)
        if not include_text:
            run["config"].pop("prompt", None)
            for point in run["points"]:
                del point["output"]
                point["metrics"].pop("generation", None)
            for mark in run["bookmarks"]:
                for key in ("output", "excerpt"):
                    del mark[key]
                mark["config"].pop("prompt", None)
        return {"schema": 1, "run": run}

    def compare(self, entries):
        if not isinstance(entries, list) or not 2 <= len(entries) <= 6 or any(
            not isinstance(item, dict) or not isinstance(item.get("run_id"), str)
            or type(item.get("step")) is not int for item in entries
        ):
            raise ValueError("観察点を2〜6つ選んでください。")
        with self.connect() as db:
            return [{"point": self._point(db, item["run_id"], item["step"]),
                     "run": self._run(db, item["run_id"])} for item in entries]

    def begin_review(self, entries):
        runs = self.compare(entries)
        if len({item["run_id"] for item in entries}) != len(entries):
            raise ValueError("異なる個体を2〜6つ選んでください。")
        first = runs[0]
        fields = ("prompt","generation_seed","temperature","top_k","length")
        if any(any(item["run"]["config"][field] != first["run"]["config"][field] for field in fields)
               for item in runs[1:]):
            raise ValueError("匿名選抜では入力・生成シード・生成設定をそろえてください。")
        seed = secrets.randbits(62)
        order = entries.copy()
        random.Random(seed).shuffle(order)
        review_id = uuid.uuid4().hex
        with self.connect() as db:
            db.execute("INSERT INTO review(id,created,entries,seed) VALUES(?,?,?,?)",
                       (review_id, now(), json.dumps(order), seed))
        return review_id

    def review(self, review_id, body=None):
        with self.connect() as db:
            row = db.execute("SELECT * FROM review WHERE id=?", (review_id,)).fetchone()
            if row is None:
                raise ValueError("匿名比較が見つかりません。")
            entries = json.loads(row["entries"])
            labels = [chr(65 + i) for i in range(len(entries))]
            record = dict(row)
            if body is not None:
                choice = body.get("decision")
                if record["revealed"] or choice not in [*labels, "同率", "選抜なし", "評価不能"]:
                    raise ValueError("選抜結果を確認してください。開票済みの記録は確定しています。")
                note = plain(body.get("note", ""), 10_000, "選抜理由").strip()
                if not note:
                    raise ValueError("選抜理由を記録してから開票してください。")
                method = body.get("method", "人間のみ")
                if method not in ("人間のみ", "人間とAIの対話", "AI単独"):
                    raise ValueError("評価方法を確認してください。")
                details = plain(body.get("evaluation_details", ""), 25_000, "評価方法の詳細").strip()
                if method != "人間のみ" and not details:
                    raise ValueError("AI を使った場合は、モデル名や提示内容など評価の条件を記録してください。")
                changed = db.execute("""UPDATE review SET decision=?, note=?, revealed=1, method=?,
                                     evaluation_details=? WHERE id=? AND revealed=0""",
                                     (choice, note, method, details, review_id))
                if changed.rowcount != 1:
                    raise ValueError("選抜結果は開票済みです。")
                record.update(decision=choice, note=note, revealed=1, method=method, evaluation_details=details)
            panels = []
            for label, item in zip(labels, entries):
                point = self._point(db, item["run_id"], item["step"])
                data = {"label": label, "output": point["output"]}
                if record["revealed"]:
                    data.update(run_id=item["run_id"], name=self._run(db, item["run_id"])["name"],
                                step=item["step"])
                panels.append(data)
            return {key: record[key] for key in ("id", "created", "decision", "note", "revealed", "method", "evaluation_details")} | {
                "panels": panels}

    def reviews(self):
        with self.connect() as db:
            return [dict(row) for row in db.execute(
                "SELECT id,created,decision,revealed FROM review ORDER BY created DESC")]

    def start(self, run_id, *, keep_running=True, owner=None):
        with self.guard:
            if self.closing:
                raise ValueError("アプリを終了しています。ベランダを開き直してください。")
            if self.active is not None:
                raise ValueError("別の学習が実行中です。終了するか停止してから開始してください。")
            with self.connect() as db:
                run = self._run(db, run_id)
                if run["state"] not in {"ready", "stopped", "failed"}:
                    raise ValueError("この個体はすでに学習を終えています。複製や育種で新しい実験を始められます。")
                db.execute("UPDATE run SET state='running', reason='' WHERE id=?", (run_id,))
            self.active = {"run_id": run_id, "step": 0, "cancel": threading.Event(),
                           "keep_running": keep_running, "owner": owner, "seen": time.monotonic()}
            self.thread = threading.Thread(target=self._work, args=(run, self.active), daemon=False)
            self.thread.start()

    def pulse(self, run_id, owner, leaving=False):
        with self.guard:
            job = self.active
            if job and job["run_id"] == run_id and job["owner"] == owner and not job["keep_running"]:
                job["seen"] = time.monotonic()
                if leaving:
                    job["cancel"].set()

    def stop(self, run_id):
        with self.guard:
            if self.active and self.active["run_id"] == run_id:
                self.active["cancel"].set()

    def wait(self):
        if self.thread:
            self.thread.join()

    def shutdown(self):
        with self.guard:
            self.closing = True
            if self.active:
                self.active["cancel"].set()
        self.wait()

    def _work(self, run, job):
        run_id, config = run["id"], run["config"]
        session = uuid.uuid4().hex
        started, stop_reason = time.monotonic(), ""
        env = {"kit": "0.1.0", "python": sys.version.split()[0], "os": platform.platform(),
               "cpu": platform.machine(), "processor": platform.processor(),
               "device": "cpu", "dtype": "float32", "threads": 1}
        outcome, final_step = "failed", 0
        reason = "学習を中断しました。保存済みの地点を確認してください。"
        try:
            from . import engine
            import safetensors
            manifest = Path(__file__).with_name("build.json")
            hashes = (json.loads(manifest.read_text(encoding="utf-8"))["source_sha256"] if manifest.is_file()
                      else {path.name: timer_digest(path.read_bytes())
                            for path in sorted(Path(__file__).parent.glob("*.py"))})
            env.update(torch=str(engine.torch.__version__), safetensors=safetensors.__version__, source_sha256=hashes)
            with self.connect() as db:
                last = db.execute("SELECT step, checkpoint, sha256 FROM point WHERE run_id=? ORDER BY step DESC LIMIT 1", (run_id,)).fetchone()
                inherited = db.execute("SELECT step, checkpoint, sha256 FROM point WHERE run_id=? AND step=?",
                                       (run["parent"], run["parent_step"])).fetchone() if run["parent"] else None
                final_step = last["step"] if last else 0
                job["step"] = final_step
                db.execute("INSERT INTO session(id,run_id,started,start_step,environment) VALUES(?,?,?,?,?)",
                           (session, run_id, now(), final_step, json.dumps(env)))
                db.execute("UPDATE run SET environment=? WHERE id=?", (json.dumps(env), run_id))
            payload = last or inherited
            if payload and (timer_digest(payload["checkpoint"]) != payload["sha256"] or
                            (not last and payload["sha256"] != run["parent_hash"])):
                raise ValueError("保存済みの重みを照合できません。元の記録とバックアップを確認してください。")

            def save_point(step, metrics, output, checkpoint):
                with self.connect() as db:
                    db.execute("INSERT INTO point VALUES(?,?,?,?,?,?,?)", (
                        run_id, step, now(), json.dumps(metrics), output, checkpoint, timer_digest(checkpoint)))

            def progress(step):
                with self.guard:
                    job["step"] = step

            def should_stop():
                nonlocal stop_reason
                if job["cancel"].is_set():
                    stop_reason = "停止しました。最後に保存した地点から再開できます。"
                elif not job["keep_running"] and time.monotonic() - job["seen"] > 30:
                    stop_reason = "ブラウザとの接続が切れたため停止しました。"
                elif time.monotonic() - started >= config["seconds"]:
                    stop_reason = "時間上限に達しました。完了した更新を保存しました。"
                return bool(stop_reason)

            final_step = engine.cultivate(run, (payload["step"], payload["checkpoint"]) if payload else None,
                                          bool(last), save_point=save_point, on_progress=progress, should_stop=should_stop)
            outcome = "complete" if final_step == config["steps"] else "stopped"
            reason = "設定した更新数に到達しました。" if outcome == "complete" else stop_reason
        except (ValueError, ImportError) as error:
            reason = str(error)
        except Exception:
            import traceback
            traceback.print_exc()
        finally:
            try:
                with self.connect() as db:
                    saved = db.execute("SELECT COALESCE(MAX(step),0) FROM point WHERE run_id=?", (run_id,)).fetchone()[0]
                    db.execute("UPDATE run SET state=?, reason=? WHERE id=?", (outcome, reason, run_id))
                    db.execute("UPDATE session SET ended=?, end_step=?, reason=? WHERE id=?", (now(), saved, reason, session))
            finally:
                with self.guard:
                    self.active = None
