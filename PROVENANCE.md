# 移植元と変更点

Veranda AI 研究リポジトリのコミット `0ef5b2843a3fed65ca495e29036182c44b871b3f` を移植元とする。自作ソースは権利者からキットへの移植・改変・MIT 再配布の許可を得た。キットの Git 履歴は新規に開始した。

| 移植元 | キットのファイル | 内容 |
| --- | --- | --- |
| `veranda/model.py` | `veranda_kit/model.py` | Seed-S 本体をそのまま移植。 |
| `veranda/experiment.py` | `veranda_kit/core.py` | 設定型、Windows、固定窓評価、分離した乱数での生成を抽出。研究用 CLI と Linux 固有の計測は含めない。 |
| `veranda/data.py` | `veranda_kit/vocabulary.py` | 文字語彙・予約 ID と語彙保存のみ抽出。外部取得と作品固有の処理は含めない。 |
| `veranda/rooting.py`、`veranda/checkpoint.py`、`veranda/phase1/training.py` | `veranda_kit/engine.py` | AdamW の設定と更新処理を移植。キットの乱数はバッチシードと更新番号で決め、学習設定・状態が一致すれば再開時も同じバッチになる。重み・最適化状態の safetensors を SQLite に保存する。親から子へは重みだけを渡す。旧形式との相互読み込みは対象外。 |
| `veranda/overlap.py` | `veranda_kit/overlap.py` | 一致文字列の計測をそのまま移植。 |
| `tests/test_phase0a.py` | `tests/test_original_model.py` | 初期化・因果注意・既知文字の評価・生成乱数の既存テスト4件。 |
| `tests/test_phase0b.py` | `tests/test_original_overlap.py`、`tests/test_kit.py` | 文字列一致の既存テスト3件を移植。連続実行と再開の照合はキットの小規模なデータと保存方式で検証する。 |
| `requirements.lock` | `locks/linux-x86_64-cp312.lock` | ハッシュ固定の CPU 環境。対象プラットフォームは Linux x86_64、CPython 3.12。 |

再現試験はキットの初期化と新規テキストを使用する。旧研究の学習データ、重み、研究記録、非公開資料は移植していない。

`veranda_kit/starter.txt` はキット用の短い新規テキスト「窓辺の断片」。`veranda_kit/static/veranda.png` は imagegen で新規生成した装飾画像。両素材の本文・画像は、2026-11-30（JST）に配布責任者が CC0 1.0 を承認した。ブラウザ用の派生 WebP、その他の素材と表示条件は [素材台帳](browser/docs/ASSET_RIGHTS.md) を参照。

背景の生成指示は、室内から見た静かな集合住宅のベランダを横長のアナログ写真風に描くもの。右側に鉢植えと淡いセージ色の手すりを置き、左に生成画像と重ねて見出しを読める淡い余白を取り、象牙色の光と落ち着いた緑でまとめる。人物、文字、UI は画像に含めない。利用したのは組み込みの imagegen。
