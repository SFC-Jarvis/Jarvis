'use client';

import { type ReactNode, useCallback, useEffect, useState } from 'react';
import type { SetupStatus } from '@/lib/ai-setup';
import { loadSetupStatus } from '@/lib/setup-client';
import { type Guides, SetupDialog } from './SetupDialog';

type Props = {
  guides: Guides;
  /** チャット。関数なら、案内を開く関数（手順書のボタン用）を受け取る */
  children: ReactNode | ((openSetup: () => void) => ReactNode);
  /** 接続の状態を読む。テストではモックを渡す */
  loadStatus?: (refresh: boolean) => Promise<SetupStatus>;
};

const SWITCHED: Record<'google' | 'ollama', string> = {
  ollama: 'Gemini のキーがないので、Ollama（PC の中の AI）で話します。',
  google: 'Ollama につながらないので、Gemini で話します。',
};

const pill =
  'jv-glass rounded-chip border border-white/10 px-4 py-2 text-meta text-slate-200 [--jv-glass-bg:rgb(13_21_40/0.82)]';

/**
 * AI がつながっていればチャットを、なければ少し暗くしてぼかしたチャットの上に案内を出す（contracts/ai-setup.md）。
 * 後ろの幕はほかのモーダルと同じ .jv-scrim。開発者の PC（previewGuide）では、つながっていても最初に案内を出す。
 * ヘッダーの手順書のボタン（AI 接続手順書）からも同じ案内を開ける。AI が 1 つでもつながっていれば閉じられ、どれもつながっていなければ閉じられない
 */
export function SetupGate({ guides, children, loadStatus = loadSetupStatus }: Props) {
  const [status, setStatus] = useState<SetupStatus | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);
  const [dismissed, setDismissed] = useState(false);
  const [opened, setOpened] = useState(false);

  const check = useCallback(
    async (refresh: boolean) => {
      setChecking(true);
      setError(null);
      try {
        setStatus(await loadStatus(refresh));
      } catch (e) {
        setError(e instanceof Error ? e.message : '状態を確かめられませんでした');
      } finally {
        setChecking(false);
      }
    },
    [loadStatus],
  );

  useEffect(() => {
    void check(false);
  }, [check]);

  // 手順書のボタンから開いたときは、今の状態を確かめ直す（つながらなくなっていれば閉じられない）
  const openSetup = useCallback(() => {
    setOpened(true);
    void check(true);
  }, [check]);
  const close = () => {
    setOpened(false);
    setDismissed(true);
  };

  const showGuide =
    status !== null && (!status.ready || opened || (status.previewGuide && !dismissed));
  const blocked = status === null || error !== null || showGuide;

  return (
    <>
      {/* 案内を出している間、後ろのチャットは見えるが操作できない（ぼかしと暗さは前に重ねる幕で付ける） */}
      <div aria-hidden={blocked || undefined} inert={blocked || undefined}>
        {typeof children === 'function' ? children(openSetup) : children}
      </div>

      {error ? (
        <div className="jv-scrim fixed inset-0 z-50 flex flex-col items-center justify-center gap-3">
          <p role="alert" className={pill}>
            {error}
          </p>
          <button type="button" onClick={() => void check(true)} className={pill}>
            もう一度確かめる
          </button>
        </div>
      ) : status === null ? (
        <div
          className="jv-scrim fixed inset-0 z-50 flex items-center justify-center"
          aria-busy="true"
        >
          <p className={pill}>AI の接続を確かめています…</p>
        </div>
      ) : showGuide ? (
        <SetupDialog
          status={status}
          guides={guides}
          onReady={(s) => {
            setStatus(s);
            close();
          }}
          onRecheck={() => void check(true)}
          checking={checking}
          onClose={status.ready ? close : undefined}
        />
      ) : (
        status.switchedTo && (
          <p role="status" className={`fixed top-3 left-1/2 z-40 -translate-x-1/2 ${pill}`}>
            {SWITCHED[status.switchedTo]}
          </p>
        )
      )}
    </>
  );
}
