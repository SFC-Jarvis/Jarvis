/**
 * 画面（ブラウザ）から、AI の接続の確認とキーの保存を呼ぶ。仕様: contracts/ai-setup.md
 * キーは送るだけで、返事には入っていない
 */
import type { Provider, SetupError, SetupStatus } from './ai-setup';

export type SaveResult = { ok: true; status: SetupStatus } | { ok: false; message: string };

export async function loadSetupStatus(
  refresh = false,
  fetchFn: typeof fetch = fetch,
): Promise<SetupStatus> {
  const res = await fetchFn(`/api/setup/status${refresh ? '?refresh=1' : ''}`, {
    cache: 'no-store',
  });
  if (!res.ok) throw new Error(`状態を確かめられませんでした（${res.status}）`);
  return (await res.json()) as SetupStatus;
}

export async function saveGeminiKey(
  key: string,
  consentFreeTier: boolean,
  fetchFn: typeof fetch = fetch,
): Promise<SaveResult> {
  try {
    const res = await fetchFn('/api/setup/gemini-key', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ key, consentFreeTier }),
    });
    const body = (await res.json()) as SetupStatus | SetupError;
    if (res.ok) return { ok: true, status: body as SetupStatus };
    return { ok: false, message: (body as SetupError).message ?? 'キーを保存できませんでした' };
  } catch {
    return { ok: false, message: '画面のサーバーにつながりませんでした。もう一度お試しください' };
  }
}

/** 使う AI を切り替える（つながっている AI にだけ切り替えられる） */
export async function switchModel(
  provider: Provider,
  fetchFn: typeof fetch = fetch,
): Promise<SaveResult> {
  try {
    const res = await fetchFn('/api/setup/model', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ provider }),
    });
    const body = (await res.json()) as SetupStatus | SetupError;
    if (res.ok) return { ok: true, status: body as SetupStatus };
    return {
      ok: false,
      message: (body as SetupError).message ?? '使う AI を切り替えられませんでした',
    };
  } catch {
    return { ok: false, message: '画面のサーバーにつながりませんでした。もう一度お試しください' };
  }
}
