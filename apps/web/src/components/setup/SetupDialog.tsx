'use client';

import { type FormEvent, type ReactNode, useEffect, useState } from 'react';
import type { OllamaReason, Provider, SetupStatus } from '@/lib/ai-setup';
import { parseMarkdown, toSteps } from '@/lib/guide-markdown';
import { type SaveResult, saveGeminiKey } from '@/lib/setup-client';
import { usePauseBehindModal } from '../ui/modal-pause';
import { InlineText } from './GuideMarkdown';
import { GuideModal } from './GuideModal';

/** 手順書（docs/guides/ の Markdown） */
export type Guides = { gemini: string; ollama: string };
export const NO_GUIDES: Guides = { gemini: '', ollama: '' };

type Props = {
  status: SetupStatus;
  guides: Guides;
  onReady: (status: SetupStatus) => void;
  onRecheck: () => void;
  checking: boolean;
  /** AI が 1 つでもつながっているときだけ渡す。閉じてチャットへ進む */
  onClose?: () => void;
  saveKey?: (key: string, consent: boolean) => Promise<SaveResult>;
};

type Tab = 'gemini' | 'ollama';

const OLLAMA_REASON: Record<OllamaReason, string> = {
  unreachable: 'Ollama が動いていません',
  model_missing: 'Ollama は動いていますが、モデルがありません',
  not_configured: 'OpenClaw に Ollama の設定がありません',
};

/** 詳しい手順のモーダルの題名。Gemini は画面の画像つき、Ollama はコマンドだけなので画像なし */
const FULL_GUIDE: Record<Tab, string> = {
  gemini: '画像つきの手順',
  ollama: '詳しい手順',
};

const sectionLabel = 'font-mono text-caption tracking-caps text-slate-400';
const sidePanel = 'space-y-4 self-start rounded-field bg-white/[0.03] p-6 ring-1 ring-white/8';

function StepCard({ n, title, children }: { n: number; title: string; children: ReactNode }) {
  return (
    <li className="flex gap-4 rounded-field bg-white/[0.03] px-5 py-4 ring-1 ring-white/8">
      <span
        aria-hidden="true"
        className="flex size-btn-sm shrink-0 items-center justify-center rounded-full font-mono text-caption text-sky-200 ring-1 ring-sky-300/40"
      >
        {n}
      </span>
      <div className="min-w-0 space-y-1">
        <p className="text-body font-medium text-slate-100">{title}</p>
        <p className="text-meta text-slate-400">{children}</p>
      </div>
    </li>
  );
}

function chipText(linked: boolean, inUse: boolean): string {
  if (!linked) return '未設定';
  return inUse ? '使用中' : 'つながっています';
}

function Chip({ label, linked, inUse }: { label: string; linked: boolean; inUse: boolean }) {
  return (
    <span className="inline-flex h-7 items-center gap-1.5 rounded-chip px-2.5 text-caption text-slate-300 ring-1 ring-white/10">
      <span
        aria-hidden="true"
        className={`size-1.5 rounded-full ${linked ? 'bg-state-listening' : 'bg-slate-500'}`}
      />
      {label}: {chipText(linked, inUse)}
    </span>
  );
}

/** 状態の印の横に置く、接続を確かめ直すボタン（↻ と短い説明） */
function RecheckButton({ onClick, checking }: { onClick: () => void; checking: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={checking}
      aria-label="接続を確かめ直す"
      className="inline-flex h-7 items-center gap-1.5 rounded-chip px-2 text-caption text-slate-300 hover:bg-white/5 hover:text-slate-100 disabled:opacity-60"
    >
      <svg
        aria-hidden="true"
        width="14"
        height="14"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        className={checking ? 'animate-spin motion-reduce:animate-none' : undefined}
      >
        <path d="M21 12a9 9 0 1 1-2.64-6.36" />
        <path d="M21 3v6h-6" />
      </svg>
      <span aria-hidden="true">{checking ? '確かめています…' : '接続を確かめ直す'}</span>
    </button>
  );
}

function FullGuideButton({ tab, onOpen }: { tab: Tab; onOpen: () => void }) {
  return (
    <button
      type="button"
      onClick={onOpen}
      className="text-meta text-sky-300 underline underline-offset-4 hover:text-sky-200"
    >
      {FULL_GUIDE[tab]}
    </button>
  );
}

