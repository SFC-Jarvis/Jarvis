'use client';

import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { modelName, otherProvider, PROVIDER_INFO } from '@/lib/ai-models';
import type { Provider, SetupStatus } from '@/lib/ai-setup';
import { formatShortRemaining, isLimited } from '@/lib/rate-limit';
import { useRateLimit } from '@/lib/rate-limit-store';
import { type SaveResult, switchModel } from '@/lib/setup-client';
import { useNow } from '../ui/useNow';
import { ModelSwitchDialog } from './ModelSwitchDialog';

type Props = {
  status: SetupStatus;
  /** 切り替えたあとの状態を受け取る */
  onStatus: (status: SetupStatus) => void;
  /** 案内（AI 接続手順書）を開く */
  onOpenGuide: () => void;
  /** 切り替えを頼む。テストではモックを渡す */
  switchTo?: (provider: Provider) => Promise<SaveResult>;
};

/** 札の文字。Gemini はモデルの名前に「Gemini」が入っている */
function chipLabel(active: Provider, model: string | null): string {
  const name = modelName(model);
  if (active === 'google') return name ?? 'Gemini';
  return name ? `Ollama · ${name}` : 'Ollama';
}

/**
 * ヘッダーの、いま使っている AI の札（手順書のボタンの左）。
 * もう一方の AI もつながっていれば、押すと切り替えのポップアップを開く。
 * つながっていなければ、押すと札の下に「先に手順書でつなぐ」と知らせる
 */
export function ModelChip({ status, onStatus, onOpenGuide, switchTo = switchModel }: Props) {
  const [dialog, setDialog] = useState(false);
  const [reminder, setReminder] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const active = status.active;
  const other = active ? otherProvider(active) : null;
  const otherLinked = other === 'google' ? status.gemini.linked : status.ollama.linked;
  // Gemini が上限に当たっている間は、札に残り時間を出す
  const rateLimit = useRateLimit();
  const watching = active === 'google' && rateLimit !== null;
  const now = useNow(watching);
  const limited = watching && isLimited(rateLimit, now);
  const remaining = limited
    ? formatShortRemaining(Date.parse(rateLimit.retryAt) - now.getTime())
    : '';

  // 知らせは、外側を押すか Esc で閉じる
  useEffect(() => {
    if (!reminder) return;
    const onDown = (e: PointerEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setReminder(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setReminder(false);
    document.addEventListener('pointerdown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [reminder]);

  if (!active || !other) return null;
  const label = chipLabel(active, status.model);

  return (
    <div ref={rootRef} className="relative">
      <button
        type="button"
        aria-label={`使っている AI: ${label}${limited ? `（上限に当たっています。あと ${remaining}）` : ''}`}
        aria-haspopup={otherLinked ? 'dialog' : undefined}
        aria-expanded={otherLinked ? dialog : reminder}
        onClick={() => (otherLinked ? setDialog(true) : setReminder((v) => !v))}
        className={`flex h-8 items-center gap-2 rounded-chip px-3 text-caption ring-1 hover:bg-white/5 ${
          limited ? 'text-amber-100 ring-amber-300/50' : 'text-slate-200 ring-white/10'
        }`}
      >
        <span
          aria-hidden="true"
          className={`size-1.5 rounded-full ${
            limited ? 'bg-amber-300' : active === 'google' ? 'bg-sky-300' : 'bg-violet-300'
          }`}
        />
        {/* 狭い画面では AI の種類だけ */}
        <span className="sm:hidden">{PROVIDER_INFO[active].name}</span>
        <span className="hidden sm:inline">{label}</span>
        {limited && (
          <span aria-hidden="true" className="font-mono tracking-mono text-amber-200">
            上限 · {remaining}
          </span>
        )}
      </button>

      {reminder && (
        <div
          role="status"
          className="jv-glass absolute top-full right-0 z-50 mt-2 w-72 space-y-2 rounded-field border border-white/10 p-4 text-meta text-slate-200 [--jv-glass-bg:rgb(13_21_40/0.9)]"
        >
          <p>{`${PROVIDER_INFO[other].name} はまだつながっていません。切り替えるには、先に AI 接続手順書の手順でつないでください。`}</p>
          <button
            type="button"
            onClick={() => {
              setReminder(false);
              onOpenGuide();
            }}
            className="text-sky-300 underline underline-offset-4 hover:text-sky-200"
          >
            手順書を開く
          </button>
        </div>
      )}

      {/* ヘッダーの重なりの順に閉じ込められないよう、ポップアップは body に出す */}
      {dialog &&
        createPortal(
          <ModelSwitchDialog
            status={status}
            switchTo={switchTo}
            onSwitched={(s) => {
              setDialog(false);
              onStatus(s);
            }}
            onClose={() => setDialog(false)}
          />,
          document.body,
        )}
    </div>
  );
}
