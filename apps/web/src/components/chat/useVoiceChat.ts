'use client';

import { useEffect, useRef, useState } from 'react';
import type { CoreMode } from '@/lib/core';
import { type VoiceClient, voiceSessionKeyOf } from '@/lib/voice';

export type VoiceState = 'off' | 'listening' | 'waiting' | 'speaking';
/** 声の問題（mic: マイクの許可がない・開けない、voice: 音声サービスにつながらない） */
export type VoiceProblem = 'mic' | 'voice';

const PROBLEM_TEXT: Record<VoiceProblem, string> = {
  mic: 'マイクを使えませんでした。ブラウザでマイクの使用を許可してから、もう一度押してください。',
  voice: '声をうまく聞き取れませんでした。もう一度話しかけるか、文字で送ってください。',
};

/** 声の状態ごとのコアの動き（off は文字の会話の状態に任せる） */
export const VOICE_CORE_MODE: Record<VoiceState, CoreMode | null> = {
  off: null,
  listening: 'listening',
  waiting: 'thinking',
  speaking: 'speaking',
};

type Handlers = {
  /** 文字起こしの途中（入力欄に出す。確定したら空文字） */
  onPartial: (text: string) => void;
  /** 確定した発言・返答を、録音を始めたときの会話に足す */
  onMessage: (conversationId: string, role: 'user' | 'assistant', text: string) => void;
};

/** 押してから次の押下を受け付けるまでの時間（ミリ秒） */
export const MIC_GUARD_MS = 400;

/** マイクボタンと音声サービスのイベントをまとめる。会話のデータは持たない */
export function useVoiceChat(voice: VoiceClient, handlers: Handlers, guardMs = MIC_GUARD_MS) {
  const [state, setState] = useState<VoiceState>('off');
  const [problem, setProblem] = useState<VoiceProblem | null>(null);
  /** 声の会話が入る会話の ID（録音を始めたときの会話） */
  const convId = useRef<string | null>(null);
  // イベントの登録は voice が変わったときだけにし、ハンドラは常に最新を使う
  const latest = useRef(handlers);
  latest.current = handlers;

  useEffect(
    () =>
      voice.onEvent((e) => {
        const id = convId.current;
        const h = latest.current;
        switch (e.type) {
          case 'transcript':
            // 取り消した録音（会話の ID が空）の文字起こしは捨てる
            if (!id) break;
            if (!e.final) {
              h.onPartial(e.text);
            } else {
              h.onPartial('');
              h.onMessage(id, 'user', e.text);
              setState('waiting');
            }
            break;
          case 'reply':
            if (id) h.onMessage(id, 'assistant', e.text);
            break;
          case 'speaking':
            // 取り消した録音の読み上げは始めない。読み上げの途中でマイクを押して
            // 聞き取りに移ったあとは、読み上げの終わりで戻さない
            if (e.state === 'start' && !id) break;
            setState((s) => (e.state === 'start' ? 'speaking' : s === 'speaking' ? 'off' : s));
            break;
          case 'error':
            console.error('音声サービスのエラー', e.message);
            setProblem('voice');
            setState('off');
            break;
        }
      }),
    [voice],
  );

  /** 押してすぐの 2 回目の押下を受け付けない間か（R-E1）。ref はすぐ、state は見た目に使う */
  const lockRef = useRef(false);
  const [locked, setLocked] = useState(false);
  const lock = () => {
    lockRef.current = true;
    setLocked(true);
  };
  const unlock = () => {
    lockRef.current = false;
    setLocked(false);
  };
  /** 押してから guardMs たつまで待つ（0 ならすぐ） */
  const guard = () =>
    guardMs > 0 ? new Promise<void>((r) => setTimeout(r, guardMs)) : Promise.resolve();

  /**
   * 録音していなければ conversationId の会話で始め、録音中なら止める。
   * 読み上げ中に押したときは、聞き取りを始める（読み上げを止める約束は音声サービスと相談中: R-E8）。
   * マイクが開くまでと、押してから guardMs の間は、もう一度押しても無視する（押しすぎで止まらないように）
   */
  const toggle = async (conversationId: string) => {
    if (lockRef.current) return;
    lock();
    const guarded = guard();
    setProblem(null);
    if (state === 'listening') {
      // 止めたあとの返答・読み上げは待たない（読み上げ中にマイクを押して聞き取りに移れるように）
      void guarded.then(unlock);
      setState('waiting');
      try {
        await voice.stop();
      } catch (e) {
        console.error('録音を止められませんでした', e);
        setProblem('voice');
        setState('off');
      }
      return;
    }
    convId.current = conversationId;
    setState('listening');
    try {
      await voice.start(voiceSessionKeyOf(conversationId));
    } catch (e) {
      console.error('マイクを開けませんでした', e);
      setProblem('mic');
      setState('off');
    } finally {
      await guarded;
      unlock();
    }
  };

  /** 録音中なら、話した内容を送らずに取り消す（Esc。R-E9）。取り消したら true */
  const cancel = (): boolean => {
    if (state !== 'listening') return false;
    // このあと届く文字起こし・返答は捨てる（マイクが開く途中で取り消したときも同じ）
    convId.current = null;
    setState('off');
    latest.current.onPartial('');
    voice.cancel().catch((e: unknown) => {
      console.error('録音を取り消せませんでした', e);
      setProblem('voice');
    });
    return true;
  };

  return {
    state,
    locked,
    problem,
    problemText: problem ? PROBLEM_TEXT[problem] : null,
    toggle,
    cancel,
  };
}
