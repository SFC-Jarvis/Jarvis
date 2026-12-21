import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { test } from 'node:test';
import { ROOT } from './jarvis.mjs';
import { cleanName, isPlaceholderName, registerMember } from './register-member.mjs';

const SCHEDULE = `{
  "members": {
    "A": {
      "name": "メンバーA",
      "github": ""
    },
    "C": {
      "name": "Sota",
      "github": "1110soda"
    },
    "B": {
      "name": "メンバーB",
      "github": "jyuki20050511"
    }
  }
}
`;

test('名前が空か仮の「メンバーA」なら、まだ登録していない', () => {
  assert.equal(isPlaceholderName('メンバーA', 'A'), true);
  assert.equal(isPlaceholderName('', 'A'), true);
  assert.equal(isPlaceholderName(undefined, 'A'), true);
  assert.equal(isPlaceholderName('Sota', 'C'), false);
});

test('名前の前後の空白を除き、空・長すぎ・改行は断る', () => {
  assert.equal(cleanName('  Kairi  '), 'Kairi');
  assert.throws(() => cleanName('   '), /名前を入力/);
  assert.throws(() => cleanName('あ'.repeat(31)), /30 文字/);
  assert.throws(() => cleanName('a\nb'), /改行/);
});

test('自分の行の GitHub と名前だけを書き換え、ほかの人の行と整形は変えない', () => {
  const out = registerMember(SCHEDULE, 'A', { github: 'Kairihrd', name: 'Kairi' });
  assert.equal(
    out,
    SCHEDULE.replace(
      '"name": "メンバーA",\n      "github": ""',
      '"name": "Kairi",\n      "github": "Kairihrd"',
    ),
  );
  assert.equal(JSON.parse(out).members.B.name, 'メンバーB');
});

test('名前だけを書き換えられる（GitHub は登録済みのとき）', () => {
  const out = registerMember(SCHEDULE, 'B', { name: 'Jyuki' });
  assert.deepEqual(JSON.parse(out).members.B, { name: 'Jyuki', github: 'jyuki20050511' });
});

test('名前の引用符などは JSON として正しく書く', () => {
  const out = registerMember(SCHEDULE, 'A', { name: 'K "Kai" R' });
  assert.equal(JSON.parse(out).members.A.name, 'K "Kai" R');
});

test('ない ID や、何も変わらないときはエラー', () => {
  assert.throws(() => registerMember(SCHEDULE, 'D', { name: 'x' }), /D/);
  assert.throws(() => registerMember(SCHEDULE, 'C', { name: 'Sota' }), /変わりません/);
});

const cli = (...args) =>
  spawnSync(process.execPath, [join(ROOT, 'scripts/register-member.mjs'), ...args], {
    encoding: 'utf8',
  });

test('コマンドの clean-name は整えた名前を出し、使えない名前は理由と終了コード 1', () => {
  const ok = cli('clean-name', '  Kairi ');
  assert.equal(ok.status, 0);
  assert.equal(ok.stdout, 'Kairi\n');
  const ng = cli('clean-name', '');
  assert.equal(ng.status, 1);
  assert.match(ng.stderr, /名前を入力/);
});
