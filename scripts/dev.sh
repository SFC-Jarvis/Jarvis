#!/usr/bin/env bash
# 開発環境を開く（tmux で web / tools /（voice）/ Claude を並べる）
#   ./scripts/dev.sh            web + tools + Claude 用のウィンドウ
#   ./scripts/dev.sh --voice    音声サービスも起動
#   ./scripts/dev.sh --mock     OpenClaw なしで画面を開発（JARVIS_MOCK=1）
#   ./scripts/dev.sh --no-claude / --no-browser
#   ./scripts/dev.sh --no-progress  進捗ページ（http://127.0.0.1:3100）を起動しない
#   ./scripts/dev.sh status     周辺サービスの状態だけ確認
#   ./scripts/dev.sh stop       すべて止める（tmux の中なら Ctrl-b → X → y）
#   ./scripts/dev.sh install    どのフォルダーからでも dev.sh だけで起動できるようにする
set -euo pipefail
cd "$(dirname "$0")/.."
ROOT=$(pwd)
SESSION=jarvis

VOICE=0; MOCK=""; CLAUDE=1; BROWSER=1; PROGRESS=1; CMD=start
for a in "$@"; do
  case "$a" in
    --voice) VOICE=1 ;;
    --mock) MOCK=1 ;;
    --no-claude) CLAUDE=0 ;;
    --no-browser) BROWSER=0 ;;
    --no-progress) PROGRESS=0 ;;
    status|stop|install) CMD=$a ;;
    -h|--help) sed -n '2,10p' "$0"; exit 0 ;;
    *) echo "不明なオプション: $a"; exit 1 ;;
  esac
done

# ブラウザを開く（mac: open / WSL: Windows の既定ブラウザ / Linux: xdg-open）
open_url() {
  if [ "$(uname)" = Darwin ]; then open "$1"
  elif grep -qi microsoft /proc/version 2>/dev/null; then cmd.exe /c start "" "$1" >/dev/null 2>&1 || explorer.exe "$1"
  else xdg-open "$1" >/dev/null 2>&1 || echo "ブラウザで $1 を開いてください"; fi
}
IS_WSL=0; grep -qi microsoft /proc/version 2>/dev/null && IS_WSL=1

# ~/.local/bin などに起動用の小さなファイルを置く
# シンボリックリンクにしない: 実体のパスで dev.sh を呼ぶので、古い dev.sh のブランチでも動く
LAUNCHER_MARK="jarvis-dev-launcher"
install_launcher() {
  local dir="${JARVIS_BIN_DIR:-$HOME/.local/bin}" target
  target="$dir/dev.sh"
  if [ -e "$target" ] && ! grep -q "$LAUNCHER_MARK" "$target" 2>/dev/null; then
    echo "$target は別のファイルです。上書きしないので、中身を確かめてから消してください"
    return 1
  fi
  mkdir -p "$dir"
  printf '#!/usr/bin/env bash\n# %s（scripts/dev.sh install が作成。消しても開発環境に影響なし）\nexec %q "$@"\n' \
    "$LAUNCHER_MARK" "$ROOT/scripts/dev.sh" > "$target"
  chmod +x "$target"
  echo "dev.sh だけで起動できるようにしました: $target"
  case ":$PATH:" in
    *":$dir:"*) ;;
    *) echo "  ただし $dir が PATH（コマンドを探す場所）にありません。次の行を ~/.bashrc か ~/.zshrc に足してください:"
       printf '  export PATH="%s:$PATH"\n' "$dir" ;;
  esac
}
[ "$CMD" = install ] && { install_launcher; exit $?; }

[ -f .env.local ] || { echo ".env.local がありません。先に ./scripts/setup.sh を実行してください"; exit 1; }
set -a; source .env.local; set +a
[ -n "$MOCK" ] && export JARVIS_MOCK=1
# 開発者の PC では、AI がつながっていても画面を開くと最初に設定の案内を出す（.env.local で 0 にすると出さない）
export JARVIS_SHOW_SETUP="${JARVIS_SHOW_SETUP:-1}"

