# クリスマスプレゼント公開チェック

2026-12-01（JST） · **v1.0.0 を正式公開。6 / 8 完了**。iOS Safari の実機確認と第三者試験の未確認項目を残す。配信と実機受入の記録は候補版ごとに保持する。

| 項目 | 状態と完了条件 |
| --- | --- |
| 素材別ライセンスの確定・承認 | **完了**。配布責任者が 2026-11-30（JST）に承認。素材台帳と RC に反映した。[素材台帳](ASSET_RIGHTS.md#確定したライセンス) |
| 独立リポジトリの収録内容と再ビルドの確認 | **現 RC は完了**。独立履歴、ソース・ZIP の収録一覧、クリーンなソースからの同一生成を照合した。最終版を固定する際も同じ確認を行う。 |
| GitHub Pagesでの実配信・通信確認 | **v1.0.0 完了**。正式版の配信と RC.7 試験ページの保持を確認した。[正式版](https://plaodas.github.io/veranda-ai-kit/) · [RC.7 試験ページ](https://plaodas.github.io/veranda-ai-kit/rc.7/) |
| Android ChromeでRC版の受入試験 | **RC.7 の最終実機確認完了（利用者報告）**。機種・詳細版・項目別の判定は未確認。RC.6 の結果は別途記録。 |
| iOS SafariでRC版の受入試験 | **実機動作未確認**。保存・再開・バックアップの書き出しと復元を含め、iPhone 実機の結果を記録する。 |
| 第三者による初回操作・自由探索試験 | **RC.7 は導線の改善を確認（利用者報告）**。無介助での初回観察と自由探索の項目別結果は未確認。[第三者試験の記録](#rc7-の第三者試験と機能確定) |
| 最終配布物の固定・ハッシュ照合 | **完了**。正式版 HTML と公開 ZIP のバイト一致、タグとソースの収録内容を照合した。 |
| v1.0.0正式公開 | **完了**。配布責任者承認後、正式ソース、タグ、Pages、GitHub Release を公開した。[Release](https://github.com/plaodas/veranda-ai-kit/releases/tag/v1.0.0) |

Android、iOS、第三者試験の具体的な項目は [受入手順](ACCEPTANCE.md)、Chrome のローカル HTML からのバックアップ読み込みを含む既知事象は [実装範囲と既知事象](RELEASE_STATUS.md) を参照する。

## RC.3 Android 実機受入

2026-11-30（JST）に、利用者から Android Chrome の実機受入が完了したと報告を受けた。対象は報告時に配信中の `1.0.0-rc.3`。配信 HTML の SHA-256 は `bde8e30559451fb9916a738cda7795da755b81d25c7b6636386d86d5c6c3005d`。端末型番、Android と Chrome の詳細バージョン、項目別の試験ログ、端末側で測ったハッシュは受領していない。改善候補として、手順とは別に仕組みを学ぶ解説と、子個体名近くの親子表示が挙がった。この結果は RC.3 に保持し、RC.4 の実機結果とは分ける。

## RC.4 の固定と回帰結果

確認対象は解説ページと子個体の親子表示。HTML SHA-256 `efa94441c377e8c564fab335a7149fa6d3ef6505709665cd280c3ff87e2ba797`、ZIP SHA-256 `1fd83afe53ecf1825821f437637f3cb3cc2beae4336ac7f85d6b77a4ed9828c4`。従来と同一の Wasm とエンジン識別子を使用。GitHub Pages は RC.3 の配信を継続する。

Windows Chrome 158 と Edge 158 の自動試験（幅390 CSS px）で、解説への導線、閲覧時に学習や記録変更が起きないこと、子と孫の世代・親名・継承元へのリンク、開票前の画面から親子情報が消えることを確認した。RC.3 時点のライブラリを引き継ぎ、バックアップ v1/v2/v3 の検証と v3 の復元・再開を確認した。シード・比較と育種・鉢管理の回帰試験も合格した。

- [Chrome の候補試験](../tests/results/chrome-rc4.json) · [比較・育種](../tests/results/chrome-compare-rc4.json) · [鉢の管理](../tests/results/chrome-pots-rc4.json)
- [Edge の候補試験](../tests/results/edge-rc4.json) · [比較・育種](../tests/results/edge-compare-rc4.json) · [鉢の管理](../tests/results/edge-pots-rc4.json)

RC.4 の Pages 配信、Android・iOS の実機受入、第三者試験は未実施。[RC.4 の回帰項目](ACCEPTANCE.md#rc4-で追加する回帰項目)

## RC.5 の挿絵と回帰結果

解説の5つの操作に、本文への読み始めの手がかりとなる挿絵を追加した。HTML SHA-256 は `b760ead3c972c064f1f25a1a58674165ab71c8b8e77f59c68886aeb97022c959`、レビュー ZIP SHA-256 は `3743a1e0caac3b218392a327a35aea0e03ea256341edec4bc7ef9a62212eba78`。

Windows Chrome 158 と Edge 158 の自動試験で、320・390 CSS px での挿絵の表示、見出しとの重なりや横はみ出しがないこと、挿絵に `aria-hidden` が設定されていることを確認した。RC.4 の保存ライブラリの引き継ぎ、バックアップ v1/v2/v3 の検証と v3 の復元・再開、匿名比較での親子情報の秘匿も確認した。[Chrome の候補試験](../tests/results/chrome-rc5.json) · [Edge の候補試験](../tests/results/edge-rc5.json)

RC.5 の Pages 配信、Android・iOS の実機受入、初学者への効果の確認は未実施。[RC.5 の挿絵の確認項目](ACCEPTANCE.md#rc5-の挿絵の確認)

配布責任者は RC.4 と RC.5 の両 ZIP の CRC、内部23ファイルの SHA-256、HTML の CSP ハッシュを独立検証し、差分範囲を確認した。解説本文と挿絵の方針の承認を RC.6 の素材台帳に反映した。

## RC.6 の固定と実配信

RC.5 を基準に、解説本文に CC BY 4.0、挿絵の自作 HTML・CSS に MIT を適用し、台帳・解説画面・栽培指南書・配布文書に表示した。差分照合で CSS のバイト一致と、JavaScript の差分が埋め込みアセットの版番号だけであることを確認した。初版に向けた機能追加は凍結し、重大な不具合と第三者試験で判明した操作上の問題を修正対象とする。[素材台帳](ASSET_RIGHTS.md)

- 固定ソースは `d06d747`。そのコミットを別ディレクトリに展開し、照合済みの Wasm を再利用して HTML と ZIP を再生成し、固定ファイルとのバイト一致を確認した。ZIP の CRC、内部23ファイルの SHA-256、インラインスクリプトと CSS の CSP ハッシュを照合した。
- HTML SHA-256 は `854257cc3dd6e30307985629ed428edeb013c485ee2433f690a8f9321368805f`。レビュー ZIP SHA-256 は `6edf9829c4e71ca51f82866e8c4275779a222a42a48259a5614dc8195a7dbe95`。
- GitHub Pages の配信ブランチは `codex/pages-rc2`、配信コミットは `4291c65fcfe545e2a78a625b6547ce061de21b3d`。ビルド状態は `built`。配信 HTTPS の HTML、同梱 SHA 台帳、案内、素材台帳は固定ファイルとバイト一致した。[実機試験ページ](https://plaodas.github.io/veranda-ai-kit/) · [配信 SHA 台帳](https://plaodas.github.io/veranda-ai-kit/SHA256SUMS.txt)
- Windows Chrome 158 と Edge 158 の隔離プロファイルで、実 URL から取得した HTML の SHA-256、リリース候補表示、解説と指南書のライセンス表示を確認した。CSP は試験用の同一オリジンへの fetch と未許可のインラインスクリプトを拒否した。DevTools が観測したアプリページの HTTP(S) リクエストは初回と再読込の HTML 取得の2件。播種、10更新、56文字生成、オフラインを模した状態でのバックアップ書き出し、空の試験用 IndexedDB への復元と全保存内容の一致、20更新までの再開を確認した。[Chrome 配信試験](../tests/results/chrome-pages-rc6.json) · [Edge 配信試験](../tests/results/edge-pages-rc6.json)
- ローカルの自動試験でも RC.5 の保存領域の引き継ぎ、旧バックアップと v3 の復元・再開、解説の表示、匿名比較での親子情報の秘匿を確認した。[Chrome 回帰試験](../tests/results/chrome-rc6.json) · [Edge 回帰試験](../tests/results/edge-rc6.json)

## RC.6 の Android 実機動作確認と独立レビュー

2026-11-30（JST）に、利用者から GitHub Pages で配信中の `1.0.0-rc.6` を Android Chrome 実機で動作確認し、完了したとの報告を受けた。端末の機種、Android と Chrome の詳細バージョン、試験の実施日時、項目別ログと個別の判定、端末上で測った HTML ハッシュは報告に含まれていないため、未確認とする。[実機試験ページ](https://plaodas.github.io/veranda-ai-kit/)

利用者による独立レビューでは、レビュー用 ZIP の CRC、ZIP 自体と内部23ファイルの SHA-256、HTML の固定 SHA-256、JavaScript・CSS の CSP ハッシュがすべて一致したとの報告を受けた。素材台帳へのライセンス反映にも問題なしとの報告を受けた。照合対象の固定値は上記の RC.6 の記録に記載した。[素材台帳](ASSET_RIGHTS.md)

同じ固定版の RC.6 で iOS Safari の実機受入と初見第三者の初回操作・自由探索試験に進む。両試験の結果は未取得。機能追加の凍結を継続し、正式公開は承認保留。[RC.6 の受入手順](ACCEPTANCE.md)

## RC.6 の macOS Safari 実機動作確認と初見時の所見

2026-12-01（JST）に、利用者から Apple M1 搭載 Mac の Safari で RC.6 の実機動作確認が完了したとの報告を受けた。macOS と Safari の詳細バージョン、項目別ログと個別判定、端末上で測った HTML ハッシュは未取得。iOS Safari の受入は別途実施する。

AI に関する予備知識のない第三者に URL だけを渡したところ、「ようわからん」との反応があったと利用者から報告を受けた。最初に何ができる場所か伝わるよう、導入の改善に着手する。参加者がどこまで操作したか、完了時間、自由探索の結果は未取得。改善版は、初見の別の参加者に URL だけを渡して再試験する。

## RC.7 の導入改善と固定

ホームの導入文と「初めての方へ」を追加し、解説を読まずに「種をまく」から進めるようにした。播種・栽培・観察の補助説明は現在の操作に応じて表示する。表示の切り替えは実験記録と別にブラウザの設定として保存する。学習と生成は操作ボタンを押して始める。エンジンと保存形式は RC.6 と共通。機能追加の凍結と正式公開の承認保留を継続する。

- 固定ソースは `4b824c0`。同じ Wasm を使って別ディレクトリで再ビルドし、HTML と ZIP のバイト一致、ZIP の CRC と内部23ファイルの SHA-256、JavaScript・CSS の CSP ハッシュを確認した。
- HTML SHA-256 は `abc3866ae4fe8a44179c71cea2ad021ee7f172ffff8722c99d845df0c1a6b938`。レビュー ZIP SHA-256 は `d66141394e2f718508b0ee94dae5cb8ec007247cee79446b203c4e051942c2a9`。
- GitHub Pages の配信コミットは `2fc2735a439feb6ad38541e978a8b6cb5f2ae6e0`。RC.7 の HTTPS 応答は固定 HTML と一致し、配信 SHA 台帳も一致した。ルート URL の HTML は RC.6 の固定ファイルと一致した。[RC.7 試験ページ](https://plaodas.github.io/veranda-ai-kit/rc.7/) · [配信 SHA 台帳](https://plaodas.github.io/veranda-ai-kit/rc.7/SHA256SUMS.txt) · [RC.6 試験ページ](https://plaodas.github.io/veranda-ai-kit/)
- Windows Chrome と Edge の幅320 CSS pxのタッチ模擬試験で、ホームから直接播種、補助説明の非表示・再読込・再表示、10更新後の初回観察、説明ページへの行き来を確認した。同じテストで旧ライブラリ、バックアップ復元と栽培再開、匿名比較での親子情報の秘匿も確認した。[Chrome 回帰試験](../tests/results/chrome-rc7.json) · [Edge 回帰試験](../tests/results/edge-rc7.json)
- 同じ2ブラウザで配信 URL を開き、固定ハッシュと初回の導線を確認した。CSP は試験用の fetch と未許可のインラインスクリプトを拒否した。観測したページの HTTP(S) リクエストは HTML 取得の2件。栽培・生成・通信を切った状態を模したバックアップの書き出し・復元・20更新までの再開を確認した。[Chrome 配信試験](../tests/results/chrome-pages-rc7.json) · [Edge 配信試験](../tests/results/edge-pages-rc7.json)

RC.7 の Android Chrome 最終確認は完了（利用者報告）。iOS Safari の実機確認結果は未取得。[RC.7 の導入確認](ACCEPTANCE.md#rc7-の導入確認)

## RC.7 の第三者試験と機能確定

2026-12-01（JST）に、RC.7 で初回操作への導線が改善されたとの利用者報告を受けた。操作上の障壁と参加者自身の興味の有無は、十分に切り分けられていない。参加人数と環境、無介助で最初の観察まで到達した人数・所要時間・支援の有無、自由探索の項目別結果は未取得。

RC.7 を v1.0.0 の機能面の最終候補とし、機能・画面・学習エンジン・保存形式を固定する。追加の導入改善は公開後に観察を続けて判断する。ボタンや入力欄などの操作部品のキャプチャを添えた解説は将来の改善候補として記録する。初版の公開は最終配布物と公開内容の承認後とする。

## v1.0.0 の公開準備

2026-12-01（JST）に、配布責任者から Android Chrome での最終実機確認完了の報告を受けた。機種、OS・ブラウザの詳細版、項目別ログ、端末で測定したハッシュは未取得。配布責任者はブラウザ配布 ZIP と正式ソース ZIP の CRC・SHA-256・収録ファイルおよび HTML の CSP ハッシュの独立照合に問題がないと報告し、公開計画と Release 本文を承認した。

- 正式ソース `758de0400b13c52d89969f7296b8134b3731fd8e` と配布 HTML・ZIP をローカルで固定した。HTML SHA-256 は `0c9a36eec96f003e1c856592e7678276fe3aaaa41890f582f0af28bcb0e7f1a9`。ブラウザ ZIP SHA-256 は `f3e3e758734c5aeceaeb298f52eebcc55aab032df8e9a4146ce8acb876842cc5`。ブラウザ ZIP の内部23ファイル、素材別ライセンスと告知、独立 Kit のソース118ファイル、CSP ハッシュを照合した。
- Windows Chrome・Edge の隔離環境で、v1.0.0 の初回操作、RC.7 の保存領域の引き継ぎ、バックアップの復元と学習再開を確認した。RC.7 の Android Chrome 最終実機確認は完了（利用者報告）。iOS Safari は実機動作未確認。
- Pages の準備コミットは `5990b77b8c04c4f24bce60e1524449106fb513cd`。正式ソースの反映後に、承認済みファイルを添付した Release の下書きを作成した。

## v1.0.0 の公開記録

2026-12-01 13:06 JST に GitHub Release を公開した。既定ブランチは `main`。注釈付きタグ `v1.0.0` は承認済みのソースコミット `758de0400b13c52d89969f7296b8134b3731fd8e` を参照する。タグから取得した GitHub のソース ZIP は承認済み ZIP の全118ファイルと内容が一致した。[正式ソース](https://github.com/plaodas/veranda-ai-kit/tree/v1.0.0) · [Release](https://github.com/plaodas/veranda-ai-kit/releases/tag/v1.0.0)

| 公開物 | SHA-256 |
| --- | --- |
| [正式版 HTML](https://plaodas.github.io/veranda-ai-kit/) | `0c9a36eec96f003e1c856592e7678276fe3aaaa41890f582f0af28bcb0e7f1a9` |
| [ブラウザ配布 ZIP](https://github.com/plaodas/veranda-ai-kit/releases/download/v1.0.0/Veranda-AI-Kit-1.0.0-browser.zip) | `f3e3e758734c5aeceaeb298f52eebcc55aab032df8e9a4146ce8acb876842cc5` |
| [RC.7 試験ページ](https://plaodas.github.io/veranda-ai-kit/rc.7/) | `abc3866ae4fe8a44179c71cea2ad021ee7f172ffff8722c99d845df0c1a6b938` |

- Pages の正式 HTML、SHA 台帳、動作確認文書、素材台帳は固定ファイルとバイト一致した。RC.7 の試験ページも固定版とバイト一致した。[Pages の SHA 台帳](https://plaodas.github.io/veranda-ai-kit/SHA256SUMS.txt)
- 公開 Release から取得した ZIP と SHA-256 ファイルは両方とも承認済みファイルとバイト一致した。[ZIP の SHA-256](https://github.com/plaodas/veranda-ai-kit/releases/download/v1.0.0/Veranda-AI-Kit-1.0.0-browser.zip.sha256)
- Windows Chrome と Edge で実 URL を開き、正式版表示、導線、CSP、10更新と生成、バックアップの保存・復元、20更新までの再開を確認した。観測した HTTP(S) 通信は HTML 取得の2件。CSP は試験用 fetch と未許可のインラインスクリプトを拒否した。[Chrome の結果](../tests/results/chrome-pages-v1.0.0.json) · [Edge の結果](../tests/results/edge-pages-v1.0.0.json)
- Android Chrome の RC.7 最終実機確認は利用者報告。項目別ログは未取得。iOS Safari は実機動作未確認。第三者試験の未完了事項と既知の制約を配布文書に残した。[動作確認と既知の制約](RELEASE_STATUS.md)

## RC.1 の照合記録

- 独立 Kit の先頭は `85fd4e8989d33fb86b1ce4aadd74f12108b383f6`。ルートコミットは `acc3842d567fabea64a3374d00899621d302cacf`。元の研究コミット `0ef5b2843a3fed65ca495e29036182c44b871b3f` は独立 Kit のオブジェクトに存在しない。上記 RC のソースとレビュー ZIP の収録一覧および ZIP 内の全ハッシュを照合した。個体記録・旧学習データのディレクトリは一覧に含まれない。[収録ファイル](CONTENTS.md)
- RC 固定時に、クリーンなソースから Wasm を含めて再ビルドし HTML と ZIP のバイト一致を確認した。今回の再照合では、その固定コミットだけを別ディレクトリに展開し、RC に埋め込まれた Wasm の SHA-256 を確認してから HTML と ZIP を再構成し、再び一致した。今回の再照合での Rust の再コンパイルは行っていない。
- RC の HTML SHA-256 は `b2dc4cf305b9c0f90b18a69d0fd832c4a8c6ad028b8179d0acbc11c1413ece7f`。レビュー ZIP の SHA-256 は `e6eb0d9c5bcc8288d74ee422c1597ee95f9c9bc6308f14341d9df74853bc5cfe`。ライセンス案は作業中の台帳にだけ記入した。既存 RC のハッシュは同じ。

## RC.2 の固定値

- HTML SHA-256 `3d5a915df32ac91e2b084b6b67601c7550e7219e6ffa236aa7666829ed3972cd`
- 配布候補 ZIP SHA-256 `8be5c35b39cce5e70dcfa3792737b780f356abde42114d98455437f776e01111`
- Wasm は従来の固定 SHA-256 `7ea0b60900657253d714808785bb16fb6e1313d14c44eeb514af6dd90339982e` のバイナリを照合して再利用した。エンジン識別子は RC.1 と一致する。今回の工程は HTML と ZIP の再生成を含む。

## RC.2 の自動試験

同じ HTML で Windows の Chrome 158 と Edge 158 の自動試験を再実行した。旧保存互換、UTF-8、共有プレビューに加え、別シードでの個体差と同条件での再現、匿名選抜・開票・選抜なし、過去の観察点からの育種と親の保全、鉢の片付け・復帰・完全削除・参照保護を確認した。端末上での Android／iOS 受入と初見第三者試験は未実施。

- [Chrome の RC 基本試験](../tests/results/chrome-rc2.json) · [比較・選抜・育種](../tests/results/chrome-compare-rc2.json) · [鉢の管理](../tests/results/chrome-pots-rc2.json)
- [Edge の RC 基本試験](../tests/results/edge-rc2.json) · [比較・選抜・育種](../tests/results/edge-compare-rc2.json) · [鉢の管理](../tests/results/edge-pots-rc2.json)

## RC.3 の実配信と検証結果

2026-11-30（JST）。GitHub の README、配布 ZIP の案内、アプリ上部に「正式公開前のリリース候補」と表示した。[GitHub の README](https://github.com/plaodas/veranda-ai-kit) · [実機試験ページ](https://plaodas.github.io/veranda-ai-kit/)

- 配信ブランチは `codex/pages-rc2`、配信コミットは `14c9aa8eae98468e4c274af30ebad34d1b9db205`。Pages のビルド状態は `built`。
- 実 URL の HTML と SHA 台帳はローカルの RC.3 とバイト単位で一致。HTML SHA-256 `bde8e30559451fb9916a738cda7795da755b81d25c7b6636386d86d5c6c3005d`、配布 ZIP SHA-256 `edb5f754c23f136236374e391d721f778a54760c5c30f200c3593ef38dc1297f`。
- Windows Chrome 158 と Edge 158 の隔離環境で、CSP が同一オリジンへの試験用 fetch と許可されていないインラインスクリプトを拒否した。通常の栽培・保存処理で DevTools に観測された HTTP(S) 応答は初回取得と再読込の HTML 2件。
- 双方で播種、10更新、56文字生成、オフラインを模擬したバックアップ書き出しを確認。空にした試験用 IndexedDB に読み込み、全保存内容が一致し、20更新まで再開した。[Chrome 記録](../tests/results/chrome-pages-rc3.json) · [Edge 記録](../tests/results/edge-pages-rc3.json)

Android・iOS の実機受入と初見第三者試験は未実施。正式公開の承認は保留。

## RC.2 の GitHub Pages 配信記録

2026-11-30（JST）に [独立した公開リポジトリ](https://github.com/plaodas/veranda-ai-kit) を作成した。配信元は `codex/pages-rc2` ブランチのルート。正式版のソース履歴とリリースの公開は受入結果確認後とする。[現在の試験ページ](https://plaodas.github.io/veranda-ai-kit/)

- 実配信 HTTPS の HTML と SHA 台帳はローカルの固定候補とバイト単位で一致した。Pages ビルド状態は `built`。
- Windows Chrome 158.0.8127.37 の隔離プロファイルで、配信先から読み込み、播種、10更新、56文字生成を確認した。オフラインを模擬した状態でバックアップ JSON を保存できた。DevTools で観測したアプリページの HTTP(S) リクエストは HTML 取得の GET 1件。Android・iOS の実機受入結果は別に記録する。

ローカルの試験配信用フォルダは `browser/dist/rc.2/pages/`。固定 ZIP の HTML・告知・受入文書・SHA 台帳に空の `.nojekyll` を加えた。配信元にはこの固定 HTML を静的に置き、リポジトリ全体やバックアップ JSON を配信元に置かない。Pages はプランや設定により閲覧範囲が異なるため、RC を外部から閲覧できる状態にする前に試験配信の範囲を確認する。[GitHub Pages の配信元と可視性](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site)

1. 実配信 URL の応答を取得し、HTML の SHA-256 を上記の RC と比較する。ブラウザの Console に CSP エラーが出ず、ページに配信側の解析タグやスクリプト書き換えが入っていないことを確認する。
2. 隔離したブラウザの Network 記録を開始し、初回取得、試験用 UTF-8 テキストの取り込み、学習前後の観察、共有 JSON の保存、バックアップの復元を試す。HTML の取得やブラウザ由来の通信を区別し、アプリから原文・重み・記録の送信がないことを確認する。
3. ページを読んだ後に通信を切り、栽培・観察・ローカル保存を試す。実 URL、HTML ハッシュ、ブラウザ・端末、結果を記録する。以前の試験サイトとオリジンが変わる場合は、バックアップで移行する。
