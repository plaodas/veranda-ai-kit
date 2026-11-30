"""Build a local standalone browser release candidate from repository files."""

import argparse
import base64
import hashlib
import json
from pathlib import Path

from synthetic import synthetic_text


ROOT = Path(__file__).resolve().parents[1]
WEB = ROOT / "web"


def digest(content):
    return "sha256-" + base64.b64encode(hashlib.sha256(content.encode("utf-8")).digest()).decode("ascii")


def read(path):
    return path.read_text(encoding="utf-8")


def runtime_worker(source, initialization):
    # Strip the numerical test entry points. Hash the unchanged reference before stripping them.
    start, tests = source.split("function measures(", 1)
    _, runtime = tests.split("function publish(", 1)
    runtime, tests = runtime.split('            case "reference-initial":', 1)
    _, end = tests.split("            default:", 1)
    return start + "function publish(" + runtime + initialization + "            default:" + end


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--wasm", type=Path,
                        default=ROOT / "target/wasm32-unknown-unknown/release/veranda_seed_poc.wasm")
    parser.add_argument("--output", type=Path, default=ROOT / "dist/rc.6/index.html")
    args = parser.parse_args()
    wasm = args.wasm.read_bytes()
    checkpoint = read(WEB / "checkpoint.js")
    reference = read(WEB / "worker.js")
    stage4, release = WEB / "stage4", WEB / "release"
    worker = runtime_worker(reference, read(stage4 / "initialize.worker.js"))
    assets = {
        "build": "1.0.0-rc.6", "comparison": True, "potManagement": True,
        "implementation": hashlib.sha256(wasm + (checkpoint + "\n" + reference).encode()).hexdigest(),
        "wasm": base64.b64encode(wasm).decode("ascii"), "worker": checkpoint + "\n" + worker,
        "notebook": read(ROOT / "docs/FREE_RESEARCH_NOTEBOOK.md"),
        "profiles": {
            "short": {"source": read(WEB / "starter.txt"), "context": 24, "batch": 8, "target": 50,
                      "data": {"origin": "Veranda AI Kit web/starter.txt", "license": "CC0-1.0"}},
            "long": {"source": synthetic_text(), "context": 64, "batch": 8, "target": 5000,
                     "data": {"origin": "tools/synthetic.py", "license": "CC0-1.0"}},
        },
    }
    javascript = ("stage2/storage.js", "release/text.js", "stage2/engine.js", "stage2/backup.js",
                  "stage4/records.js", "stage4/view.js", "stage5/pots.js", "stage5/view.js",
                  "release/share.js", "stage3/records.js", "stage3/view.js", "stage2/app.js")
    encoded_assets = json.dumps(assets, ensure_ascii=True, separators=(",", ":")).replace("<", r"\u003c")
    script = "const ASSETS = " + encoded_assets + ";\n" + "\n".join([checkpoint, *(read(WEB / f) for f in javascript)])
    style = "\n".join(read(WEB / section / "style.css") for section in ("stage3", "stage4", "stage5", "release"))
    image = base64.b64encode((WEB / "stage3/veranda.webp").read_bytes()).decode("ascii")
    style = style.replace("%%VERANDA_IMAGE%%", "data:image/webp;base64," + image)
    body = read(WEB / "stage3/body.html")
    fragments = {
        "COMPARISON_NAV": '<a href="#compare" data-nav="compare">比較・選抜</a>',
        "COMPARISON_PAGES": read(stage4 / "body.html"),
        "MODEL_SEED_FIELD": ('<label for="model-seed">初期化シード（空欄は個体ごとに自動設定）</label>'
                             '<input id="model-seed" type="number" min="1" max="4294967295" step="1" inputmode="numeric">'),
        "BACKUP_PRIVACY": '<p>全体のバックアップには開票前の候補対応も含まれます。</p>',
        "ARCHIVED_SHELF": read(WEB / "stage5/home.html"),
        "POT_MANAGEMENT": read(WEB / "stage5/manage.html"),
        "LOCAL_TEXT_FIELD": read(release / "text.html"),
        "RELEASE_GUIDE": read(release / "guide.html"),
        "GROWING_EXPLAINED": read(release / "growing.html"),
        "RESEARCH_SHARE": read(release / "share.html"),
    }
    fragments["RELEASE_CANDIDATE"] = (
        '<aside class="release-candidate" aria-label="配布状況">'
        '<strong>正式公開前のリリース候補</strong> '
        f'<span>{assets["build"]} · 受入試験用</span></aside>'
    )
    for key, value in fragments.items():
        marker = f"<!-- {key} -->"
        if body.count(marker) != 1:
            raise ValueError(f"Expected exactly one template marker {marker}")
        body = body.replace(marker, value)
    policy = ("default-src 'none'; connect-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'; "
              f"style-src '{digest(style)}'; script-src '{digest(script)}' 'wasm-unsafe-eval'; "
              "img-src data:; worker-src blob:;")
    license_text = read(ROOT.parent / 'LICENSE')
    html = ('<!doctype html>\n' + f'<!-- License for the program and original illustration HTML/CSS\n{license_text}-->\n'
            '<html lang="ja"><head><meta charset="utf-8">\n'
            '<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">\n'
            f'<meta http-equiv="Content-Security-Policy" content="{policy}">\n'
            '<meta name="referrer" content="no-referrer">\n'
            '<title>ベランダ · Veranda AI Kit</title>\n'
            f"<style>{style}</style></head>\n<body>\n{body}<script>{script}</script>\n</body></html>\n")
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_bytes(html.encode("utf-8"))
    print(args.output, hashlib.sha256(html.encode()).hexdigest())


if __name__ == "__main__":
    main()