probe() { curl -fs -m 2 "$1" >/dev/null 2>&1 && printf "\033[32m起動中\033[0m" || printf "\033[33m停止\033[0m"; }
status() {
  echo "── 周辺サービス ──"
  printf "  OpenClaw    %s  %s\n" "$(probe "${OPENCLAW_BASE_URL:-http://127.0.0.1:18789}/v1/models")" "（停止なら: openclaw gateway）"
  printf "  Ollama      %s  %s\n" "$(probe "${OLLAMA_BASE_URL:-http://127.0.0.1:11434}/api/tags")" "$([ $IS_WSL = 1 ] && echo '（停止なら: Windows 側で Ollama を起動）' || echo '（停止なら: ollama serve / アプリを起動）')"
  printf "  AivisSpeech %s  %s\n" "$(probe "${AIVIS_BASE_URL:-http://127.0.0.1:10101}/version")" "（音声を使うときだけ必要$([ $IS_WSL = 1 ] && echo '。Windows 側で起動'))"
  [ "${JARVIS_MOCK:-0}" = "1" ] && echo "  ※ JARVIS_MOCK=1: 画面は OpenClaw なしで固定の返答を返します"
  echo "── 今の作業 ──"
  node scripts/jarvis.mjs context --brief | sed 's/^/  /'
}

remind() {
  if [ -n "$(git status --porcelain 2>/dev/null)" ]; then
    printf "\n\033[33m未コミットの変更があります。Claude で /done を実行して Push・PR 更新をしてください。\033[0m\n"
  fi
}

case "$CMD" in
  status) status; exit 0 ;;
  stop) tmux kill-session -t "$SESSION" 2>/dev/null && echo "停止しました" || echo "起動していません"; remind; exit 0 ;;
esac

command -v tmux >/dev/null || { echo "tmux がありません: brew install tmux"; exit 1; }
[ -d node_modules ] || pnpm install
status

# 画面下のバーと、停止用のキー（Ctrl-b → X）を設定する
decorate() {
  tset() { tmux -u set-option -t "$SESSION" "$@" >/dev/null; }
  # キーの登録は tmux 全体で共有されるので、jarvis セッションの中でだけ効くようにする
  tmux -u bind-key X if-shell -F "#{==:#{session_name},$SESSION}" "confirm-before -p '開発環境をすべて止めますか？ (y/n)' kill-session"
  tset mouse on
  tset status-style "bg=colour24,fg=colour255"
  tset status-left-length 20
  tset status-left "#[bold] JARVIS #[nobold]| "
  tset window-status-format " #I:#W "
  tset window-status-current-format "#[bg=colour214,fg=colour16,bold] #I:#W "
  # 操作方法はバーの 2 行目に出す（縦長のモニターなど幅が狭くても切れないように）
  # tmux は -u で UTF-8 を強制しているので、日本語で表示する
  local help="ウィンドウ切替: Ctrl-b を押して離してから番号（0〜9） ｜ 抜ける: Ctrl-b → d ｜ 止める: Ctrl-b → X（大文字）→ y"
  if tmux -u set-option -t "$SESSION" status 2 2>/dev/null; then
    # セッションに status-format を設定すると 1 行目の既定も消えるため、既定の 1 行目を写してから 2 行目を足す
    tset 'status-format[0]' "$(tmux show-options -gv 'status-format[0]')"
    tset status-right ""
    tset 'status-format[1]' "#[align=left,bg=colour236,fg=colour252] $help"
  else
    # 古い tmux（2.9 未満）は 1 行だけ。短い説明を右に出す
    tset status-right-length 80
    tset status-right " 切替: Ctrl-b → 番号 ｜ 抜ける: Ctrl-b → d ｜ 止める: Ctrl-b → X "
  fi
}

# tmux に入り、出てきたら「止めたのか、抜けただけか」を伝える
attach_session() {
  tmux -u attach -t "$SESSION" || true
  if tmux has-session -t "$SESSION" 2>/dev/null; then
    echo "開いたまま抜けました（戻る: dev.sh ／ 止める: dev.sh stop）"
  else
    echo "停止しました"
  fi
  remind
}

if tmux has-session -t "$SESSION" 2>/dev/null; then
  echo "すでに起動中です。接続します（止めるには Ctrl-b → X → y）"
  decorate || true  # 設定に失敗しても、接続はできるようにする
  attach_session
  exit 0
fi

# 各ウィンドウで .env.local を読み込んでから実行する
run() { printf "cd '%s' && set -a && source .env.local && set +a && export JARVIS_MOCK=%s && export JARVIS_SHOW_SETUP=%s && %s" "$ROOT" "${JARVIS_MOCK:-0}" "${JARVIS_SHOW_SETUP}" "$1"; }

tmux -u new-session -d -s "$SESSION" -n web -c "$ROOT" "bash -c \"$(run 'pnpm --filter @jarvis/web dev'); exec bash\""
tmux new-window -t "$SESSION" -n tools -c "$ROOT" "bash -c \"$(run 'cd services/tools && uv run python -m jarvis_tools'); exec bash\""
if [ "$VOICE" = 1 ]; then
  tmux new-window -t "$SESSION" -n voice -c "$ROOT" "bash -c \"$(run 'cd services/voice && uv run --extra runtime python -m jarvis_voice'); exec bash\""
fi
if [ "$CLAUDE" = 1 ] && command -v claude >/dev/null; then
  tmux new-window -t "$SESSION" -n claude -c "$ROOT" "claude; bash"
else
  tmux new-window -t "$SESSION" -n shell -c "$ROOT"
fi
# 進捗ページは最後に足して番号を変えない（-d で claude を前面のままにする）
PROGRESS_URL="http://127.0.0.1:${JARVIS_PROGRESS_PORT:-3100}"
if [ "$PROGRESS" = 1 ]; then
  tmux new-window -d -t "$SESSION" -n progress -c "$ROOT" "bash -c \"$(run 'node scripts/progress-server.mjs'); exec bash\""
fi
decorate

if [ "$BROWSER" = 1 ]; then
  ( for _ in $(seq 1 30); do
      curl -fs -m 1 http://localhost:3000 >/dev/null 2>&1 || { sleep 1; continue; }
      # 進捗ページを先に開き、製品の画面を手前のタブにする
      if [ "$PROGRESS" = 1 ] && curl -fs -m 1 "$PROGRESS_URL/health" >/dev/null 2>&1; then open_url "$PROGRESS_URL"; sleep 1; fi
      open_url http://localhost:3000
      break
    done ) &
fi

cat <<'MSG'

  ── tmux（画面を分ける道具）で開きます ──
  ・画面の一番下のバーに、ウィンドウの一覧（0:web 1:tools 2:claude ...）と操作方法が出ます
  ・ウィンドウの切り替え: Ctrl-b を押して離してから、番号のキー
      例) Ctrl-b → 0 で web（画面のログ）、Ctrl-b → 2 で claude。マウスでクリックしても選べる
  ・止める: Ctrl-b → X（大文字）→ y ／ 開いたまま抜ける: Ctrl-b → d ／ 戻る: dev.sh
  ・作業を始める: claude のウィンドウで /start

MSG
sleep 2
attach_session
