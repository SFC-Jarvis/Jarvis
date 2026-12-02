'use client';

import { useEffect, useState } from 'react';
import {
  type Conversation,
  createConversation,
  createMessage,
  makeTitle,
  sendChat,
} from '@/lib/chat';
import { type CoreMode, tabTitle } from '@/lib/core';
import { browserHistoryStore, type HistoryStore } from '@/lib/history';
import { createMockVoiceClient, type VoiceClient } from '@/lib/voice';
import { JarvisCore } from '../core/JarvisCore';
import { StateBadge } from '../core/StateBadge';
import { Tooltip } from '../ui/Tooltip';
import { useMediaQuery } from '../ui/useMediaQuery';
import { Composer } from './Composer';
import { ConversationLog } from './ConversationLog';
import { HistoryPanel } from './HistoryPanel';
import { useVoiceChat, VOICE_CORE_MODE } from './useVoiceChat';

/** これより広い画面では、球体の列と会話の列の 2 列にし、会話はいつも全文にする */
const WIDE_QUERY = '(min-width: 1280px)';

type Props = {
  /** 会話を送り、返答を返す。テストではモックを渡す */
  sendMessage?: (conversation: Conversation) => Promise<string>;
  newId?: () => string;
  now?: () => Date;
  /** 会話の履歴の保存先。テストではメモリの実装を渡す */
  history?: HistoryStore;
  /** 音声サービスとのやりとり。音声サービスができるまではモック */
  voice?: VoiceClient;
};

/** モックの音声クライアントは画面ごとに 1 つ */
const defaultVoice = createMockVoiceClient();

/** スクリーンリーダーに知らせる状態の変化（大事なときだけ。U-13） */
const ANNOUNCE: Partial<Record<CoreMode, string>> = { listening: '聞いています' };

