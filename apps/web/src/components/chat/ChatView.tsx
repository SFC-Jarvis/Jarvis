'use client';

import { useEffect, useRef, useState } from 'react';
import {
  type Conversation,
  createConversation,
  createMessage,
  makeTitle,
  sendChat,
} from '@/lib/chat';
import { announcementFor, type CoreMode, coreSizeForArea, tabTitle } from '@/lib/core';
import { browserHistoryStore, type HistoryStore } from '@/lib/history';
import { SHORT_QUERY, SIDEBAR_QUERY, WIDE_QUERY } from '@/lib/layout';
import { browserStorage, loadSidebarOpen, saveSidebarOpen } from '@/lib/prefs';
import { type Suggester, suggestNext } from '@/lib/suggest';
import { createMockVoiceClient, type VoiceClient } from '@/lib/voice';
import { JarvisCore } from '../core/JarvisCore';
import { useElementSize } from '../ui/useElementSize';
import { useMediaQuery } from '../ui/useMediaQuery';
import { ChatHeader } from './ChatHeader';
import { ChatNotices } from './ChatNotices';
import { Composer } from './Composer';
import { ConversationLog } from './ConversationLog';
import { FullToggle } from './FullToggle';
import { HistoryPanel } from './HistoryPanel';
import { MIC_GUARD_MS, useVoiceChat, VOICE_CORE_MODE } from './useVoiceChat';

type Props = {
  /** 会話を送り、返答を返す。テストではモックを渡す */
  sendMessage?: (conversation: Conversation) => Promise<string>;
  newId?: () => string;
  now?: () => Date;
  /** 会話の履歴の保存先。テストではメモリの実装を渡す */
  history?: HistoryStore;
  /** 音声サービスとのやりとり。音声サービスができるまではモック */
  voice?: VoiceClient;
  /** マイクを押してから次の押下を受け付けるまで（ミリ秒）。テストでは 0 にする */
  micGuardMs?: number;
  /** 返事のあとの続きの提案を作る関数（今は決まりで作る。あとで AI に替えられる） */
  suggest?: Suggester;
};

/** モックの音声クライアントは画面ごとに 1 つ */
const defaultVoice = createMockVoiceClient();

