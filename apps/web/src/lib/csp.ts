/**
 * ブラウザに通信先を制限させる設定（CSP: Content-Security-Policy）。next.config.ts の headers で全ページに付ける。
 * 図（mermaid）や返事の Markdown に外を指すものが紛れ込んでも、ブラウザが読み込まない（本当の守り）。
 *
 * つなぐ先: 自分のサーバー（'self'。/api/chat が OpenClaw・tools へ中継する）と、
 * 音声サービス（127.0.0.1 の JARVIS_VOICE_PORT。マイクの音声と読み上げを WebSocket・HTTP でやりとりする予定）だけ
 */

/** 音声サービスの既定のポート（.env.example の JARVIS_VOICE_PORT） */
const DEFAULT_VOICE_PORT = '8710';

type Options = {
  /** 開発時（NODE_ENV=development）か。React のデバッグの eval と、画面の書き換え（HMR）の WebSocket を許す */
  dev: boolean;
  /** 音声サービスのポート。数字でなければ既定の 8710（設定の値をそのまま CSP に入れない） */
  voicePort?: string | undefined;
};

/** CSP の文字列（1 行）を作る */
export function buildCsp({ dev, voicePort }: Options): string {
  const port = voicePort && /^\d{1,5}$/.test(voicePort) ? voicePort : DEFAULT_VOICE_PORT;
  const directives: [string, string[]][] = [
    ['default-src', ["'self'"]],
    // Next.js が HTML に入れる inline の script のため 'unsafe-inline'（nonce は使わない）
    ['script-src', ["'self'", "'unsafe-inline'", ...(dev ? ["'unsafe-eval'"] : [])]],
    // Tailwind・mermaid が入れる style のため 'unsafe-inline'
    ['style-src', ["'self'", "'unsafe-inline'"]],
    ['img-src', ["'self'", 'data:', 'blob:']],
    ['font-src', ["'self'", 'data:']],
    // 読み上げの音声はブラウザで再生する（blob の URL）
    ['media-src', ["'self'", 'blob:']],
    [
      'connect-src',
      [
        "'self'",
        `http://127.0.0.1:${port}`,
        `ws://127.0.0.1:${port}`,
        ...(dev ? ['ws://127.0.0.1:*', 'ws://localhost:*'] : []),
      ],
    ],
    ['object-src', ["'none'"]],
    ['base-uri', ["'self'"]],
    ['form-action', ["'self'"]],
    ['frame-ancestors', ["'none'"]],
  ];
  // http を https に上げる指示（upgrade-insecure-requests）は入れない。127.0.0.1 の http で動かすため
  return directives.map(([name, values]) => `${name} ${values.join(' ')}`).join('; ');
}
