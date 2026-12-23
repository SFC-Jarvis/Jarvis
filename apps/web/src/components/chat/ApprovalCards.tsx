'use client';

import { useState } from 'react';
import type { ApprovalOutcome, ApprovalsClient } from '@/lib/approvals-client';
import type { PendingAction } from '@/lib/tools-api';

type Props = {
  /** 承認待ち（古い順）。tools の GET /approvals の items */
  items: PendingAction[];
  /** 承認・却下を呼ぶ。テストではモックを渡す */
  client: ApprovalsClient;
};

/**
 * 承認カード（WEB-6-1）。AI が頼まれた追加・変更・削除は、ここで承認するまで実行されない。
 * 入力欄のすぐ上に、承認待ちごとに 1 枚ずつ出す
 */
export function ApprovalCards({ items, client }: Props) {
  if (items.length === 0) return null;
  return (
    <div className="flex w-full max-w-chat flex-col gap-2">
      {items.map((item) => (
        <ApprovalCard key={item.id} item={item} client={client} />
      ))}
    </div>
  );
}

function ApprovalCard({ item, client }: { item: PendingAction; client: ApprovalsClient }) {
  const [busy, setBusy] = useState(false);
  const [outcome, setOutcome] = useState<ApprovalOutcome | null>(null);
  const done = outcome?.ok === true;

  const run = async (call: (id: number) => Promise<ApprovalOutcome>) => {
    setBusy(true);
    try {
      setOutcome(await call(item.id));
    } finally {
      setBusy(false);
    }
  };

  return (
    <fieldset
      aria-label={`確認: ${item.summary}`}
      className="flex flex-col gap-3 rounded-field border border-sky-400/60 bg-slate-900/80 px-4 py-3 sm:flex-row sm:items-center"
    >
      <div className="flex grow flex-col gap-1">
        <p className="text-caption text-sky-300">確認してから実行します</p>
        <p className="text-body text-slate-100">{item.summary}</p>
        {outcome?.ok === true && (
          <p role="status" className="text-meta text-emerald-300">
            {outcome.text}
          </p>
        )}
        {outcome?.ok === false && (
          <p role="alert" className="text-meta text-red-300">
            {outcome.text}
          </p>
        )}
      </div>
      {!done && (
        <div className="flex shrink-0 gap-2">
          <button
            type="button"
            disabled={busy}
            aria-label={`承認: ${item.summary}`}
            onClick={() => void run(client.approve)}
            className="min-h-11 rounded-field bg-slate-100 px-4 text-meta font-medium text-slate-950 hover:bg-white disabled:opacity-50"
          >
            承認
          </button>
          <button
            type="button"
            disabled={busy}
            aria-label={`却下: ${item.summary}`}
            onClick={() => void run(client.reject)}
            className="min-h-11 rounded-field border border-slate-500 px-4 text-meta font-medium text-slate-200 hover:bg-slate-800 disabled:opacity-50"
          >
            却下
          </button>
        </div>
      )}
    </fieldset>
  );
}
