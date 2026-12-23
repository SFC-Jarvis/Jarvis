'use client';

import { type ReactNode, useEffect, useRef, useState } from 'react';
import type { ApprovalsClient } from '@/lib/approvals-client';
import {
  type Conversation,
  createConversation,
  createMessage,
  makeTitle,
  RateLimitError,
  sendChat,
} from '@/lib/chat';
import { announcementFor, type CoreMode, coreSizeForArea, tabTitle } from '@/lib/core';
import { browserHistoryStore, type HistoryStore } from '@/lib/history';
import { MEDIUM_QUERY, SHORT_QUERY, SIDEBAR_QUERY, WIDE_QUERY } from '@/lib/layout';
import { publishRateLimit, useRateLimit } from '@/lib/rate-limit-store';
import { type Suggester, suggestNext } from '@/lib/suggest';
import { noTitle } from '@/lib/title';
import type { PendingAction } from '@/lib/tools-api';
import { createMockVoiceClient, type VoiceClient } from '@/lib/voice';
import { JarvisCore } from '../core/JarvisCore';
import { useElementSize } from '../ui/useElementSize';
import { useMediaQuery } from '../ui/useMediaQuery';
import { ApprovalCards } from './ApprovalCards';
import { ChatHeader } from './ChatHeader';
import { ChatNotices } from './ChatNotices';
import { Composer } from './Composer';
import { ConversationLog } from './ConversationLog';
import { FullToggle } from './FullToggle';
import { HistoryPanel } from './HistoryPanel';
import { Logo } from './Logo';
import { MIC_GUARD_MS, useVoiceChat, VOICE_CORE_MODE } from './useVoiceChat';

type Props = {
  /** 会話を送り、返答を返す。signal で止める（オーナーの確認 9）。テストではモックを渡す */
  sendMessage?: (conversation: Conversation, signal?: AbortSignal) => Promise<string>;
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
  /** 最初の発言から、要約した会話の題名を作る（オーナーの確認 11）。作れなければ null。既定は頼まない（noTitle。B の判断）。テストではモックを渡す */
  titleFor?: (conversationId: string, text: string) => Promise<string | null>;
  /** ヘッダーの右端に置く操作（AI 接続手順書のボタン） */
  headerAction?: ReactNode;
  /** 承認待ちの一覧・承認・却下（WEB-6-1）。渡さなければ承認カードを出さない。テストではモックを渡す */
  approvals?: ApprovalsClient;
};

/** モックの音声クライアントは画面ごとに 1 つ */
const defaultVoice = createMockVoiceClient();

