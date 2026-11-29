            case "initialize-model":
                if (!Number.isInteger(data.seed) || data.seed < 1 || data.seed > 0xffffffff || wasm.step_count() !== 0) {
                    throw new Error("モデルの初期化シードまたは更新数を確認してください。");
                }
                wasm.initialize(data.seed);
                dataRandom = random(DATA_SEED);
                publish("initialized");
                break;
