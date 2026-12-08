import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { setupConfig } from '@/lib/ai-setup';

/** 手順書の画像の名前。英小文字・数字・ハイフンと .png だけ（ほかの場所のファイルを読ませない） */
const IMAGE_NAME = /^[a-z0-9-]+\.png$/;

// GET /guides/images/<名前> -> docs/guides/images/<名前>（手順書と同じ画像を画面でも使う）
export async function GET(_req: Request, { params }: { params: Promise<{ name: string }> }) {
  const { name } = await params;
  if (!IMAGE_NAME.test(name)) return new Response('Not Found', { status: 404 });
  try {
    const data = await readFile(join(setupConfig().root, 'docs', 'guides', 'images', name));
    return new Response(new Uint8Array(data), {
      headers: { 'content-type': 'image/png', 'cache-control': 'no-cache' },
    });
  } catch {
    return new Response('Not Found', { status: 404 });
  }
}
