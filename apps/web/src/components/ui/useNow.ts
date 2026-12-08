'use client';

import { useEffect, useState } from 'react';

/** 今の時刻。running の間は 1 秒ごとに更新する（残り時間の表示用） */
export function useNow(running: boolean): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    if (!running) return;
    setNow(new Date());
    const id = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(id);
  }, [running]);
  return now;
}
