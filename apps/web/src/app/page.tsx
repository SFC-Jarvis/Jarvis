import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { AppShell } from '@/components/AppShell';
import { setupConfig } from '@/lib/ai-setup';

/** 手順書を読む（リポジトリの docs/guides にある。なければ空） */
async function readGuide(name: string): Promise<string> {
  try {
    return await readFile(join(setupConfig().root, 'docs', 'guides', name), 'utf8');
  } catch {
    return '';
  }
}

export default async function Home() {
  const [gemini, ollama] = await Promise.all([
    readGuide('gemini-api-key.md'),
    readGuide('ollama.md'),
  ]);
  return <AppShell guides={{ gemini, ollama }} />;
}
