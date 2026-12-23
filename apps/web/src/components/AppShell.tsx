'use client';

import type { SetupStatus } from '@/lib/ai-setup';
import { createApprovalsClient } from '@/lib/approvals-client';
import { ChatView } from './chat/ChatView';
import { GuideButton } from './setup/GuideButton';
import { ModelChip } from './setup/ModelChip';
import { type Guides, NO_GUIDES } from './setup/SetupDialog';
import { SetupGate } from './setup/SetupGate';

/** 承認カード（WEB-6-1）の呼び出し先は画面ごとに 1 つ */
const approvalsClient = createApprovalsClient();

type Props = {
  /** 手順書（docs/guides/gemini-api-key.md・ollama.md の中身） */
  guides?: Guides;
  /** 接続の状態を読む。テストではモックを渡す */
  loadStatus?: (refresh: boolean) => Promise<SetupStatus>;
};

// 画面全体。AI がつながっていれば案 2（コア）のチャット画面（docs/design/chat-screen.md）、
// つながっていなければ設定の案内を出す（contracts/ai-setup.md）。ヘッダーの右端の手順書のボタンからも開ける。その左に、いま使っている AI の札（押すと切り替え）
export function AppShell({ guides = NO_GUIDES, loadStatus }: Props) {
  return (
    <SetupGate guides={guides} loadStatus={loadStatus}>
      {({ openSetup, status, setStatus }) => (
        <ChatView
          approvals={approvalsClient}
          headerAction={
            <>
              <ModelChip status={status} onStatus={setStatus} onOpenGuide={openSetup} />
              <GuideButton onOpen={openSetup} />
            </>
          }
        />
      )}
    </SetupGate>
  );
}
