# Veranda AI Kit ブラウザ版

ヨハケン研究キット No.000。ブラウザ版を初版の主たる配布対象とする。既存の Python 版は研究用の参照実装として同じ独立 Git 履歴に保持する。

**1.0.0-rc.4 は正式公開前のリリース候補です。** 受入試験用に固定した候補です。学習は端末の CPU・Wasm・Worker で行う。HTML の取得後の栽培・観察・記録には、Python の導入や外部サービスは不要。配布先の設置時にスクリプトや CSS を書き換えると CSP のハッシュが一致しなくなるので、候補の HTML をそのまま使用する。

- [操作・実機と第三者の受入表](docs/ACCEPTANCE.md)
- [空欄の自由研究帳](docs/FREE_RESEARCH_NOTEBOOK.md)
- [保存・実装範囲・既知事象](docs/RELEASE_STATUS.md)
- [素材別の来歴と公開条件](docs/ASSET_RIGHTS.md) · [第三者告知](THIRD_PARTY_NOTICES.md)
- [収録ファイルと移植元](docs/CONTENTS.md)

## ビルド

Rust 1.88.0 とその `wasm32-unknown-unknown` ターゲット、Python 3 を使う。キットの Python ランタイムや元の研究リポジトリは候補のビルドに使わない。

```sh
cd browser
rustup target add wasm32-unknown-unknown --toolchain 1.88.0
cargo +1.88.0 build --locked --offline --release --target wasm32-unknown-unknown
python3 tools/build.py
python3 tools/package.py
```

`dist/rc.4/index.html` は本体。レビュー ZIP と SHA-256 は同じ `dist/` に生成される。Windows の Chromium 系ブラウザを使う開発者試験には `websocket-client==1.9.0` を別途導入する。

```sh
python3 tests/release_probe.py <ブラウザの実行ファイル> dist/rc.4/index.html dist/rc-test.json
```

旧版の移行も試す場合は、試験用の別ディレクトリに確認対象の `stage5.html` と候補の `index.html` を並べ、`--legacy <stage5.html>` を付ける。


## 候補の開発者試験

候補 HTML の SHA-256 は `efa94441c377e8c564fab335a7149fa6d3ef6505709665cd280c3ff87e2ba797`。開発者の自動試験と端末の受入状況は [公開チェック表](docs/CHRISTMAS_RELEASE_CHECKLIST.md) に記録する。RC.4 の実配信、Android・iOS 実機受入、初見第三者の試験は未実施。RC.3 の Android 受入完了報告は版を分けて記録している。[Chrome の結果](tests/results/chrome-rc1.json) · [Edge の結果](tests/results/edge-rc1.json)