/** 案 2（コア）の画面全体。会話の一覧・選択中の会話・送信の状態を持つ */
export function ChatView({
  sendMessage = (c) => sendChat(c),
  newId = () => crypto.randomUUID(),
  now = () => new Date(),
  history,
  voice = defaultVoice,
}: Props) {
  const [conversations, setConversations] = useState<Conversation[]>(() => [
    createConversation(newId(), now()),
  ]);
  const [activeId, setActiveId] = useState(() => conversations[0]?.id ?? '');
  const [input, setInput] = useState('');
  /** 文字起こしの途中経過（入力欄の文とは別に持ち、打ちかけの文を上書きしない。U-10） */
  const [partial, setPartial] = useState('');
  const [pendingId, setPendingId] = useState<string | null>(null);
  const [errorId, setErrorId] = useState<string | null>(null);
  const [showLog, setShowLog] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const wide = useMediaQuery(WIDE_QUERY);
  /** 読み込みが終わった保存先。null の間は保存しない */
  const [store, setStore] = useState<HistoryStore | null>(null);

  // 保存した会話は表示のあとで読み込む（サーバー側の描画と食い違わないように）。
  // 今の空の会話はそのまま開き、前の会話は会話の記録に並べる
  useEffect(() => {
    const s = history ?? browserHistoryStore();
    const saved = s.load();
    // 会話の一覧と保存先を同じ描画で反映し、読み込んだ会話を含めた一覧から保存を始める
    setStore(() => s);
    if (saved.length > 0) {
      setConversations((list) => [
        ...list,
        ...saved.filter((c) => !list.some((x) => x.id === c.id)),
      ]);
    }
  }, [history]);

  // 読み込みが終わってから保存する（開いた直後に空で上書きしない）
  useEffect(() => {
    store?.save(conversations);
  }, [store, conversations]);

  const active = conversations.find((c) => c.id === activeId) ?? conversations[0];
  const messages = active?.messages ?? [];
  const replace = (next: Conversation) =>
    setConversations((list) => list.map((c) => (c.id === next.id ? next : c)));

  /** 会話の末尾に発言を足す（最初の発言ならタイトルも付ける） */
  const appendTo = (convId: string, role: 'user' | 'assistant', text: string) => {
    const msg = createMessage(newId(), role, text, now());
    setConversations((list) =>
      list.map((c) =>
        c.id === convId
          ? {
              ...c,
              title: c.messages.length === 0 && role === 'user' ? makeTitle(text) : c.title,
              messages: [...c.messages, msg],
              updatedAt: msg.createdAt,
            }
          : c,
      ),
    );
  };

  const voiceChat = useVoiceChat(voice, { onPartial: setPartial, onMessage: appendTo });

  const toggleMic = () => {
    if (!active) return;
    setShowLog(false);
    void voiceChat.toggle(active.id);
  };

  // 文字の返答は読み上げないので「話しています」にしない（読み上げのときだけ。U-9）
  const mode: CoreMode =
    VOICE_CORE_MODE[voiceChat.state] ?? (pendingId === activeId ? 'thinking' : 'idle');

  // タブの題名にも状態を出す（U-17）
  useEffect(() => {
    document.title = tabTitle(mode);
  }, [mode]);

  const request = async (conv: Conversation) => {
    setPendingId(conv.id);
    setErrorId(null);
    try {
      appendTo(conv.id, 'assistant', await sendMessage(conv));
    } catch (e) {
      // 原因は開発者向けにコンソールへ。画面には日本語の文言だけを出す
      console.error('返答を受け取れませんでした', e);
      setErrorId(conv.id);
    } finally {
      setPendingId(null);
    }
  };

  const send = (text: string) => {
    if (!active) return;
    const msg = createMessage(newId(), 'user', text, now());
    const next: Conversation = {
      ...active,
      title: active.messages.length === 0 ? makeTitle(text) : active.title,
      messages: [...active.messages, msg],
      updatedAt: msg.createdAt,
    };
    replace(next);
    void request(next);
  };

  const retry = () => {
    const conv = conversations.find((c) => c.id === errorId);
    if (conv) void request(conv);
  };

  const startNew = () => {
    setShowLog(false);
    setHistoryOpen(false);
    if (messages.length === 0) return;
    const conv = createConversation(newId(), now());
    setConversations((list) => [conv, ...list]);
    setActiveId(conv.id);
  };

  const select = (id: string) => {
    setShowLog(false);
    setHistoryOpen(false);
    setActiveId(id);
  };

  /** 会話を全文の形で出すか（全文を開いたとき・広い画面ではいつも） */
  const full = showLog || wide;

  return (
    <div
      data-state={mode}
      className="jv-backdrop grid h-dvh grid-cols-1 overflow-hidden text-slate-100 md:grid-cols-[minmax(0,1fr)_320px]"
    >
      <p role="status" className="sr-only">
        {ANNOUNCE[mode] ?? ''}
      </p>
      <main className="flex min-h-0 min-w-0 flex-col">
        <header className="flex h-16 shrink-0 items-center justify-between gap-4 px-4 md:px-8">
          <div className="flex items-baseline gap-4">
            <h1 className="font-mono text-lead font-medium tracking-logo">JARVIS</h1>
            <span className="hidden text-caption text-slate-400 sm:inline">
              自分の PC で動く相棒
            </span>
          </div>
          <div className="flex items-center gap-2">
            <StateBadge mode={mode} />
            <div className="md:hidden">
              <Tooltip label="会話の記録を開く（Esc で閉じる）" side="bottom">
                {(tip) => (
                  <button
                    {...tip}
                    type="button"
                    aria-label="会話の履歴を開く"
                    aria-expanded={historyOpen}
                    aria-controls="history-panel"
                    onClick={() => setHistoryOpen((v) => !v)}
                    className="flex min-h-11 items-center gap-2 rounded-xl border border-sky-300/20 px-3 text-meta text-sky-50"
                  >
                    <span aria-hidden="true">☰</span>
                    <span aria-hidden="true">履歴</span>
                  </button>
                )}
              </Tooltip>
            </div>
          </div>
        </header>

        <div className="flex min-h-0 grow flex-col xl:flex-row">
          <section
            aria-label="JARVIS の状態"
            className="flex shrink-0 flex-col items-center justify-center px-4 py-2 xl:w-2/5 xl:py-8"
          >
            <JarvisCore mode={mode} compact={full && !wide} />
          </section>

          <div className="flex min-h-0 grow flex-col">
            <ConversationLog key={active?.id} messages={messages} full={full} onPick={setInput} />
            <div className="flex shrink-0 flex-col items-center gap-2 px-4 pt-2 pb-[calc(1rem+env(safe-area-inset-bottom))] md:px-8 md:pb-8">
              {messages.length > 0 && !wide && (
                <button
                  type="button"
                  aria-expanded={showLog}
                  onClick={() => setShowLog((v) => !v)}
                  className="min-h-11 px-4 text-meta text-slate-300 transition-colors duration-(--motion-fast) ease-standard hover:text-slate-100"
                >
                  {showLog ? '字幕に戻る' : '会話の全文を見る'}
                </button>
              )}
              {errorId === activeId && (
                <div
                  role="alert"
                  className="flex w-full max-w-3xl flex-col items-center gap-4 rounded-xl border border-red-400/70 bg-red-950/40 px-4 py-4 text-center sm:flex-row sm:text-left"
                >
                  <div className="flex grow flex-col gap-1">
                    <p className="text-body font-bold text-red-200">返答を受け取れませんでした。</p>
                    <p className="text-meta text-slate-300">
                      JARVIS
                      の頭脳（OpenClaw）につながりませんでした。少し待ってから、もう一度送ってください。
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={retry}
                    className="min-h-11 shrink-0 rounded-lg bg-slate-100 px-4 text-meta font-medium text-slate-950 hover:bg-white"
                  >
                    もう一度送る
                  </button>
                </div>
              )}
              {voiceChat.problemText && (
                <p
                  role="alert"
                  className="w-full max-w-3xl rounded-xl border border-amber-300/60 bg-amber-950/40 px-4 py-2 text-center text-meta text-amber-100"
                >
                  {voiceChat.problemText}
                </p>
              )}
              <div className="w-full max-w-3xl">
                <Composer
                  value={input}
                  onChange={setInput}
                  onSend={send}
                  busy={
                    pendingId !== null ||
                    voiceChat.state === 'waiting' ||
                    voiceChat.state === 'speaking'
                  }
                  voiceState={voiceChat.state}
                  partial={partial}
                  onMic={toggleMic}
                />
              </div>
            </div>
          </div>
        </div>
      </main>

      <HistoryPanel
        conversations={conversations}
        activeId={activeId}
        onSelect={select}
        onNew={startNew}
        now={now()}
        open={historyOpen}
        onClose={() => setHistoryOpen(false)}
      />
    </div>
  );
}
