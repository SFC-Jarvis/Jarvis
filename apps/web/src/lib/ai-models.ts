/**
 * 画面に出す AI の名前と、それぞれの良いところ・気をつけること（ブラウザでも使う。サーバー専用の処理は入れない）
 * 仕様: contracts/ai-setup.md
 */
import type { Provider } from './ai-setup';

export type ProviderInfo = {
  name: string;
  /** 短い説明（どこで動くか） */
  where: string;
  pros: string[];
  cons: string[];
};

export const PROVIDER_INFO: Record<Provider, ProviderInfo> = {
  google: {
    name: 'Gemini',
    where: 'Google のクラウドの AI',
    pros: [
      '答えの質が高く、速い',
      '道具（タスク・予定）を正しく使えることが多い',
      'GPU がない PC でも使える',
    ],
    cons: [
      '会話の内容が Google に送られる（無料枠では製品改善に使われることがある）',
      '無料枠は 1 分・1 日あたりの回数と量に上限がある（当たると戻る時刻を知らせる）',
    ],
  },
  ollama: {
    name: 'Ollama',
    where: 'この PC の中の AI',
    pros: ['会話が PC の外に出ない', '費用も回数の上限もない', 'インターネットがなくても話せる'],
    cons: ['答えの質は Gemini より低く、遅いことがある', 'GPU（メモリ 8GB 以上が目安）が要る'],
  },
};

export const otherProvider = (p: Provider): Provider => (p === 'google' ? 'ollama' : 'google');

/**
 * モデルの名前を読みやすくする。
 * google/gemini-3.5-flash-lite → 「Gemini 3.5 Flash Lite」、ollama/qwen3.5:9b → 「qwen3.5:9b」
 */
export function modelName(model: string | null): string | null {
  if (!model) return null;
  const [provider, ...rest] = model.split('/');
  const id = rest.join('/');
  if (!id) return model;
  if (provider === 'google' && id.startsWith('gemini-'))
    return `Gemini ${id
      .slice('gemini-'.length)
      .split('-')
      .map((w) => (/^\d/.test(w) ? w : w.charAt(0).toUpperCase() + w.slice(1)))
      .join(' ')}`;
  return id;
}
