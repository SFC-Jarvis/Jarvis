# Ollama（PC の中の AI）をつなぐ

会話が PC の外に出ず、費用も回数の上限もありません。答えの質は Gemini より低く、GPU（メモリ 8GB 以上が目安）が要ります。

## 1. Ollama を入れる
[ollama.com](https://ollama.com/download) からアプリを入れて起動する（WSL の PC は **Windows 側**に入れる）

## 2. モデルを取る
ターミナルで `ollama pull qwen3.5:9b` を実行する（6.6GB。終わるまで待つ）

## 3. OpenClaw に足す
ターミナルで `openclaw models auth login --provider ollama --agent jarvis` を実行する（聞かれたら既定のまま）

## 4. JARVIS で確かめる
上の **接続を確かめ直す** を押す。つながれば、Gemini のキーがなくても話せます

> モデルを取り終えてから手順 3 を行う。モデルがないまま設定すると、別のモデルが選ばれてしまいます

## WSL の PC のとき
- Ollama は Windows に入れ、OpenClaw は WSL の Ubuntu に入れたままにする
- WSL で `curl http://127.0.0.1:11434/api/version` を実行し、返事があればつながっています
- 返事がなければ、Windows の `%USERPROFILE%\.wslconfig` の `[wsl2]` の下に `networkingMode=mirrored` を書き、WSL を再起動する
- WSL からモデルを取るときは `curl -X POST http://127.0.0.1:11434/api/pull -d '{"model":"qwen3.5:9b"}'` を使う（WSL から `ollama.exe` を動かすと、アプリの自動更新が始まることがあるため）

## うまくいかないとき
- **「Ollama が動いていません」**: Ollama のアプリを起動する（タスクバーやメニューバーにアイコンが出ていること）
- **「モデルがありません」**: 手順 2 をやり直す。`ollama list` に `qwen3.5:9b` が出ていること
- **「OpenClaw に Ollama の設定がありません」**: 手順 3 を行う
