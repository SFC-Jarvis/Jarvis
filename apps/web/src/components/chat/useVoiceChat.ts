'use client';

import { useEffect, useRef, useState } from 'react';
import type { CoreMode } from '@/lib/core';
import { type VoiceClient, voiceSessionKeyOf } from '@/lib/voice';

export type VoiceState = 'off' | 'listening' | 'waiting' | 'speaking';
type VoiceProblem = 'mic' | 'voice';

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

/** マイクボタンと音声サービスのイベントをまとめる。会話のデータは持たない */
export function useVoiceChat(voice: VoiceClient, handlers: Handlers) {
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
            if (!e.final) {
              h.onPartial(e.text);
            } else if (id) {
              h.onPartial('');
              h.onMessage(id, 'user', e.text);
              setState('waiting');
            }
            break;
          case 'reply':
            if (id) h.onMessage(id, 'assistant', e.text);
            break;
          case 'speaking':
            // 読み上げの途中でマイクを押して聞き取りに移ったあとは、読み上げの終わりで戻さない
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

  /**
   * 録音していなければ conversationId の会話で始め、録音中なら止める。
   * 読み上げ中に押したときは、読み上げを止めて聞き取りを始める（止めるのは VoiceClient の実装が受け持つ）
   */
  const toggle = async (conversationId: string) => {
    setProblem(null);
    if (state === 'listening') {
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
    }
  };

  return { state, problemText: problem ? PROBLEM_TEXT[problem] : null, toggle };
}
