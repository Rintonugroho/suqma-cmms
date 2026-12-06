'use client';

import { useEffect, useState } from 'react';

export default function LiveClock() {
  const [timeText, setTimeText] = useState('--:--');
  const [dateText, setDateText] = useState('');

  useEffect(() => {
    const update = () => {
      const now = new Date();
      setTimeText(
        new Intl.DateTimeFormat('id-ID', {
          timeZone: 'Asia/Jakarta',
          hour: '2-digit',
          minute: '2-digit',
          second: '2-digit',
          hour12: false,
        }).format(now) + ' WIB'
      );
      setDateText(
        new Intl.DateTimeFormat('id-ID', {
          timeZone: 'Asia/Jakarta',
          weekday: 'short',
          day: '2-digit',
          month: 'short',
          year: 'numeric',
        }).format(now)
      );
    };
    update();
    const timer = setInterval(update, 1000);
    return () => clearInterval(timer);
  }, []);

  return (
    <div className="text-right leading-tight select-none">
      <div className="text-xs sm:text-sm font-bold tracking-wide text-sky-300 tabular-nums">
        {timeText}
      </div>
      {dateText && <div className="text-[10px] sm:text-xs text-slate-300">{dateText}</div>}
    </div>
  );
}
