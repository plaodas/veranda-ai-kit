# 第三者のライセンスと告知

研究リポジトリの参照資料と移植したコードを照合した。Seed-S の実装は Veranda AI の自作コードとして記録され、nanoGPT は因果注意・重み共有・評価方法の設計参照。キットに nanoGPT のファイルやそのコードをコピーした箇所は確認されていない。[参照コミットの MIT ライセンス](https://github.com/karpathy/nanoGPT/blob/3adf61e/LICENSE)

ソース配布では下記を依存としてインストールする。依存のライセンスファイル・著作権表示は各配布物のものを適用する。

| 依存 | 主なライセンス・確認元 |
| --- | --- |
| PyTorch | BSD 3-Clause と同梱の第三者告知。[PyTorch LICENSE](https://github.com/pytorch/pytorch/blob/main/LICENSE) |
| safetensors | Apache-2.0。[safetensors LICENSE](https://github.com/safetensors/safetensors/blob/main/LICENSE) |
| filelock | 検証した 4.3.1 wheel の `dist-info/licenses/LICENSE` は MIT（Bernát Gábor and contributors）。バイナリ化に使う版の wheel で照合する。 |
| NumPy（safetensors の CPU 保存で使用） | BSD 3-Clause と同梱の第三者告知。[NumPy LICENSE](https://numpy.org/doc/stable/license.html) |
| Python（バイナリ配布時） | PSF License と同梱の第三者告知。[Python License](https://docs.python.org/3/license.html) |

署名済みバイナリの公開時には、対象 OS・CPU の実ビルドに同梱された版と推移依存を照合し、各配布物の著作権表示・ライセンス・第三者告知を添付する。Python のランタイム、Tcl/Tk、ビルドツールに由来する同梱物も確認対象。
