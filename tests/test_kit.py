import json
import re
import threading
import unittest
from pathlib import Path
from tempfile import TemporaryDirectory
from urllib.error import HTTPError
from urllib.request import Request, urlopen

from veranda_kit.engine import cultivate, load
from veranda_kit.library import Library, STARTER
from veranda_kit.web import Server


class KitTests(unittest.TestCase):
    def setUp(self):
        self.temp = TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        self.library = Library(self.root)
        self.config = {"steps": 4, "observe_every": 2, "length": 12}

    def train(self, **body):
        run = self.library.create({"config": self.config, **body})
        self.library.start(run)
        self.library.wait()
        result = self.library.detail(run)
        self.assertEqual(result["state"], "complete", result["reason"])
        return result

    def test_continuous_and_interrupted_learning_match(self):
        run = self.library.create({"config": self.config})
        with self.library.connect() as db:
            record = self.library._run(db, run)
        complete, interrupted = {}, {}

        def run_training(output, restore=None, stop_after=None):
            def save_point(step, metrics, text, payload):
                output[step] = (metrics, text, payload)

            progress = [0]
            return cultivate(record, restore, restore is not None, save_point=save_point,
                             on_progress=lambda step: progress.__setitem__(0, step),
                             should_stop=lambda: stop_after == progress[0])

        self.assertEqual(run_training(complete), 4)
        self.assertEqual(run_training(interrupted, stop_after=1), 1)
        self.assertEqual(run_training(interrupted, restore=(1, interrupted[1][2])), 4)
        self.assertEqual(complete[4][:2], interrupted[4][:2])
        expected, actual = (load(cache[4][2]) for cache in (complete, interrupted))
        self.assertEqual(expected.keys(), actual.keys())
        self.assertTrue(all(expected[key].equal(actual[key]) for key in expected))

    def test_bookmark_survives_reopen_and_rename_with_unicode_offsets(self):
        run = self.train(name="窓辺")
        run_id = run["id"]
        point = run["points"][-1]
        # Fixed fixture models a Unicode output with duplicate excerpts.
        text = "雨𠮷のち雨𠮷"
        with self.library.connect() as db:
            db.execute("UPDATE point SET output=? WHERE run_id=? AND step=?", (text, run_id, point["step"]))
        body = {"run_id": run_id, "step": point["step"], "start": 4, "end": 6, "excerpt": "雨𠮷"}
        identifier = self.library.bookmark(body)
        with self.assertRaises(ValueError):
            self.library.bookmark(body | {"excerpt": "別の文"})
        self.library.rename(run_id, "新しい名前")
        reopened = Library(self.root)
        saved, = reopened.bookmarks()
        self.assertEqual((saved["id"], saved["excerpt"], saved["name"]), (identifier, "雨𠮷", "新しい名前"))
        self.assertEqual((saved["output"], saved["step"], saved["config"]), (text, point["step"], run["config"]))
        self.assertEqual(saved["sha256"], point["sha256"])
        self.assertEqual(reopened.detail(run_id)["journal"], [])
        private = reopened.export(run_id)["run"]
        self.assertNotIn("output", private["points"][-1])
        self.assertNotIn("excerpt", private["bookmarks"][0])
        self.assertEqual(reopened.export(run_id, True)["run"]["bookmarks"][0]["output"], text)

    def test_blind_review_and_child_keep_lineage(self):
        first, second = self.train(name="しそ"), self.train(name="はっか")
        entries = [{"run_id": run["id"], "step": 4} for run in (first, second)]
        review_id = self.library.begin_review(entries)
        blind = self.library.review(review_id)
        self.assertEqual(set(blind["panels"][0]), {"label", "output"})
        revealed = self.library.review(review_id, {"decision": "B", "note": "響きが気になった。"})
        selected = revealed["panels"][1]
        child_id = self.library.create({"review_id": review_id}, parent=selected["run_id"], parent_step=4)
        self.library.start(child_id)
        self.library.wait()
        child = self.library.detail(child_id)
        parent_point = self.library.point(selected["run_id"], 4)
        self.assertEqual(child["state"], "complete")
        self.assertEqual(child["parent_review"], review_id)
        self.assertEqual(child["parent_hash"], parent_point["sha256"])
        self.assertEqual(child["points"][0]["output"], parent_point["output"])
        self.assertNotEqual(child["points"][0]["sha256"], parent_point["sha256"])

    def test_invalid_datasets_do_not_create_an_experiment(self):
        with self.assertRaises(ValueError):
            self.library.create({"text": "短い"})
        with self.assertRaises(ValueError):
            self.library.create({"text": STARTER.read_text() + STARTER.read_text()})
        self.assertEqual(self.library.list(), [])

    def test_separate_validation_keeps_its_provenance_when_duplicated(self):
        run_id = self.library.create({"validation_text": "別の場所で朝の遠い音を聞いた。小さな皿の上に白い花が静かに落ちていた。",
                                      "validation_source": "検証用の短文"})
        data = self.library.detail(run_id)["data"]
        self.assertEqual(data["split"], "separate validation text")
        self.assertEqual(data["validation_source"], "検証用の短文")
        duplicate = self.library.duplicate(run_id, {})
        self.assertEqual(self.library.detail(duplicate)["data"], data)
        automatic = self.library.duplicate(run_id, {"validation_text": None})
        self.assertEqual(self.library.detail(automatic)["data"]["split"], "line boundary near 80%")

    def test_reading_observations_leaves_checkpoint_count_unchanged(self):
        run = self.train()
        points = self.library.detail(run["id"])["points"]
        self.library.list()
        self.library.bookmarks()
        self.library.rename(run["id"], "ふくろう")
        self.assertEqual(self.library.detail(run["id"])["points"], points)
        self.assertIsNone(self.library.active)

    def test_loopback_http_start_and_bookmark(self):
        try:
            server = Server(self.library)
        except PermissionError as error:
            self.skipTest(f"Loopback socket unavailable: {error}")
        self.addCleanup(server.server_close)
        thread = threading.Thread(target=server.serve_forever)
        thread.start()
        self.addCleanup(thread.join)
        self.addCleanup(server.shutdown)

        def request(path, body=None, *, authenticated=True, origin=None):
            headers = {"X-Veranda-Session": server.token} if authenticated else {}
            if body is not None:
                headers.update(Origin=origin or server.url, **{"Content-Type": "application/json"})
            data = json.dumps(body).encode() if body is not None else None
            with urlopen(Request(server.url + path, data, headers), timeout=5) as response:
                payload = response.read()
                return json.loads(payload) if response.headers.get_content_type() == "application/json" else payload

        page = request("/", authenticated=False)
        self.assertEqual(re.search(rb'content="([^"]+)"', page.split(b'veranda-session')[1])[1].decode(), server.token)
        self.assertIn(b"function enableBookmark", request("/app.js", authenticated=False))
        with self.assertRaises(HTTPError) as denied:
            request("/api/home", authenticated=False)
        self.assertEqual(denied.exception.code, 403)
        with self.assertRaises(HTTPError) as denied:
            request("/api/runs", {}, origin="http://localhost")
        self.assertEqual(denied.exception.code, 403)
        run_id = request("/api/runs", {"config": self.config})["id"]
        request(f"/api/runs/{run_id}/start", {"owner": "f" * 36})
        self.library.wait()
        run = request(f"/api/runs/{run_id}")
        self.assertEqual(run["state"], "complete", run["reason"])
        point = run["points"][-1]
        start = next(i for i, char in enumerate(point["output"]) if char.strip())
        request("/api/bookmark", {"run_id": run_id, "step": point["step"], "start": start,
                                  "end": start + 1, "excerpt": point["output"][start]})
        marks = request("/api/home")["bookmarks"]
        self.assertEqual(marks[0]["output"], point["output"])
