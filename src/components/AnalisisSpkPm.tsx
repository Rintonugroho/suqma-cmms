'use client';

import AnalisisSpkView from '@/components/AnalisisSpkView';
import AnalisisPmView from '@/components/AnalisisPmView';

export function AnalisisSpkTab({
  onOpenSpk,
}: {
  onOpenSpk: (noSpk: string, equipment: string) => void;
}) {
  return <AnalisisSpkView onOpenSpk={onOpenSpk} />;
}

export function AnalisisPmTab({
  isAdmin,
  teknisiList,
  onOpenTrend,
}: {
  isAdmin: boolean;
  teknisiList: Array<{ nama_panggilan: string }>;
  onOpenTrend: (kodeTask: string) => void;
}) {
  return (
    <AnalisisPmView
      isAdmin={isAdmin}
      teknisiList={teknisiList}
      onOpenTrend={onOpenTrend}
    />
  );
}
