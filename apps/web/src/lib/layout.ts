/**
 * 画面の形の条件。JavaScript（useMediaQuery）と CSS（globals.css）で同じ値を使う。
 * CSS 側は文字で書くので、変えるときは globals.css も直す（layout.test.ts で確かめる）
 */

/** 球体の列と会話の列の 2 列にする広い画面（R-D1） */
export const WIDE_QUERY = '(min-width: 1024px) and (min-aspect-ratio: 4 / 3)';

/** 高さが低く、球体を小さくする画面（横にしたスマートフォンなど） */
export const SHORT_QUERY = '(max-height: 560px)';

/** 会話の記録を右の列に出す幅（これ未満は ☰ で重ねて開く） */
export const SIDEBAR_QUERY = '(min-width: 768px)';
