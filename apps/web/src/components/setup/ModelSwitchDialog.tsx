'use client';

import { useEffect, useState } from 'react';
import { modelName, PROVIDER_INFO } from '@/lib/ai-models';
import type { Provider, SetupStatus } from '@/lib/ai-setup';
import type { SaveResult } from '@/lib/setup-client';

type Props = {
  status: SetupStatus;
  /** 切り替えを頼む。成功なら新しい状態が返る */
  switchTo: (provider: Provider) => Promise<SaveResult>;
  onSwitched: (status: SetupStatus) => void;
  onClose: () => void;
};

const PROVIDERS: Provider[] = ['google', 'ollama'];

/** モデルの名前（いま使っている AI は status の model、もう一方は既定のモデル） */
function shownModel(p: Provider, status: SetupStatus): string {
  if (status.active === p) return modelName(status.model) ?? PROVIDER_INFO[p].name;
  return p === 'google' ? 'Gemini 3.5 Flash Lite' : 'qwen3.5:9b';
}

/**
 * 使う AI を選ぶポップアップ（両方つながっているときだけ、ヘッダーのモデルの札から開く）。
 * それぞれの良いところ・気をつけることを並べ、選んで「切り替える」を押す。✕・やめる・Esc で閉じる
 */
export function ModelSwitchDialog({ status, switchTo, onSwitched, onClose }: Props) {
  const [selected, setSelected] = useState<Provider>(status.active ?? 'google');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  async function submit() {
    setSaving(true);
    setError(null);
    const r = await switchTo(selected);
    setSaving(false);
    if (r.ok) onSwitched(r.status);
    else setError(r.message);
  }

  return (
    <div className="jv-scrim fixed inset-0 z-50 flex items-center justify-center p-4 sm:p-8">
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="model-title"
        className="jv-glass max-h-[calc(100dvh-2rem)] w-full max-w-4xl space-y-6 overflow-y-auto rounded-field border border-white/10 p-7 text-slate-100 [--jv-glass-bg:rgb(13_21_40/0.82)] [--jv-shadow:var(--depth-header-shadow)] sm:p-9"
      >
        <header className="flex items-start justify-between gap-6">
          <div className="space-y-1.5">
            <h2 id="model-title" className="text-display font-medium">
              使う AI を選ぶ
            </h2>
            <p className="text-body text-slate-400">
              どちらもつながっています。話す内容に合わせて切り替えられます。
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="閉じる"
            className="group/close flex size-11 shrink-0 items-center justify-center rounded-full"
          >
            <span className="jv-raise-ghost flex size-btn-md items-center justify-center rounded-full text-slate-400 group-hover/close:bg-white/5 group-hover/close:text-slate-100">
              ✕
            </span>
          </button>
        </header>

        <div role="radiogroup" aria-label="使う AI" className="grid gap-4 md:grid-cols-2">
          {PROVIDERS.map((p) => {
            const info = PROVIDER_INFO[p];
            const on = selected === p;
            return (
              // biome-ignore lint/a11y/useSemanticElements: 中に一覧を持つカードなので、input の radio ではなく role で選択肢にする
              <button
                key={p}
                type="button"
                role="radio"
                aria-checked={on}
                aria-label={info.name}
                onClick={() => setSelected(p)}
                className={`flex flex-col gap-4 rounded-field p-5 text-left ring-1 transition-colors ${
                  on
                    ? 'bg-sky-400/10 ring-sky-300/60'
                    : 'bg-white/[0.03] ring-white/8 hover:bg-white/[0.05]'
                }`}
              >
                <span className="flex w-full items-start justify-between gap-3">
                  <span className="space-y-0.5">
                    <span className="block text-lead font-medium text-slate-50">{info.name}</span>
                    <span className="block text-meta text-slate-400">
                      {info.where} ・ {shownModel(p, status)}
                    </span>
                  </span>
                  {status.active === p && (
                    <span className="shrink-0 rounded-chip bg-state-listening/15 px-2 py-0.5 text-caption text-emerald-100">
                      使用中
                    </span>
                  )}
                </span>
                <ul className="space-y-1.5 text-meta text-slate-200">
                  {info.pros.map((t) => (
                    <li key={t} className="flex gap-2">
                      <span aria-hidden="true" className="text-state-listening">
                        ＋
                      </span>
                      {t}
                    </li>
                  ))}
                </ul>
                <ul className="space-y-1.5 border-t border-white/8 pt-3 text-meta text-slate-400">
                  {info.cons.map((t) => (
                    <li key={t} className="flex gap-2">
                      <span aria-hidden="true" className="text-amber-300/90">
                        −
                      </span>
                      {t}
                    </li>
                  ))}
                </ul>
              </button>
            );
          })}
        </div>

        {error && (
          <p role="alert" className="text-meta text-rose-300">
            {error}
          </p>
        )}

        <div className="flex justify-end gap-3 border-t border-white/8 pt-5">
          <button
            type="button"
            onClick={onClose}
            className="h-10 rounded-field px-5 text-meta text-slate-300 hover:bg-white/5"
          >
            やめる
          </button>
          <button
            type="button"
            onClick={() => void submit()}
            disabled={saving || selected === status.active}
            className="jv-raise h-10 rounded-field bg-sky-400/20 px-5 text-meta text-sky-50 hover:bg-sky-400/30 disabled:cursor-not-allowed disabled:opacity-40"
          >
            {saving ? '切り替えています…' : `${PROVIDER_INFO[selected].name} に切り替える`}
          </button>
        </div>
      </section>
    </div>
  );
}
