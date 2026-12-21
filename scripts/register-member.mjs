#!/usr/bin/env node
// 担当の登録（依存なし）。setup.sh から使う。
//   node scripts/register-member.mjs set <ID> [--github <ユーザー名>] [--name <名前>]
//     docs/schedule.json の members.<ID> の github・name を書き換える（何も変わらなければ終了コード 1）
//   node scripts/register-member.mjs clean-name <名前>
//     名前を整えて出す（使えない名前なら理由を出して終了コード 1）
//   node scripts/register-member.mjs needs-name <ID>
//     名前が未登録（空か、仮の「メンバーA」）なら終了コード 0、登録済みなら 1
// 名前は /report のファイル名と進捗ページに使う。
// ほかの人の登録の PR と衝突しないよう、ファイル全体は整形し直さず、自分の行だけを書き換える。
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ROOT } from './jarvis.mjs';

const NAME_MAX = 30;

/** 名前がまだ登録されていないか（空、または最初に入っている仮の「メンバー<ID>」） */
export function isPlaceholderName(name, id) {
  return !name || name === `メンバー${id}`;
}

/** 入力された名前を整える。使えない名前ならエラー（message は利用者に見せる日本語） */
export function cleanName(input) {
  const name = String(input ?? '').trim();
  if (!name) throw new Error('名前を入力してください');
  if (/[\r\n\t]/.test(name)) throw new Error('名前に改行やタブは使えません');
  if ([...name].length > NAME_MAX) throw new Error(`名前は ${NAME_MAX} 文字までにしてください`);
  return name;
}

/** schedule.json の文字列の、members.<id> の github・name だけを書き換えた文字列を返す */
export function registerMember(text, id, { github, name }) {
  const block = new RegExp(`("${id}": \\{)([^}]*)(\\})`);
  const m = text.match(block);
  if (!m) throw new Error(`docs/schedule.json に members.${id} がありません`);
  let body = m[2];
  const put = (key, value) => {
    if (value === undefined) return;
    const field = new RegExp(`("${key}": )"(?:[^"\\\\]|\\\\.)*"`);
    if (!field.test(body)) throw new Error(`members.${id} に ${key} がありません`);
    body = body.replace(field, (_all, head) => `${head}${JSON.stringify(value)}`);
  };
  put('github', github);
  put('name', name);
  if (body === m[2]) throw new Error(`members.${id} は変わりません`);
  const out = text.replace(block, `$1${body.replaceAll('$', '$$$$')}$3`);
  JSON.parse(out); // 壊れた JSON を書かない
  return out;
}

function main(argv) {
  const [cmd, id] = argv;
  const file = join(ROOT, 'docs/schedule.json');
  const text = readFileSync(file, 'utf8');
  if (cmd === 'clean-name') {
    console.log(cleanName(argv[1]));
    return;
  }
  if (cmd === 'needs-name') {
    const name = JSON.parse(text).members?.[id]?.name;
    process.exit(isPlaceholderName(name, id) ? 0 : 1);
  }
  if (cmd === 'set' && id) {
    const opt = (flag) => {
      const i = argv.indexOf(flag);
      return i > 0 ? argv[i + 1] : undefined;
    };
    const name = opt('--name');
    const out = registerMember(text, id, {
      github: opt('--github'),
      name: name === undefined ? undefined : cleanName(name),
    });
    writeFileSync(file, out);
    return;
  }
  console.error(
    '使い方: node scripts/register-member.mjs set <ID> [--github G] [--name N] | clean-name <名前> | needs-name <ID>',
  );
  process.exit(2);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    main(process.argv.slice(2));
  } catch (e) {
    console.error(e.message);
    process.exit(1);
  }
}
