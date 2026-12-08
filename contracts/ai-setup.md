# AI の接続の確認と、Gemini のキーの保存（INT-5-2）

画面（ブラウザ）⇄ 画面のサーバー（Next.js の Route Handler）のやりとり。
**Gemini のキーはブラウザから受け取るだけで、画面には一度も返さない。** 保存先は OS の保管庫（`scripts/gemini-key.mjs`。openclaw/README.md「Gemini のキーの保管」）。

## 画面の出し分け
- 画面を開いたら `GET /api/setup/status` を呼ぶ。`ready` が true ならチャット、false なら設定の案内（Gemini のキーの入力と、Ollama のつなぎ方）を出す
- Gemini と Ollama のどちらか一方でもつながっていれば `ready` は true
- 案内を自分から出すのは `ready` が false のときだけ（開発者の PC でも同じ）。つながっていれば、ヘッダーの手順書のボタンを押したときだけ開く
- `switchedTo` があれば、チャットの上に「Gemini のキーがないので、Ollama（PC の中の AI）で話します」のように 1 行で知らせる
- チャットのヘッダーの右端の手順書のボタン（本のアイコン。「AI 接続手順書」）を押すと、同じ案内を開ける。開くときは `?refresh=1` で確かめ直す
- 案内の状態の印（Gemini・Ollama）の横に「接続を確かめ直す」を置き、押したら `?refresh=1` で確かめ直す
- 手順書のボタンの左に、いま使っている AI の札（`model` を読みやすくした名前。例: Gemini 3.5 Flash Lite・Ollama · qwen3.5:9b）を出す
  - もう一方の AI もつながっていれば、札を押すと「使う AI を選ぶ」ポップアップを開く（それぞれの良いところ・気をつけること）。選んで `POST /api/setup/model` を呼ぶ
  - もう一方がつながっていなければ、札を押すと札の下に「先に AI 接続手順書の手順でつなぐ」と知らせる（手順書を開くボタンつき）
- 案内は `ready` が true のときだけ閉じられる。どの AI もつながっていなければ閉じられない
- 案内は、少し暗くしてぼかしたチャットの上のポップアップとして出す（チャットは見えるが操作できない。幕は画面のほかのモーダルと同じ）。詳しい手順（Gemini は画像つき・Ollama はコマンドだけ）も、ページを移らずに案内の上のモーダルで開く
- 手順書は docs/guides/gemini-api-key.md と docs/guides/ollama.md。番号付きの見出し（`## 1. …`）が案内のカードになる
- 保存済みの Gemini のキーは、新しいキーで置き換えるだけ。消す操作は作らない（AI がつながらなくなるのを防ぐため）
- `JARVIS_MOCK=1` のときは判定せず、いつも `ready: true`。`JARVIS_MOCK_SETUP=1` も付けると、案内の画面の見た目を確かめられるよう `ready: false` を返す

## `GET /api/setup/status`
```json
{
  "ready": true,
  "gemini": { "linked": true, "via": "keychain" },
  "ollama": { "linked": false, "reason": "unreachable" },
  "active": "google",
  "model": "google/gemini-3.5-flash-lite",
  "switchedTo": null
}
```
| 項目 | 中身 |
|---|---|
| `gemini.linked` | OpenClaw が Gemini のキーを使えるか |
| `gemini.via` | `keychain`（OS の保管庫）／ `plaintext`（paste-api-key で入れた平文。migrate の前）／ `null` |
| `ollama.linked` | Ollama（127.0.0.1:11434）が応え、JARVIS が使うモデル（`JARVIS_OLLAMA_MODEL`、既定 `qwen3.5:9b`）があり、OpenClaw に ollama の設定がある |
| `ollama.reason` | つながらない理由: `unreachable`（Ollama が動いていない）／ `model_missing`（モデルがない）／ `not_configured`（OpenClaw に設定がない）／ `null` |
| `active` | OpenClaw で今選ばれている AI: `google` ／ `ollama` ／ `null`（それ以外） |
| `model` | OpenClaw で今選ばれているモデル（`google/…` ／ `ollama/…`）。分からなければ `null` |
| `switchedTo` | 選ばれている AI が使えず、もう一方が使えたので切り替えたとき、その先（`google` ／ `ollama`）。両方使えるときは切り替えない |

- 判定には数秒かかる（OS の保管庫と OpenClaw に問い合わせる）。サーバーは結果を 30 秒覚え、キーを保存したら覚えた結果を捨てる
- `?refresh=1` を付けると、覚えた結果を使わずに判定し直す（案内の画面の「もう一度確かめる」）