function ollamaText(status: SetupStatus): string {
  if (status.ollama.linked) return 'つながっています';
  return status.ollama.reason ? OLLAMA_REASON[status.ollama.reason] : 'まだ確かめていません';
}

/**
 * ぼかしたチャットの上に出す、AI をつなぐための案内（contracts/ai-setup.md）。
 * 最初の設定にも、ヘッダーの手順書のボタン（AI 接続手順書）からのつなぎ直しにも使う。キーは置き換えられるが、消せない
 */
export function SetupDialog({
  status,
  guides,
  onReady,
  onRecheck,
  checking,
  onClose,
  saveKey = saveGeminiKey,
}: Props) {
  const [tab, setTab] = useState<Tab>(
    !status.gemini.linked && status.ollama.linked ? 'ollama' : 'gemini',
  );
  const [key, setKey] = useState('');
  usePauseBehindModal();
  const [consent, setConsent] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fullGuide, setFullGuide] = useState<Tab | null>(null);
  const gemini = toSteps(parseMarkdown(guides.gemini));
  const ollama = toSteps(parseMarkdown(guides.ollama));
  const replacing = status.gemini.linked;

  // Esc は、詳しい手順を開いていればそれを閉じ、なければ（閉じられるときだけ）案内を閉じる
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (fullGuide) setFullGuide(null);
      else onClose?.();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [fullGuide, onClose]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    const r = await saveKey(key, consent);
    setSaving(false);
    if (r.ok) {
      setKey('');
      onReady(r.status);
    } else setError(r.message);
  }

  const tabClass = (t: Tab) =>
    `h-8 rounded-chip px-3.5 text-meta transition-colors ${
      tab === t ? 'bg-sky-400/15 text-sky-50' : 'text-slate-400 hover:text-slate-200'
    }`;
  const inUse = (p: Provider) => status.active === p;
  let submitLabel = replacing ? '置き換える' : '保存してはじめる';
  if (saving) submitLabel = '確かめています…';

  return (
    <div className="jv-scrim fixed inset-0 z-50 flex items-center justify-center p-4 sm:p-8">
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="setup-title"
        inert={fullGuide !== null || undefined}
        className="jv-glass max-h-[calc(100dvh-2rem)] w-full max-w-5xl space-y-7 overflow-y-auto rounded-field border border-white/10 p-7 text-slate-100 [--jv-glass-bg:rgb(13_21_40/0.82)] [--jv-shadow:var(--depth-header-shadow)] sm:p-10"
      >
        <header className="flex items-start justify-between gap-6">
          <div className="space-y-1.5">
            <p className="font-mono text-caption tracking-caps text-sky-300/80">SETUP</p>
            <h2 id="setup-title" className="text-display font-medium">
              JARVIS を使う準備
            </h2>
            <p className="text-body text-slate-400">
              {status.ready
                ? 'つないだ AI を確かめたり、Gemini のキーを置き換えたりできます。'
                : '考えるための AI を 1 つつなぐと、会話を始められます。'}
            </p>
          </div>
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              aria-label="案内を閉じる"
              className="group/close flex size-11 shrink-0 items-center justify-center rounded-full"
            >
              <span className="jv-raise-ghost flex size-btn-md items-center justify-center rounded-full text-slate-400 group-hover/close:bg-white/5 group-hover/close:text-slate-100">
                ✕
              </span>
            </button>
          )}
        </header>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div
            role="tablist"
            aria-label="つなぐ AI"
            className="flex gap-1 rounded-field bg-black/20 p-1 ring-1 ring-white/8"
          >
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'gemini'}
              onClick={() => setTab('gemini')}
              className={tabClass('gemini')}
            >
              Gemini（おすすめ）
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'ollama'}
              onClick={() => setTab('ollama')}
              className={tabClass('ollama')}
            >
              Ollama（PC の中）
            </button>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Chip label="Gemini" linked={status.gemini.linked} inUse={inUse('google')} />
            <Chip label="Ollama" linked={status.ollama.linked} inUse={inUse('ollama')} />
            <RecheckButton onClick={onRecheck} checking={checking} />
          </div>
        </div>

        {tab === 'gemini' ? (
          <div
            role="tabpanel"
            aria-label="Gemini"
            className="grid gap-8 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]"
          >
            <div className="space-y-4">
              <p className={sectionLabel}>キーの作り方</p>
              <ol className="space-y-3">
                {gemini.steps.map((s, i) => (
                  <StepCard key={s.title} n={i + 1} title={s.title}>
                    <InlineText nodes={s.body} />
                  </StepCard>
                ))}
              </ol>
              <FullGuideButton tab="gemini" onOpen={() => setFullGuide('gemini')} />
            </div>

            <form onSubmit={submit} className={sidePanel}>
              <p className={sectionLabel}>{replacing ? 'キーを置き換える' : 'キーを貼る'}</p>
              {replacing && (
                <p className="rounded-field bg-state-listening/10 px-4 py-3 text-meta text-emerald-100">
                  保存済みのキーがあります（
                  {status.gemini.via === 'plaintext' ? 'OpenClaw に平文で保存' : 'OS の保管庫'}
                  ）。新しいキーを保存すると置き換わります。AI
                  がつながらなくならないよう、キーを消すことはできません。
                </p>
              )}
              <input
                type="password"
                aria-label="Gemini の API キー"
                placeholder={replacing ? '新しいキーを貼る' : 'ここにキーを貼る'}
                autoComplete="off"
                spellCheck={false}
                value={key}
                onChange={(e) => setKey(e.target.value)}
                className="h-11 w-full rounded-field bg-black/30 px-4 text-body text-slate-100 ring-1 ring-white/12 outline-none placeholder:text-slate-500 focus:ring-focus/70"
              />
              <label className="flex items-start gap-2.5 text-meta text-slate-300">
                <input
                  type="checkbox"
                  checked={consent}
                  onChange={(e) => setConsent(e.target.checked)}
                  className="mt-1 accent-sky-300"
                />
                <span>
                  無料枠では、送った会話が Google
                  の製品改善に使われ、人が読むこともあることに同意します
                </span>
              </label>
              <button
                type="submit"
                disabled={!consent || !key.trim() || saving}
                className="jv-raise h-10 w-full rounded-field bg-sky-400/20 px-5 text-meta text-sky-50 hover:bg-sky-400/30 disabled:cursor-not-allowed disabled:opacity-40"
              >
                {submitLabel}
              </button>
              {error && (
                <p role="alert" className="text-meta text-rose-300">
                  {error}
                </p>
              )}
              {gemini.notes[0] && (
                <p className="border-t border-white/8 pt-4 text-caption text-amber-200/90">
                  <InlineText nodes={gemini.notes[0]} />
                </p>
              )}
              <p className="text-caption text-slate-500">
                キーはこの PC の保管庫にだけ保存し、画面には出しません。秘密の話は Ollama
                に切り替えて話せます。
              </p>
            </form>
          </div>
        ) : (
          <div
            role="tabpanel"
            aria-label="Ollama"
            className="grid gap-8 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]"
          >
            <div className="space-y-4">
              <p className={sectionLabel}>つなぎ方</p>
              <ol className="space-y-3">
                {ollama.steps.map((s, i) => (
                  <StepCard key={s.title} n={i + 1} title={s.title}>
                    <InlineText nodes={s.body} />
                  </StepCard>
                ))}
              </ol>
              <FullGuideButton tab="ollama" onOpen={() => setFullGuide('ollama')} />
            </div>
            <div className={sidePanel}>
              <p className={sectionLabel}>PC の中の AI</p>
              {ollama.intro.length > 0 && (
                <p className="text-meta text-slate-300">
                  <InlineText nodes={ollama.intro} />
                </p>
              )}
              <p
                className={`rounded-field px-4 py-3 text-meta ${
                  status.ollama.linked
                    ? 'bg-state-listening/10 text-emerald-100'
                    : 'bg-amber-300/10 text-amber-100'
                }`}
              >
                {ollamaText(status)}
              </p>
              {ollama.notes[0] && (
                <p className="border-t border-white/8 pt-4 text-caption text-amber-200/90">
                  <InlineText nodes={ollama.notes[0]} />
                </p>
              )}
            </div>
          </div>
        )}

        {onClose && (
          <div className="flex justify-end border-t border-white/8 pt-5">
            <button
              type="button"
              onClick={onClose}
              className="jv-raise h-10 rounded-field bg-sky-400/15 px-5 text-meta text-sky-50 hover:bg-sky-400/25"
            >
              チャットへ進む
            </button>
          </div>
        )}
      </section>

      {fullGuide && (
        <GuideModal
          title={FULL_GUIDE[fullGuide]}
          markdown={guides[fullGuide]}
          onClose={() => setFullGuide(null)}
        />
      )}
    </div>
  );
}