/** 案 2（コア）の画面全体。会話の一覧・選択中の会話・送信の状態を持つ */
export function ChatView({
  sendMessage = (c, signal) => sendChat(c, fetch, signal),
  newId = () => crypto.randomUUID(),
  now = () => new Date(),
  history,
  voice = defaultVoice,
  micGuardMs = MIC_GUARD_MS,
  suggest = suggestNext,
  titleFor = noTitle,
  headerAction,
  approvals,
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
  /** 返答が AI の上限で止まったときの知らせ（ヘッダーの札とも共有する） */
  const rateLimit = useRateLimit();
  /** 返事を待つのを止めた会話（「止めました」を出す。オーナーの確認 9） */
  const [stoppedId, setStoppedId] = useState<string | null>(null);
  /** 待っている返事を止めるためのもの */
  const abortRef = useRef<AbortController | null>(null);
  const [showLog, setShowLog] = useState(false);
  /** 狭い画面で記録を重ねて開いているか（広い画面の記録はいつも列として出す。オーナーの確認 8） */
  const [historyOpen, setHistoryOpen] = useState(false);
  /** スクリーンリーダーに知らせる状態の変化（U-13・R-E5） */
  const [announce, setAnnounce] = useState('');
  // 承認待ち（WEB-6-1）。開いたときと、返答が届くたびに取り直す
  const [pendingActions, setPendingActions] = useState<PendingAction[]>([]);
  const refreshApprovals = async () => {
    if (!approvals) return;
    try {
      setPendingActions(await approvals.list());
    } catch (e) {
      // 取れなくても会話は続けられる。原因は開発者向けにコンソールへ
      console.error('承認待ちを取れませんでした', e);
    }
  };
  const refreshApprovalsRef = useRef(refreshApprovals);
  refreshApprovalsRef.current = refreshApprovals;
  useEffect(() => {
    void refreshApprovalsRef.current();
  }, []);
  const wide = useMediaQuery(WIDE_QUERY);
  const short = useMediaQuery(SHORT_QUERY);
  const sidebar = useMediaQuery(SIDEBAR_QUERY);
  const medium = useMediaQuery(MEDIUM_QUERY);
  const menuRef = useRef<HTMLButtonElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  /** 題名を AI に頼んだ会話（1 つの会話で 1 回だけ。保存してあった会話も入れる） */
  const titled = useRef(new Set<string>());
  /** 読み込みが終わった保存先。null の間は保存しない */
  const [store, setStore] = useState<HistoryStore | null>(null);

  // 保存した会話は表示のあとで読み込む（サーバー側の描画と食い違わないように）。
  // 今の空の会話はそのまま開き、前の会話は会話の記録に並べる
  useEffect(() => {
    const s = history ?? browserHistoryStore();
    const saved = s.load();
    // 前の会話の題名は作り直さない
    for (const c of saved) titled.current.add(c.id);
    // 会話の一覧と保存先を同じ描画で反映し、読み込んだ会話を含めた一覧から保存を始める
    setStore(() => s);
    if (saved.length > 0) {
      setConversations((list) => [
        ...list,
        ...saved.filter((c) => !list.some((x) => x.id === c.id)),
      ]);
    }
  }, [history]);

  // 最初の発言が入った会話は、返事と並行して要約の題名を頼む（オーナーの確認 11）。
  // 届くまでは最初の発言が仮の題名。届いたら、仮の題名のままのときだけ置き換える。声で話した発言も同じ
  const titleForRef = useRef(titleFor);
  titleForRef.current = titleFor;
  useEffect(() => {
    for (const c of conversations) {
      const first = c.messages.find((m) => m.role === 'user');
      if (!first || titled.current.has(c.id)) continue;
      titled.current.add(c.id);
      const provisional = makeTitle(first.content);
      void titleForRef.current(c.id, first.content).then((title) => {
        if (title === null) return;
        setConversations((list) =>
          list.map((x) => (x.id === c.id && x.title === provisional ? { ...x, title } : x)),
        );
      });
    }
  }, [conversations]);

  // 読み込みが終わってから保存する（開いた直後に空で上書きしない）
  useEffect(() => {
    store?.save(conversations);
  }, [store, conversations]);

  // 広い画面に広げたら、重ねて開いていた記録は閉じたことにする（列はいつも出ている。狭く戻しても重ねて開かない）
  useEffect(() => {
    if (sidebar) setHistoryOpen(false);
  }, [sidebar]);
  /** 記録を重ねて開いているか（狭い画面だけ） */
  const modalHistory = historyOpen && !sidebar;
  /** 狭い画面のヘッダーの小さなボタンで、記録を重ねて開閉する */
  const toggleHistory = () => setHistoryOpen((v) => !v);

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

  // 録音中は Esc で取り消す（R-E9）。1 回の Esc で 1 つだけ: 重ねて開いた記録の中にフォーカスがあれば記録を閉じる側に任せ、
  // それ以外は記録を閉じるより先に（キャプチャ段階で）取り消し、ほかには渡さない（preventDefault）。
  // 広い画面の記録の列は閉じないので、列の中にフォーカスがあっても取り消す（オーナーの確認 8）
  const cancelRef = useRef(cancelRecording);
  cancelRef.current = cancelRecording;
  const modalRef = useRef(modalHistory);
  modalRef.current = modalHistory;
  useEffect(() => {
    if (voiceChat.state !== 'listening') return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      if (modalRef.current && document.activeElement?.closest('#history-panel')) return;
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
   * 重ねて開いた記録を取りやめで閉じる（Esc・空いた場所や外側のクリック）。
   * フォーカスは開いたボタンに戻す。ただし入力欄など本体の部品にあるときは動かさない
   */
  const closeHistory = () => {
    setHistoryOpen(false);
    const focused = document.activeElement;
    if (!focused || focused === document.body || focused.closest('#history-panel')) {
      setFocusTarget({ to: 'menu' });
    }
  };

  /**
   * 会話を切り替えたあとのフォーカス。広い画面の列から選んだときは入力欄へ。
   * 狭い画面で重ねて開いた記録から選んだときは、記録を閉じて会話の一覧へ（キーボードが開いて画面が隠れないように）
   */
  const focusAfterSwitch = () => {
    const fromOverlay = modalHistory;
    setFocusTarget({ to: fromOverlay ? 'log' : 'input' });
    if (fromOverlay) setHistoryOpen(false);
  };

  const request = async (conv: Conversation) => {
    const controller = new AbortController();
    abortRef.current = controller;
    setPendingId(conv.id);
    setErrorId(null);
    setStoppedId(null);
    try {
      const reply = await sendMessage(conv, controller.signal);
      // 止めたあとに届いた返事は足さない
      if (!controller.signal.aborted) {
        appendTo(conv.id, 'assistant', reply);
        publishRateLimit(null);
        void refreshApprovals();
      }
    } catch (e) {
      // 止めたのは失敗ではない（「止めました」は stop が出す）
      if (controller.signal.aborted) return;
      // 原因は開発者向けにコンソールへ。画面には日本語の文言だけを出す
      console.error('返答を受け取れませんでした', e);
      publishRateLimit(e instanceof RateLimitError ? e.info : null);
      setErrorId(conv.id);
    } finally {
      if (abortRef.current === controller) {
        abortRef.current = null;
        setPendingId(null);
      }
    }
  };

  /** 待っている返事を止める（「止める」・Esc・編集。オーナーの確認 9）。自分の発言は残す */
  const stop = () => {
    const controller = abortRef.current;
    if (!controller) return;
    abortRef.current = null;
    controller.abort();
    setStoppedId(pendingId);
    setPendingId(null);
  };

  // 返事を待っている間は Esc で止める。重ねて開いた記録の中にフォーカスがあれば、記録を閉じる側に任せる
  const stopRef = useRef(stop);
  stopRef.current = stop;
  useEffect(() => {
    if (pendingId === null) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      if (modalRef.current && document.activeElement?.closest('#history-panel')) return;
      e.preventDefault();
      stopRef.current();
    };
    document.addEventListener('keydown', onKey, true);
    return () => document.removeEventListener('keydown', onKey, true);
  }, [pendingId]);

  /**
   * 送った文を直す（オーナーの確認 9）。待っている返事があれば先に止め、その発言と、それより後ろ（返事）を
   * 会話から外して、文を入力欄に戻す
   */
  const edit = (id: string) => {
    if (!active) return;
    const at = active.messages.findIndex((m) => m.id === id);
    const target = active.messages[at];
    if (!target) return;
    if (pendingId === active.id) stop();
    replace({ ...active, messages: active.messages.slice(0, at) });
    setInput(target.content);
    setStoppedId(null);
    setErrorId(null);
    setFocusTarget({ to: 'input' });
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
  /** 記録を左の列として出しているか（広い画面ではいつも。本体を押し出す。オーナーの確認 8） */
  const pushed = sidebar;

  // 球体の大きさは、使える領域（ヘッダーと記録の列を除いた本体）を測って決める（オーナーの確認 3）。
  // 測れないとき（テスト・サーバー側の描画）は globals.css の --core-size に任せる
  const rootRef = useRef<HTMLDivElement>(null);
  const bodyRef = useRef<HTMLElement>(null);
  const area = useElementSize(bodyRef);
  const coreSize = coreSizeForArea(area, { wide, narrow: !medium, compact });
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
      // 余白は本体（main の .jv-main-frame）だけがとる（オーナーの確認 7）。
      // 広い画面は「記録の列（一番上にロゴ）｜本体の列（上に右上のボタン類）」の 2 列（オーナーの確認 8）
      className={`jv-backdrop grid h-dvh grid-rows-[minmax(0,1fr)] overflow-hidden text-slate-100 ${
        pushed ? 'grid-cols-[320px_minmax(0,1fr)]' : 'grid-cols-1'
      }`}
    >
      <p role="status" className="sr-only">
        {announce}
      </p>
      <HistoryPanel
        conversations={conversations}
        activeId={activeId}
        onSelect={select}
        onNew={startNew}
        now={now()}
        open={historyOpen}
        overlay={!sidebar}
        onClose={closeHistory}
        brand={<Logo />}
      />
      <div className="flex min-h-0 min-w-0 flex-col">
        {/* 本体の上の行。狭い画面だけロゴと記録を開く小さなボタンを出す（広い画面のロゴは記録の列の一番上） */}
        <ChatHeader
          mode={mode}
          menu={sidebar ? undefined : { open: historyOpen, onToggle: toggleHistory, ref: menuRef }}
          actions={headerAction}
        />
        <main
          ref={bodyRef}
          // grow: 本体は残りの高さをすべて使う。中身（空の会話・会話あり）で高さが変わらないので、入力欄はいつも下、
          // 測る大きさ（球体の大きさ）も同じ画面なら一定（オーナーの確認 9）
          className="jv-depth-content jv-main-frame flex min-h-0 min-w-0 grow flex-col"
        >
          {/* 中身（図・表・コード）の幅で列を広げないよう、本体の中の flex の子にはすべて min-w-0 を付ける（はみ出しは箱の中のスクロール） */}
          <div className="flex min-h-0 min-w-0 grow flex-col wide:flex-row">
            <section
              aria-label="JARVIS の状態"
              // 球体の下の余白はとらず、会話の場所を広げる（状態の表示は球体のすぐ下。オーナーの確認 7）。
              // 2 列のときは、本体の上の空いた行（56px）のぶん中央を 12px 上げる（上 12px・下 36px）
              className="flex shrink-0 flex-col items-center justify-center px-4 pt-2 pb-0 wide:w-2/5 wide:pt-3 wide:pb-9"
            >
              <JarvisCore mode={mode} compact={compact} size={coreSize} />
            </section>

            <div className="flex min-h-0 min-w-0 grow flex-col">
              <div ref={logBoxRef} className="relative flex min-h-0 min-w-0 grow flex-col">
                <ConversationLog
                  key={active?.id}
                  messages={messages}
                  full={full}
                  onPick={pick}
                  onEdit={edit}
                />
                {messages.length > 0 && !wide && (
                  <FullToggle open={showLog} onToggle={() => setShowLog((v) => !v)} />
                )}
              </div>
              {/* 入力欄と会話の一覧の間は 12px（オーナーの確認 7 で +8px）。768px 以上では左右を一覧と同じ px-4 にして端をそろえ、狭い画面では入力欄を本体の幅いっぱいにする（確認 9） */}
              {/* 768px 以上では、入力欄の上の案内の行（20px）が一覧との間を取るので上の余白は 0（オーナーの確認 12） */}
              <div className="flex shrink-0 flex-col items-center gap-2 pt-3 md:px-4 md:pt-0">
                {approvals && <ApprovalCards items={pendingActions} client={approvals} />}
                <ChatNotices
                  sendFailed={errorId === activeId}
                  rateLimit={rateLimit}
                  onRetry={retry}
                  voiceProblem={voiceChat.problemText}
                  stopped={stoppedId !== null && stoppedId === activeId}
                />
                <div className="w-full max-w-chat">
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
                    history={messages.filter((m) => m.role === 'user').map((m) => m.content)}
                    stoppable={pendingId !== null && pendingId === activeId}
                    onStop={stop}
                    micProblem={voiceChat.problem}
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
