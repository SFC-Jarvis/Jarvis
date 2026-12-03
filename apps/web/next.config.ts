import type { NextConfig } from 'next';
import { buildCsp } from './src/lib/csp';

const nextConfig: NextConfig = {
  // MVP は localhost でのみ動かす（外部公開しない）
  poweredByHeader: false,
  // ブラウザに通信先を制限させる（CSP。中身と理由は src/lib/csp.ts）
  async headers() {
    return [
      {
        source: '/:path*',
        headers: [
          {
            key: 'Content-Security-Policy',
            value: buildCsp({
              dev: process.env.NODE_ENV === 'development',
              voicePort: process.env.JARVIS_VOICE_PORT,
            }),
          },
        ],
      },
    ];
  },
};

export default nextConfig;
