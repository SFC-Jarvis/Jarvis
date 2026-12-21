# services/tools（データとツール）

担当: 主に C。画面用 HTTP API（DT-5-2）とブリーフ用まとめ（DT-6-2）は A。MCP ツールと HTTP API は同じリポジトリ層の関数を呼ぶ（処理を二重に書かない）。

- `api.py` が画面用 HTTP API と MCP（`/mcp`）をまとめた FastAPI アプリ。MCP ツールは `mcp_server.py`
- DB 接続は `db.py` の `connect()` だけを使う（暗号化を後から入れるため）。SQL はリポジトリ層に閉じ込める
- データは端末内（`JARVIS_DATA_DIR`）にだけ保存。外部への送信処理を書かない
- **追加・変更・削除のツールは直接実行しない。** 「承認待ち」を返し、承認 API で実行する（DT-6-1・`approvals.py`）。承認の口を MCP に作らない（AI が自分で承認できてしまう）。例外: 記憶のメモ（`memories.py`・INT-6-2）は承認なしで保存し、承認なしで消す（計画や表示を変えず、消すのは利用者のデータを減らす側の操作のため）
- ツールの docstring は OpenClaw の AI が読む。日本語で「何をするか・いつ使うか・引数の意味」を書く
- API を変えたら `pnpm gen:contracts` を実行し、contracts/tools-api.json の差分も一緒にコミット（CI が差分を検査）
- テスト用データ: `uv run python -m jarvis_tools.seed`（多忙な大学生のタスク 5 件・予定 5 件。DB が空のときだけ入れる。保存先は `JARVIS_DATA_DIR`）
- テストは `tests/` に。DB は `tmp_path` を使い、本物のデータ保存先に触れない
- 確認: `uv run ruff check . && uv run ruff format --check . && uv run mypy src && uv run pytest`
