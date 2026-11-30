"""Run the release candidate with local files and an isolated Chromium profile."""

import argparse
from functools import partial
from hashlib import sha256
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import json
from pathlib import Path
from tempfile import TemporaryDirectory
from threading import Thread

from browser_session import browser_page, wait_for


def choose_file(command, selector, path):
    dom = command("DOM.getDocument")
    node = command("DOM.querySelector", {"nodeId": dom["root"]["nodeId"], "selector": selector})
    command("DOM.setFileInputFiles", {"nodeId": node["nodeId"], "files": [str(path)]})


def view(js, path, selector):
    js(f"""
        location.hash = {json.dumps(path)};
        await until(() => document.querySelector({json.dumps(selector)})?.checkVisibility() && !busy);
    """)


def check_first_visit(browser, origin, candidate, root):
    with browser_page(browser, "about:blank", root) as (command, js):
        command("Emulation.setDeviceMetricsOverride", {
            "width": 320, "height": 844, "deviceScaleFactor": 1, "mobile": True,
        })
        command("Emulation.setTouchEmulationEnabled", {"enabled": True})
        command("Page.navigate", {"url": origin + "/" + candidate.name})

        def tap(selector):
            point = js(f"""
                const button = document.querySelector({json.dumps(selector)});
                await until(() => button.checkVisibility() && !button.disabled);
                button.scrollIntoView({{block: "center"}});
                const bounds = button.getBoundingClientRect();
                if (bounds.height < 44 || document.documentElement.scrollWidth > innerWidth) {{
                    throw new Error("The control does not fit at 320 CSS px.");
                }}
                return {{x: bounds.x + bounds.width / 2, y: bounds.y + bounds.height / 2}};
            """)
            command("Input.dispatchTouchEvent", {"type": "touchStart", "touchPoints": [point]})
            command("Input.dispatchTouchEvent", {"type": "touchEnd", "touchPoints": []})

        js("await until(() => control('refresh')?.disabled === false && !busy);")
        assert js("return (await listIndividuals(db)).length === 0 && !training && !activeEngine;")
        tap("#new-link")
        js("await until(() => control('sowing-hint').checkVisibility() && !busy);")
        tap("#new [data-first-steps-toggle]")
        js("await until(() => control('sowing-hint').hidden);")
        command("Page.reload")
        js("await until(() => !control('sow').disabled && !busy);")
        assert js("""
            return location.hash === '#new' && control('sowing-hint').hidden &&
                control('new').querySelector('[data-first-steps-toggle]').getAttribute('aria-expanded') === 'false';
        """)
        tap("#new [data-first-steps-toggle]")
        js("await until(() => control('sowing-hint').checkVisibility());")
        tap("#sow")
        js("await until(() => control('cultivation-hint').checkVisibility() && current && !busy);")
        assert js("""
            return current.individual.latestStep === 0 && current.observations.length === 0 &&
                !training && !activeEngine && control('observation-hint').textContent.includes('学習前');
        """)
        tap("#details [data-first-steps-toggle]")
        js("await until(() => control('cultivation-hint').hidden && control('observation-hint').hidden);")
        tap("#details [data-first-steps-toggle]")
        tap("#train")
        js("await until(() => current.individual.latestStep === 10 && !busy);")
        assert js("""
            return !training && !activeEngine && current.observations.length === 0 &&
                control('observation-hint').checkVisibility() &&
                control('observation-hint').textContent.includes('いまの学習状態');
        """)
        tap("#observe")
        js("await until(() => control('observation-text')?.value && !busy);")
        assert js("""
            return current.observations.length === 1 && current.observations[0].step === 10 &&
                control('observation-hint').textContent.includes('日誌');
        """)
        tap('#details > a[href="#home"]')
        js("await until(() => !control('home').hidden && !busy);")
        before = js("return canonicalJSON(await readArchive(db));")
        tap("#first-visit")
        js("await until(() => !control('growing').hidden && !busy);")
        assert js("""
            return control('growing').querySelector('h1').textContent === '人工知能を育てるということ' &&
                !training && !activeEngine;
        """)
        assert js("return canonicalJSON(await readArchive(db));") == before
        tap('#growing a[href="#home"]')
        js("await until(() => !control('home').hidden && !busy);")


