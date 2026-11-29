# ヨハケン研究キット No.000 · Veranda AI

人工知能の栽培と育種。家庭用 PC の CPU で小さな文字モデルを初期化し、学習、観察、比較、選抜、追加学習を行う個人実験用キットです。

## ブラウザ版

初版の主たる配布対象です。ベランダ、学習テキストの取り込み、観察・選抜・育種をブラウザで使います。公開承認前の候補と試験手順は [ブラウザ版の案内](browser/README.md) にあります。

## Python 参照版の起動

現在は Python のソース配布版です。確認済みの環境は Linux x86_64、CPython 3.12 と CPU 版 PyTorch。プロジェクトのルートで実行します。

```sh
python3.12 -m venv .venv
.venv/bin/python -m pip install --require-hashes -r locks/linux-x86_64-cp312.lock
.venv/bin/python -m veranda_kit
```

初回の依存取得にはネットワークを使います。以後の起動と実験はオフラインで完結します。ブラウザが開かない場合は起動時に表示された `127.0.0.1` の URL を開きます。開発環境では `python -m veranda_kit ui --no-browser` でも起動できます。GPU や外部 API は不要です。初心者向けの署名済み配布物は公開前の検証対象です。

## 最初の観察

1. ベランダで「はじめての栽培」から播種・栽培を開始します。既定値は 50 更新、学習の時間上限は 120 秒です。最後の生成・保存が上限の後に続く場合があります。
2. 学習前と保存後の生成を読み比べます。生成文内で範囲を選び「しおりを挟む」を押すと、その部分と出どころをその場で保存します。キーボードでも生成欄にフォーカスし、Shift と矢印キーで範囲を選べます。
3. 「観察のしおり」で抜粋・生成全文・観察点・実験条件を見られます。栽培日誌は、別に所感を書きたいときに使います。
4. 同じ設定で複製し、研究モードで初期化シードの一つだけを変えて比較できます。匿名で理由を記録してから開票し、選んだ親の保存地点を起点に子の追加学習を行えます。

保存先は画面で確認できます。Linux の既定は `~/.local/share/veranda-ai-kit`（`XDG_DATA_HOME` 指定時はその配下）です。保存フォルダをコピーする場合はアプリを終了してから行ってください。計測値 CSV と研究記録 JSON は画面から出せます。JSON への生成・抜粋の同梱は選択式です。日誌に原文や個人情報を書いた場合は、共有前にその記載も確認してください。

## 開発モード

```sh
.venv/bin/python -m veranda_kit --help
.venv/bin/python -m veranda_kit new --name 初回
.venv/bin/python -m veranda_kit train 個体ID
.venv/bin/python -m unittest discover -s tests -v
```

CLI とブラウザは同じ保存形式を使います。別のプロセスで同じ保存先を開く場合は先にブラウザ版のサーバーを終了します。`--data` はサブコマンドの前に指定します。

[自由研究帳](docs/RESEARCH.md) · [実装・検証状況](docs/STATUS.md) · [移植元](PROVENANCE.md) · [第三者の告知](THIRD_PARTY_NOTICES.md)
