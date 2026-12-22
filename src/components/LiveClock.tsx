'use client';

import { useEffect, useState } from 'react';
import { useAppPreferences } from '@/components/AppPreferencesProvider';

export default function LiveClock() {
  const { lang } = useAppPreferences();
  const [timeText, setTimeText] = useState('--:--:-- WIB');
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
    <div className="flex min-w-[96px] flex-col items-end leading-tight select-none">
      <span className="whitespace-nowrap text-xs font-bold tracking-wide text-sky-700 tabular-nums">
        {timeText}
      </span>
      <span className="min-h-[14px] whitespace-nowrap text-[10px] font-medium tabular-nums text-slate-500">
        {dateText || '\u00A0'}
      </span>
    </div>
  );
}
