export function getTodayWib(): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jakarta',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

export interface MachineConditionVisual {
  type: 'STOP' | 'STANDBY' | 'RUNNING';
  label: string;
  cardClass: string;
  badgeClass: string;
}

export function getMachineConditionVisual(kondisiMesin?: string | null): MachineConditionVisual {
  const raw = String(kondisiMesin || '').trim();
  const lower = raw.toLowerCase();

  if (/(stop|shutdown|loto|off|mati)/.test(lower)) {
    return {
      type: 'STOP',
      label: raw ? `STOP • ${raw}` : 'MESIN STOP (LOTO)',
      cardClass: 'border-l-4 border-l-red-600 border-red-200 bg-red-50/75',
      badgeClass: 'bg-red-600 text-white',
    };
  }

  if (/(standby|praoperasi|pra-operasi)/.test(lower)) {
    return {
      type: 'STANDBY',
      label: raw || 'Standby / Praoperasi',
      cardClass: 'border-l-4 border-l-amber-500 border-amber-200 bg-amber-50/50',
      badgeClass: 'bg-amber-100 text-amber-900 border border-amber-300',
    };
  }

  return {
    type: 'RUNNING',
    label: raw || 'Running',
    cardClass: 'border-l-4 border-l-emerald-500 border-slate-200 bg-white',
    badgeClass: 'bg-emerald-100 text-emerald-800 border border-emerald-200',
  };
}

export function getPmDayInfo(itemDate: string, baseDate: string) {
  const dItem = String(itemDate || '').slice(0, 10);
  const dBase = String(baseDate || '').slice(0, 10);
  const tItem = Date.parse(`${dItem}T00:00:00Z`);
  const tBase = Date.parse(`${dBase}T00:00:00Z`);
  const diffDays =
    Number.isFinite(tItem) && Number.isFinite(tBase) ? Math.round((tItem - tBase) / 86400000) : 0;

  let dayLabel = dItem;
  let badgeClass = 'bg-slate-200 text-slate-700';

  if (diffDays === 0) {
    dayLabel = 'HARI INI';
    badgeClass = 'bg-sky-600 text-white';
  } else if (diffDays === 1) {
    dayLabel = 'BESOK (H+1)';
    badgeClass = 'bg-indigo-600 text-white';
  } else if (diffDays === 2) {
    dayLabel = 'LUSA (H+2)';
    badgeClass = 'bg-purple-600 text-white';
  } else if (diffDays > 2) {
    dayLabel = `H+${diffDays}`;
    badgeClass = 'bg-slate-600 text-white';
  }

  const formattedDate = Number.isFinite(tItem)
    ? new Intl.DateTimeFormat('id-ID', {
        timeZone: 'UTC',
        weekday: 'short',
        day: '2-digit',
        month: 'short',
        year: 'numeric',
      }).format(new Date(tItem))
    : dItem;

  return {
    isoDate: dItem,
    diffDays,
    isUpcoming: diffDays > 0,
    dayLabel,
    badgeClass,
    formattedDate,
  };
}
