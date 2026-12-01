# 収録ファイルと移植元

## ソースの収録範囲

既存の独立 Kit に以下を追加し、ルート README にブラウザ版の入口を置く。Kit の元コミット・Python 履歴は保持する。

- `browser/src/`、Cargo 2ファイル、`web/checkpoint.js`、`web/worker.js` は作業中のブラウザ PoC の同名ファイルから採用。PoC 自体は独立した Git コミットを持たなかったため、移植元の位置と祖先となる既存 Kit のコミットを [素材台帳](ASSET_RIGHTS.md) に記録した。Wasm を独立したディレクトリで再ビルドし、旧チェックポイント対応エンジンのバイナリと照合した。
- `web/stage2/` から `web/stage5/` は PoC の UI・保存基盤。初版の変更に合わせて必要部分を調整した。Worker の数値検証専用命令はビルド時に切り離す。
- `web/release/`、初版文書、`tools/build.py`・`tools/package.py`、`tests/release_probe.py` は今回の初版候補用。ブラウザ試験の接続処理は PoC の `tools/file_probe.py` を縮小して再利用した。
- 合成テキスト生成器、短編、背景画像、告知の移植元とハッシュは [素材台帳](ASSET_RIGHTS.md) と [第三者告知](../THIRD_PARTY_NOTICES.md) に記載。

収録するソースファイル一覧（Kit ルートからの相対パス）。

```text
browser/.gitignore
browser/Cargo.lock
browser/Cargo.toml
browser/README.md
browser/THIRD_PARTY_NOTICES.md
browser/docs/ACCEPTANCE.md
browser/docs/ASSET_RIGHTS.md
browser/docs/CHRISTMAS_RELEASE_CHECKLIST.md
browser/docs/CONTENTS.md
browser/docs/FREE_RESEARCH_NOTEBOOK.md
browser/docs/RELEASE_STATUS.md
browser/docs/START_HERE.md
browser/notices/rust-1.88.0/COPYRIGHT-library.html
browser/notices/rust-1.88.0/licenses/Apache-2.0.txt
browser/notices/rust-1.88.0/licenses/BSD-2-Clause.txt
browser/notices/rust-1.88.0/licenses/CC-BY-SA-4.0.txt
browser/notices/rust-1.88.0/licenses/GCC-exception-3.1.txt
browser/notices/rust-1.88.0/licenses/GPL-2.0-only.txt
browser/notices/rust-1.88.0/licenses/GPL-3.0-or-later.txt
browser/notices/rust-1.88.0/licenses/ISC.txt
browser/notices/rust-1.88.0/licenses/LLVM-exception.txt
browser/notices/rust-1.88.0/licenses/MIT.txt
browser/notices/rust-1.88.0/licenses/NCSA.txt
browser/notices/rust-1.88.0/licenses/OFL-1.1.txt
browser/notices/rust-1.88.0/licenses/Unicode-3.0.txt
browser/src/lib.rs
browser/src/ops.rs
browser/tests/browser_session.py
browser/tests/release_probe.py
browser/tests/results/chrome-compare-rc2.json
browser/tests/results/chrome-compare-rc4.json
browser/tests/results/chrome-pages-rc3.json
browser/tests/results/chrome-pages-rc6.json
browser/tests/results/chrome-pages-rc7.json
browser/tests/results/chrome-pots-rc2.json
browser/tests/results/chrome-pots-rc4.json
browser/tests/results/chrome-rc1.json
browser/tests/results/chrome-rc2.json
browser/tests/results/chrome-rc4.json
browser/tests/results/chrome-rc5.json
browser/tests/results/chrome-rc6.json
browser/tests/results/chrome-rc7.json
browser/tests/results/edge-compare-rc2.json
browser/tests/results/edge-compare-rc4.json
browser/tests/results/edge-pages-rc3.json
browser/tests/results/edge-pages-rc6.json
browser/tests/results/edge-pages-rc7.json
browser/tests/results/edge-pots-rc2.json
browser/tests/results/edge-pots-rc4.json
browser/tests/results/edge-rc1.json
browser/tests/results/edge-rc2.json
browser/tests/results/edge-rc4.json
browser/tests/results/edge-rc5.json
browser/tests/results/edge-rc6.json
browser/tests/results/edge-rc7.json
browser/tools/build.py
browser/tools/package.py
browser/tools/synthetic.py
browser/web/checkpoint.js
browser/web/release/growing.html
browser/web/release/guide.html
browser/web/release/share.html
browser/web/release/share.js
browser/web/release/style.css
browser/web/release/text.html
browser/web/release/text.js
browser/web/stage2/app.js
browser/web/stage2/backup.js
browser/web/stage2/engine.js
browser/web/stage2/storage.js
browser/web/stage3/body.html
browser/web/stage3/records.js
browser/web/stage3/style.css
browser/web/stage3/veranda.webp
browser/web/stage3/view.js
browser/web/stage4/body.html
browser/web/stage4/initialize.worker.js
browser/web/stage4/records.js
browser/web/stage4/style.css
browser/web/stage4/view.js
browser/web/stage5/home.html
browser/web/stage5/manage.html
browser/web/stage5/pots.js
browser/web/stage5/style.css
browser/web/stage5/view.js
browser/web/starter.txt
browser/web/worker.js
```

## v1.0.0 のブラウザ配布 ZIP の収録範囲

配布 ZIP の一覧。アプリ本体は `index.html`。利用者の学習・実験データ、旧研究の Git 履歴・学習済み重み・学習原本・実験記録、開発用フィクスチャ、Python 実行ファイルとライブラリは収録しない。GitHub のソースには独立 Kit の Git 履歴と Python 参照実装を含める。

```text
LICENSE
PROVENANCE.md
SHA256SUMS.txt
START_HERE.md
THIRD_PARTY_NOTICES.md
browser/THIRD_PARTY_NOTICES.md
browser/docs/ACCEPTANCE.md
browser/docs/ASSET_RIGHTS.md
browser/docs/FREE_RESEARCH_NOTEBOOK.md
browser/docs/RELEASE_STATUS.md
browser/notices/rust-1.88.0/COPYRIGHT-library.html
browser/notices/rust-1.88.0/licenses/Apache-2.0.txt
browser/notices/rust-1.88.0/licenses/BSD-2-Clause.txt
browser/notices/rust-1.88.0/licenses/CC-BY-SA-4.0.txt
browser/notices/rust-1.88.0/licenses/GCC-exception-3.1.txt
browser/notices/rust-1.88.0/licenses/GPL-2.0-only.txt
browser/notices/rust-1.88.0/licenses/GPL-3.0-or-later.txt
browser/notices/rust-1.88.0/licenses/ISC.txt
browser/notices/rust-1.88.0/licenses/LLVM-exception.txt
browser/notices/rust-1.88.0/licenses/MIT.txt
browser/notices/rust-1.88.0/licenses/NCSA.txt
browser/notices/rust-1.88.0/licenses/OFL-1.1.txt
browser/notices/rust-1.88.0/licenses/Unicode-3.0.txt
index.html
```

ZIP 内の `SHA256SUMS.txt` は各ファイルのハッシュを示す。ZIP 外の `.zip.sha256` は ZIP 自体のハッシュを検証できる。