## `POST /api/setup/gemini-key`
```json
{ "key": "<貼られたキー>", "consentFreeTier": true }
```
1. `Origin` と `Host` が JARVIS の画面（`127.0.0.1` か `localhost` の、画面のポート）でなければ 403（ほかのサイトからの呼び出しと、DNS の書き換えによる攻撃を防ぐ）
2. `consentFreeTier` が true でなければ 400 `consent_required`（無料枠では、送った内容が Google の製品改善に使われることへの同意。docs/PROJECT.md「AI の使い方」）
3. キーの形が違えば 400 `invalid_key`
4. Google に 1 回だけ問い合わせて、キーが使えるかを確かめる（使えるモデルの一覧。会話の内容は送らない）。断られたら 400 `key_rejected`。上限（429）はキー自体は正しいので通す
5. OS の保管庫に保存し、OpenClaw に読み直させ（Gateway は止めない）、使う AI を Gemini（`JARVIS_GEMINI_MODEL`、既定 `gemini-3.5-flash-lite`）に切り替える。同意した日時をデータの保存先の `settings.json` に記録する

成功: `200` と、保存後の `GET /api/setup/status` と同じ形。
失敗: `{ "code": "...", "message": "日本語" }`
| 状態 | `code` | 例 |
|---|---|---|
| 400 | `consent_required` | 無料枠の扱いへの同意が必要です |
| 400 | `invalid_key` | キーの形が違います。全体を貼り付けたか確かめてください |
| 400 | `key_rejected` | Google がこのキーを受け付けませんでした。作り直したキーを貼ってください |
| 403 | `forbidden` | この画面からの操作ではありません |
| 500 | `save_failed` | キーを保存できませんでした（原因はサーバーのログにだけ書く。キーは書かない） |

- 実装: apps/web/src/lib/ai-setup.ts、apps/web/src/app/api/setup/

## `POST /api/setup/model`
```json
{ "provider": "ollama" }
```
利用者が、つながっている AI のうちどれを使うかを選ぶ（ヘッダーのモデルの札から）。
1. `Origin` と `Host` の確かめは `POST /api/setup/gemini-key` と同じ（違えば 403 `forbidden`）
2. `provider` が `google` ／ `ollama` でなければ 400 `invalid_provider`
3. その AI がつながっていなければ 409 `not_linked`（覚えている判定の結果を使う。なければ判定する）
4. OpenClaw の使うモデルを切り替える（`openclaw models set`。Gemini は `JARVIS_GEMINI_MODEL`、Ollama は `JARVIS_OLLAMA_MODEL`）。失敗したら 500 `switch_failed`
5. 成功なら、切り替えた後の `SetupStatus` を返し、サーバーが覚える判定の結果もそれに置き換える
- `JARVIS_MOCK=1` のときは切り替えず、409 `not_linked` を返す

## 上限に当たったとき（`POST /api/chat` の 429）
Gemini の無料枠には、1 分あたりの回数（RPM）・1 分あたりのトークン数（TPM）・1 日あたりの回数（RPD）の上限がある。残りの数を知る方法は Google にも OpenClaw にもないので、**当たったときに**どれに当たったかと、戻る時刻を知らせる。
1. OpenClaw の失敗の本文に `429`・`RESOURCE_EXHAUSTED`・`rate_limit`・`cooldown`・`quota` があれば、上限で止まったとみなす（本文はログに出さない）
2. 使っている AI が Gemini なら、`node scripts/gemini-key.mjs quota --json` で Gemini に小さな問い合わせ（出力 1 トークン）を 1 回して、429 の本文（`QuotaFailure` の `quotaId`・`quotaValue` と `RetryInfo` の `retryDelay`）から種類と待ち時間を読む。キーはこのスクリプトの中だけで読む。結果は戻る時刻まで覚え、何度も問い合わせない
3. `429` と次の形を返す
```json
{
  "error": "AI の上限に当たりました",
  "code": "rate_limited",
  "rateLimit": { "limit": "rpm", "quotaValue": 15, "retryAt": "2026-12-08T12:43:37.000Z" }
}
```
| `limit` | 意味 | `retryAt`（戻る見込み） |
|---|---|---|
| `rpm` | 1 分あたりの回数 | Google が返した待ち時間のあと（なければ 1 分後） |
| `tpm` | 1 分あたりのトークン数 | 同上 |
| `rpd` | 1 日あたりの回数 | 次の太平洋時間の 0 時 |
| `cooldown` | Google はもう答えられるが、OpenClaw が続けての失敗で休ませている | 1 分後 |
| `unknown` | 調べられなかった・Gemini 以外 | 1 分後 |

- 画面: 入力欄の上に、どの上限か・戻る時刻と残り（「21:43 ごろ（あと 37 秒）」）を出す。Gemini を使っている間は、ヘッダーのモデルの札にも残り時間を出す
- 1 通で TPM を超えないよう、`node scripts/openclaw-setup.mjs` が OpenClaw の `models.providers.google.models` の `gemini-3.5-flash-lite` に `contextTokens: 220000`（1 回に送る量の上限）を入れる（Gemini がつながっているときだけ）
- 実装: apps/web/src/lib/gemini-limit.ts、apps/web/src/lib/rate-limit.ts、scripts/gemini-key.mjs
