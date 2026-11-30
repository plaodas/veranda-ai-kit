# ブラウザ版の第三者告知

日本語メモは公開審査用。告知原文は [Rust 1.88.0 標準ライブラリの COPYRIGHT](notices/rust-1.88.0/COPYRIGHT-library.html) と同じディレクトリの `licenses/` に、使用したツールチェーンから転載した。配布レビュー ZIP でもこの配置を保持する。

- Rust 1.88.0 の `wasm32-unknown-unknown` 向けコンパイルで、リンクマップに `std`、`core`、`alloc`、`panic_abort`、`compiler_builtins`、`dlmalloc` が現れることを確認した。リンカーマップ指定の有無で Wasm の SHA-256 は一致した。転載した標準ライブラリ告知には、確認した6ライブラリ以外の標準配布用告知も収録されている。[Rust 1.88.0](https://github.com/rust-lang/rust/tree/1.88.0)
- プロジェクト自身の Cargo ロックに追加パッケージはない。利用者のブラウザに配布する HTML に、Python、PyTorch、safetensors、Node.js、WebSocket テスト依存、外部フォントは含まれない。Python 参照版を配布する場合の告知は [Kit ルートの第三者告知](../THIRD_PARTY_NOTICES.md) を適用する。
- Seed-S の設計上の参照と、nanoGPT のコードをコピーした箇所が確認されていないという従来の整理は [Kit ルートの第三者告知](../THIRD_PARTY_NOTICES.md) に記録されている。
- ブラウザ試験で使う `websocket-client==1.9.0` は開発者が別途導入する依存。配布 ZIP には wheel を入れない。背景と学習サンプルは [素材別の来歴と公開条件](docs/ASSET_RIGHTS.md) を参照する。