def check(browser, origin, root, candidate, legacy):
    with TemporaryDirectory(ignore_cleanup_errors=True) as first_visit:
        check_first_visit(browser, origin, candidate, Path(first_visit))
    downloads = root / "files"
    downloads.mkdir()
    fixture = root / "素材.txt"
    raw = ("\ufeff潮の便りを聴きながら灯台へ歩く。明け方の雲は細長く、静かな波が途切れずに届く。\r\n"
           "原文だけに残す札<local-probe-2026>を木箱に入れた。雨が上がっても窓は曇っていた。\r\n\r\n"
           "帰り道で、小さな白い石を拾った。手のひらで温めると輪郭がよく分かった。\r\n"
           "別の日の観察。風が強い朝には草の揺れ方が変わる。\r\n").encode()
    fixture.write_bytes(raw)
    invalid = root / "invalid.txt"
    invalid.write_bytes(b"\xff\xfe\x00")
    short = root / "short.txt"
    short.write_text("潮\n風", encoding="utf-8")
    requests = []

    def observe(event):
        if event.get("method") == "Network.requestWillBeSent":
            request = event["params"]["request"]
            if request["url"].startswith(("https:", "http:")):
                requests.append((request["method"], request["url"], event["params"].get("type")))

    with browser_page(browser, "about:blank", root, on_event=observe) as (command, js):
        command("Network.enable")
        command("Emulation.setDeviceMetricsOverride", {
            "width": 390, "height": 844, "deviceScaleFactor": 1, "mobile": True,
        })
        command("Browser.setDownloadBehavior", {"behavior": "allow", "downloadPath": str(downloads)})
        legacy_url = origin + "/" + legacy.name if legacy else None
        previous = 0
        vintage = []
        if legacy_url:
            command("Page.navigate", {"url": legacy_url})
            js("""
                await until(() => control('refresh')?.disabled === false);
                location.hash = '#new';
                await until(() => control('sow')?.checkVisibility() && !control('sow').disabled);
                control('name').value = '旧版の鉢';
                control('profile').value = 'long';
                control('sow').click();
                await until(() => control('individual-heading')?.textContent === '旧版の鉢' && !busy);
                control('observe').click();
                await until(() => control('observation-text')?.value && !busy);
            """)
            vintage = js("""
                const first = await (await makeBackup(await readArchive(db))).text();
                const point = current.observations[0];
                await breedIndividual(db, {individualId: selected, observationId: point.id, name: '旧版の子の鉢'});
                const second = await (await makeBackup(await readArchive(db))).text();
                return [first, second];
            """)
            previous = 2
        url = origin + "/" + candidate.name
        command("Page.navigate", {"url": url})
        js("await until(() => control('refresh')?.disabled === false && ASSETS.build === '1.0.0-rc.7');")
        assert js("return (await listIndividuals(db)).length;") == previous
        for version, saved_json in enumerate(vintage, 1):
            assert js(f"""
                const raw = JSON.parse({json.dumps(saved_json)});
                return raw.version === {version} && (await decodeBackup(raw)).individuals.length === {version};
            """)
        view(js, "#guide", "#notebook-download")
        assert js("""
            const before = canonicalJSON(await readArchive(db));
            control('guide').querySelector('a[href="#growing"]').click();
            await until(() => !control('growing').hidden && !busy);
            return control('growing').querySelector('h1').textContent === '人工知能を育てるということ' &&
                control('growing').querySelectorAll('h2').length === 5 &&
                !training && !activeEngine && canonicalJSON(await readArchive(db)) === before;
        """)
        for width in (320, 390):
            command("Emulation.setDeviceMetricsOverride", {
                "width": width, "height": 844, "deviceScaleFactor": 1, "mobile": True,
            })
            assert js("""
                const cards = [...control('growing').querySelectorAll('.growing-step')];
                return cards.length === 5 && document.documentElement.scrollWidth <= innerWidth &&
                    cards.every(card => {
                        const art = card.querySelector('.growing-art');
                        return art?.getAttribute('aria-hidden') === 'true' && art.checkVisibility() &&
                            art.getBoundingClientRect().right < card.querySelector('h2').getBoundingClientRect().left;
                    });
            """), width
        view(js, "#guide", "#notebook-download")
        assert js("return control('notebook-preview').textContent.includes('## 自由欄');")
        js("control('notebook-download').click();")
        notebook = wait_for(lambda: next(downloads.glob("*.md"), None))
        assert "## 自由欄" in notebook.read_text(encoding="utf-8")
        view(js, "#new", "#create")
        js("control('local-text-settings').open = true;")
        choose_file(command, "#training-text", invalid)
        js("await until(() => control('text-status').textContent.includes('UTF-8として読み取れません'));")
        choose_file(command, "#training-text", short)
        js("await until(() => control('text-status').textContent.includes('短すぎます'));")
        choose_file(command, "#training-text", fixture)
        js("await until(() => !control('text-preview').hidden);")
        assert js(r"""
            return !control('text-preview').textContent.includes('\r') &&
                control('text-preview').textContent.includes('<local-probe-2026>') &&
                !control('text-preview').querySelector('*');
        """)
        js("""
            control('name').value = '持ち込みの鉢';
            control('text-origin').value = '出典の非公開試験値';
            control('text-rights').value = '利用条件の試験値';
            control('model-seed').value = '42';
            control('sow').click();
            await until(() => control('individual-heading').textContent === '持ち込みの鉢' && !busy);
            control('observe').click();
            await until(() => control('observation-text')?.value && !busy);
            control('train').click();
            await until(() => control('save-position').textContent.includes('保存済み 10 更新') && !busy);
            control('observe').click();
            await until(() => control('observation-point')?.options.length === 2 && !busy);
            control('journal-note').value = '共有を任意にする日誌';
            control('save-journal').click();
            await until(() => control('journal').querySelector('.journal-entry') && !busy);
        """)
        saved = js("""
            const saved = await readIndividual(db, selected);
            return {id: selected, text: saved.individual.conditions.data.rawText, inputHash: saved.individual.conditions.data.rawSha256,
                source: saved.latest.checkpoint.source};
        """)
        assert saved["inputHash"] == sha256(raw).hexdigest() and saved["text"].encode() == raw
        assert not saved["source"].startswith("\ufeff") and "\r" not in saved["source"]

        view(js, "#share/" + saved["id"], "#research-form")
        js("control('prepare-research').click(); await until(() => !control('research-preview').hidden);")
        preview = js("return control('research-preview').textContent;")
        default_report = json.loads(preview)
        assert set(default_report) == {"kind", "version", "formatBuild", "conditions", "training"}
        assert saved["inputHash"] in preview and "出典の非公開試験値" not in preview and "local-probe-2026" not in preview
        assert not list(downloads.glob("*.json"))
        js("""
            for (const field of control('research-form').querySelectorAll('input[name=fields]')) {
                if (!field.checked) field.click();
            }
            if (!control('research-download').hidden) throw new Error('Stale preview is downloadable.');
            control('prepare-research').click();
            await until(() => !control('research-preview').hidden);
        """)
        expanded = js("return control('research-preview').textContent;")
        assert all(marker in expanded for marker in ("出典の非公開試験値", "共有を任意にする日誌", saved["id"]))
        assert "local-probe-2026" not in expanded and '"buffers"' not in expanded
        js("control('research-download').click();")
        shared = wait_for(lambda: next(downloads.glob("veranda-research-record*.json"), None))
        assert shared.read_bytes() == expanded.encode()

        run = "#run/" + saved["id"]
        view(js, run, "#individual-heading")
        backup = js("""
            const row = await readArchive(db);
            const data = JSON.parse(await (await makeBackup(row)).text());
            if (data.version !== 3) return false;
            const validated = await decodeBackup(data);
            const invalid = structuredClone(row);
            invalid.individuals.find(item => item.id === selected).conditions.data.rawText += '!';
            let rejected = false;
            try { await decodeBackup(JSON.parse(await (await makeBackup(invalid)).text())); }
            catch (error) { rejected = error.message.includes('原文と SHA-256'); }
            const child = await breedIndividual(db, {individualId: selected,
                observationId: current.observations[0].id, name: '持ち込みからの子'});
            const childBackup = JSON.parse(await (await makeBackup(await readArchive(db, child.id))).text());
            return rejected && Boolean((await decodeBackup(childBackup)).individuals.find(i => i.id === child.id)) &&
                canonicalJSON(row) === canonicalJSON(validated);
        """)
        assert backup
        view(js, "#backup", "#backup")
        js("control('export-all').click(); await until(() => !control('backup-link').hidden); control('backup-link').click();")
        bundle = wait_for(lambda: next(downloads.glob("veranda-library-*.json"), None))
        js("db.close();")
        command("Storage.clearDataForOrigin", {"origin": origin, "storageTypes": "indexeddb"})
        command("Page.reload")
        js("await until(() => control('import')?.disabled === false);")
        choose_file(command, "#import", bundle)
        js("await until(() => control('status').textContent.includes('ファイルを検証し、') && !busy);")
        view(js, run, "#individual-heading")
        command("Network.emulateNetworkConditions", {
            "offline": True, "latency": 0, "downloadThroughput": -1, "uploadThroughput": -1,
        })
        js("""
            control('train').click();
            await until(() => control('save-position').textContent.includes('保存済み 20 更新') && !busy);
        """)
        assert js("""
            const parent = current.individual;
            const point = current.observations.find(item => item.step === 10);
            const original = canonicalJSON(await readIndividual(db, parent.id));
            const child = await breedIndividual(db, {
                individualId: parent.id, observationId: point.id, name: '来歴試験の子'
            });
            location.hash = '#run/' + child.id;
            await until(() => control('individual-heading').textContent === child.name && !busy);
            const label = control('individual-lineage');
            if (label.hidden || !label.textContent.includes('第2世代') ||
                !label.textContent.includes(parent.name) || !label.textContent.includes('10更新時点') ||
                label.querySelector('a').getAttribute('href') !== '#run/' + parent.id + '/' + point.id) return false;
            control('observe').click();
            await until(() => current.observations.length === 1 && !busy);
            const childPoint = current.observations[0];
            const grandchild = await breedIndividual(db, {
                individualId: child.id, observationId: childPoint.id, name: '来歴試験の孫'
            });
            location.hash = '#run/' + grandchild.id;
            await until(() => control('individual-heading').textContent === grandchild.name && !busy);
            if (!label.textContent.includes('第3世代') || !label.textContent.includes(child.name) ||
                !label.textContent.includes('0更新時点')) return false;
            const review = await createReview(db, [{individualId: parent.id, observationId: point.id},
                {individualId: child.id, observationId: childPoint.id}]);
            location.hash = '#review/' + review;
            await until(() => !control('review').hidden && !busy);
            const markup = control('main').innerHTML;
            return label.hidden && !label.innerHTML && !markup.includes(parent.name) && !markup.includes(child.name) &&
                !markup.includes(parent.id) && !markup.includes(child.id) && !markup.includes(point.id) &&
                canonicalJSON(await readIndividual(db, parent.id)) === original;
        """)
        for method, address, kind in requests:
            assert method == "GET" and address in (legacy_url, url) and kind == "Document", requests
        return {"browser": command("Browser.getVersion")["product"], "sha256": sha256(candidate.read_bytes()).hexdigest(),
                "previousLibraryPreserved": bool(legacy), "legacyBackupVersions": list(range(1, len(vintage) + 1)),
                "utf8Preview": True, "backupV3Restored": True,
                "resumedAt": 20, "resumeWithOfflineEmulation": True,
                "firstVisitTouchFlowAt320Px": True, "hintsAndPreferenceVerified": True,
                "explanationIsReadOnly": True, "illustrationsFitAt320And390Px": True,
                "parentAndGenerationVisible": True, "anonymousLineageHidden": True,
                "sharedBytesMatchPreview": True, "documentOnlyHttpRequests": len(requests)}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("browser", type=Path)
    parser.add_argument("candidate", type=Path)
    parser.add_argument("output", type=Path)
    parser.add_argument("--legacy", type=Path)
    args = parser.parse_args()
    if args.legacy and args.legacy.parent != args.candidate.parent:
        parser.error("The legacy HTML must be alongside the candidate.")
    handler = partial(SimpleHTTPRequestHandler, directory=args.candidate.parent)
    with TemporaryDirectory(ignore_cleanup_errors=True) as temp, ThreadingHTTPServer(("127.0.0.1", 0), handler) as server:
        thread = Thread(target=server.serve_forever, daemon=True)
        thread.start()
        try:
            result = check(args.browser, f"http://127.0.0.1:{server.server_port}", Path(temp), args.candidate, args.legacy)
        finally:
            server.shutdown()
            thread.join()
    args.output.write_bytes((json.dumps(result, indent=2) + "\n").encode("utf-8"))
    print(result)


if __name__ == "__main__":
    main()