/** 案 2（コア）の画面全体。会話の一覧・選択中の会話・送信の状態を持つ */
export function ChatView({
  sendMessage = (c) => sendChat(c),
  newId = () => crypto.randomUUID(),
  now = () => new Date(),
  history,
  voice = defaultVoice,
  micGuardMs = MIC_GUARD_MS,
  suggest = suggestNext,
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
  /** スクリーンリーダーに知らせる状態の変化（U-13・R-E5） */
  const [announce, setAnnounce] = useState('');
  const wide = useMediaQuery(WIDE_QUERY);
  const short = useMediaQuery(SHORT_QUERY);
  const sidebar = useMediaQuery(SIDEBAR_QUERY);
  const menuRef = useRef<HTMLButtonElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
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

  // 広い画面では、前に記録の列を開いていたら開いて始める（狭い画面ではいつも閉じて始める）
  const restored = useRef(false);
  useEffect(() => {
    if (restored.current || !sidebar) return;
    restored.current = true;
    if (loadSidebarOpen(browserStorage())) setHistoryOpen(true);
  }, [sidebar]);

  /** 記録の開閉ボタン。広い画面では開閉を保存する */
  const toggleHistory = () => {
    const next = !historyOpen;
    setHistoryOpen(next);
    if (sidebar) saveSidebarOpen(browserStorage(), next);
  };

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

  const voiceChat = useVoiceChat(voice, { onPartial: setPartial, onMessage: appendTo }, micGuardMs);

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

  // 状態が変わったら、大事なときだけスクリーンリーダーに知らせる（R-E5）
  const prevMode = useRef(mode);
  /** 次の状態の変化が「録音の取り消し」によるものか */
  const canceled = useRef(false);
  useEffect(() => {
    const prev = prevMode.current;
    prevMode.current = mode;
    if (prev === mode) return;
    setAnnounce(announcementFor(prev, mode, canceled.current));
    canceled.current = false;
  }, [mode]);

  /** 録音中なら、話した内容を送らずに取り消し、取り消したことを状態の読み上げで知らせる */
  const cancelRecording = () => {
    canceled.current = true;
    if (!voiceChat.cancel()) canceled.current = false;
  };

  // 録音中は Esc で取り消す（R-E9）。1 回の Esc で 1 つだけ: フォーカスが記録の中なら記録を閉じる側に任せ、
  // それ以外は記録を閉じるより先に（キャプチャ段階で）取り消し、ほかには渡さない（preventDefault）
  const cancelRef = useRef(cancelRecording);
  cancelRef.current = cancelRecording;
  useEffect(() => {
    if (voiceChat.state !== 'listening') return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      if (document.activeElement?.closest('#history-panel')) return;
      e.preventDefault();
      cancelRef.current();
    };
    document.addEventListener('keydown', onKey, true);
    return () => document.removeEventListener('keydown', onKey, true);
  }, [voiceChat.state]);

  // 記録を閉じたり会話を切り替えたりしたあとのフォーカスの移し先（描画が終わってから移す）
  const [focusTarget, setFocusTarget] = useState<{ to: 'menu' | 'log' | 'input' } | null>(null);
  const logBoxRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!focusTarget) return;
    const el =
      focusTarget.to === 'menu'
        ? menuRef.current
        : focusTarget.to === 'input'
          ? inputRef.current
          : logBoxRef.current?.querySelector<HTMLElement>('[role="log"]');
    el?.focus();
  }, [focusTarget]);

  /**
   * 記録を取りやめで閉じる（Esc・空いた場所や外側のクリック）。列として開いていたら閉じたことを保存する。
   * フォーカスは開いたボタン（☰）に戻す。ただし入力欄など本体の部品にあるときは動かさない
   */
  const closeHistory = () => {
    setHistoryOpen(false);
    if (sidebar) saveSidebarOpen(browserStorage(), false);
    const focused = document.activeElement;
    if (!focused || focused === document.body || focused.closest('#history-panel')) {
      setFocusTarget({ to: 'menu' });
    }
  };

  /**
   * 会話を切り替えたあとのフォーカス。記録を列として開いている（広い画面）ときは入力欄へ、列は開いたまま。
   * 狭い画面で重ねて開いた記録から選んだときは、記録を閉じて会話の一覧へ（キーボードが開いて画面が隠れないように）
   */
  const focusAfterSwitch = () => {
    const fromOverlay = historyOpen && !sidebar;
    setFocusTarget({ to: fromOverlay ? 'log' : 'input' });
    if (fromOverlay) setHistoryOpen(false);
  };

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
    focusAfterSwitch();
    if (messages.length === 0) return;
    // 録音中に別の会話へ移るときは、録音を取り消す（前の会話に声が入らないように）
    cancelRecording();
    const conv = createConversation(newId(), now());
    setConversations((list) => [conv, ...list]);
    setActiveId(conv.id);
  };

  const select = (id: string) => {
    setShowLog(false);
    focusAfterSwitch();
    if (id !== activeId) cancelRecording();
    setActiveId(id);
  };

  /** 例を押したら入力欄に入れ、そのまま送ったり直したりできるようにフォーカスを移す */
  const pick = (text: string) => {
    setInput(text);
    inputRef.current?.focus();
  };

  // 返事のあとの続きの提案（オーナーの確認 6）。最後が返事で、待機中のときだけ。Esc で消したら次の返事まで出さない
  const [dismissedId, setDismissedId] = useState<string | null>(null);
  const last = messages.at(-1);
  const suggestion =
    last?.role === 'assistant' && last.id !== dismissedId && mode === 'idle' && pendingId === null
      ? suggest(
          last.content,
          // その会話で自分が送った文をすべて渡す（同じ提案を出さないため）
          messages.filter((m) => m.role === 'user').map((m) => m.content),
        )
      : null;

  /** 会話を全文の形で出すか（全文を開いたとき・広い画面ではいつも） */
  const full = showLog || wide;
  /** 球体を小さくするか（全文を開いたとき・高さが低い画面）。広い画面では全文でも小さくしない */
  const compact = (showLog && !wide) || short;
  /** 記録を左の列として開いているか（広い画面。本体を押し出す） */
  const pushed = historyOpen && sidebar;

  // 球体の大きさは、使える領域（ヘッダーと記録の列を除いた本体）を測って決める（オーナーの確認 3）。
  // 測れないとき（テスト・サーバー側の描画）は globals.css の --core-size に任せる
  const rootRef = useRef<HTMLDivElement>(null);
  const bodyRef = useRef<HTMLElement>(null);
  const area = useElementSize(bodyRef);
  const coreSize = coreSizeForArea(area, { wide, narrow: !sidebar, compact });
  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    if (coreSize === null) root.style.removeProperty('--core-size');
    else root.style.setProperty('--core-size', `${coreSize}px`);
  }, [coreSize]);

  return (
    <div
      ref={rootRef}
      data-state={mode}
      data-compact={compact ? '' : undefined}
      data-sidebar={pushed ? '' : undefined}
      // 画面全体には余白をとらない。ヘッダーは背景の上に直接、記録は左端に接したパネル、
      // 余白は本体（main の .jv-main-frame）だけがとる（オーナーの確認 7）
      className="jv-backdrop flex h-dvh flex-col overflow-hidden text-slate-100"
    >
      <p role="status" className="sr-only">
        {announce}
      </p>
      {/* ヘッダーは一番上に固定し、記録を開いても押しのけない（記録と本体はその下の段に並ぶ） */}
      <ChatHeader
        mode={mode}
        historyOpen={historyOpen}
        onToggleHistory={toggleHistory}
        menuRef={menuRef}
      />
      <div
        className={`grid min-h-0 grow grid-rows-[minmax(0,1fr)] ${
          pushed ? 'grid-cols-[320px_minmax(0,1fr)]' : 'grid-cols-1'
        }`}
      >
        <HistoryPanel
          conversations={conversations}
          activeId={activeId}
          onSelect={select}
          onNew={startNew}
          now={now()}
          open={historyOpen}
          overlay={!sidebar}
          onClose={closeHistory}
        />
        <main
          ref={bodyRef}
          className="jv-depth-content jv-main-frame flex min-h-0 min-w-0 flex-col"
        >
          <div className="flex min-h-0 grow flex-col wide:flex-row">
            <section
              aria-label="JARVIS の状態"
              // 球体の下の余白はとらず、会話の場所を広げる（状態の表示は球体のすぐ下。オーナーの確認 7）
              className="flex shrink-0 flex-col items-center justify-center px-4 pt-2 pb-0 wide:w-9/20 wide:py-6"
            >
              <JarvisCore mode={mode} compact={compact} size={coreSize} />
            </section>

            <div className="flex min-h-0 grow flex-col">
              <div ref={logBoxRef} className="relative flex min-h-0 grow flex-col">
                <ConversationLog key={active?.id} messages={messages} full={full} onPick={pick} />
                {messages.length > 0 && !wide && (
                  <FullToggle open={showLog} onToggle={() => setShowLog((v) => !v)} />
                )}
              </div>
              {/* 入力欄と会話の一覧の間は 12px（オーナーの確認 7 で +8px） */}
              <div className="flex shrink-0 flex-col items-center gap-2 pt-3">
                <ChatNotices
                  sendFailed={errorId === activeId}
                  onRetry={retry}
                  voiceProblem={voiceChat.problemText}
                />
                <div className="w-full max-w-160">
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
                    micLocked={voiceChat.locked}
                    partial={partial}
                    onMic={toggleMic}
                    inputRef={inputRef}
                    suggestion={suggestion ?? undefined}
                    onDismissSuggestion={() => setDismissedId(last?.id ?? null)}
                  />
                </div>
              </div>
            </div>
          </div>
        </main>
      </div>
    </div>
  );
}
