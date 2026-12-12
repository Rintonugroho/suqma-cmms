'use client';

import { useEffect, useState } from 'react';
import { useAppPreferences } from '@/components/AppPreferencesProvider';

export default function LiveClock() {
  const { lang } = useAppPreferences();
  const [timeText, setTimeText] = useState('--:--');
  const [dateText, setDateText] = useState('');

  useEffect(() => {
    const locale = lang === 'en' ? 'en-GB' : 'id-ID';
    const update = () => {
      const now = new Date();
      setTimeText(
        new Intl.DateTimeFormat(locale, {
          timeZone: 'Asia/Jakarta',
          hour: '2-digit',
          minute: '2-digit',
          second: '2-digit',
          hour12: false,
        }).format(now) + ' WIB'
      );
      setDateText(
        new Intl.DateTimeFormat(locale, {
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
  }, [lang]);

  return (
    <div className="flex flex-col items-end leading-tight select-none">
      <span className="text-xs font-bold tracking-wide text-sky-700 tabular-nums">
        {timeText}
      </span>
      {dateText && <span className="text-[10px] font-medium text-slate-500">{dateText}</span>}
    </div>
  );
}
