import { test } from 'node:test';
import assert from 'node:assert/strict';
import { wibInstant, wibInput, shiftWib, downtimeMinutes } from '../src/lib/spk-time';
import { prepareSpkTimes } from '../src/lib/spk-update-time';
import { report, productionDay } from '../src/lib/availability';

const at = (clock: string) => wibInstant('2026-12-08T' + clock)!;
const now = Date.parse(at('18:00'));
const row = { status: 'OPEN', tanggal: '2026-12-08', jam_kejadian: '10:00:00', shift: '1',
  timestamp_input: at('10:10'), kondisi_mesin_saat_lapor: 'BREAKDOWN / STOP TOTAL', stop_at: at('10:00') };

test('WIB independent of browser timezone, leap dates, overnight production day', () => {
  assert.equal(wibInput('2026-12-07T17:05:00Z'), '2026-12-08T00:05');
  assert.equal(wibInstant('2026-02-31T08:00'), null);
  assert.deepEqual(['07:59','08:00','15:59','16:00','23:59','00:00'].map(shiftWib), ['3','1','1','2','2','3']);
  assert.equal(wibInput(productionDay(Date.parse(at('07:59')))), '2026-12-07T08:00');
});
test('elapsed repair and physical downtime follow independent clocks', () => {
  const result = prepareSpkTimes(row, { start_perbaikan: '2026-12-08T10:20', selesai_perbaikan: at('10:40'), ready_at: at('11:00'), waktu_datang_part: at('10:25'), selesai_pasang_part: at('10:35') }, false, now);
  assert.deepEqual([result.repair, result.part, result.down], [20, 10, 60]);
  assert.equal(downtimeMinutes(row, now), 480);
  assert.equal(downtimeMinutes({ ...row, ready_at: at('11:00') }, now), 60);
  assert.equal(downtimeMinutes({ kondisi_mesin_saat_lapor: 'RUNNING' }, now), 0);
  assert.equal(downtimeMinutes({ ...row, stop_at: null }, now), null);
});
test('updates preserve saved timestamps and parts; protect corrections and chronology', () => {
  const stored = { ...row, start_perbaikan: at('10:20'), waktu_datang_part: at('10:25') };
  const update = (body: Record<string,unknown>, admin=false) => prepareSpkTimes(stored, body, admin, now);
  assert.equal(update({start_perbaikan:null}).times.start_perbaikan, stored.start_perbaikan);
  assert.equal(update({}).times.waktu_datang_part, stored.waktu_datang_part);
  assert.throws(()=>update({selesai_perbaikan: at('10:05')}));
  assert.throws(()=>update({ready_at:at('09:59')}));
  assert.throws(()=>update({ready_at:at('18:01')}));
  assert.throws(()=>update({status:'CLOSED'}));
  assert.throws(()=>update({start_perbaikan:at('10:15'), alasan_koreksi:'log'}, false));
  assert.throws(()=>update({start_perbaikan:at('10:15')}, true));
  const fixed = update({start_perbaikan:at('10:15'), alasan_koreksi:'log shift'}, true);
  assert.deepEqual(fixed.corrections.start_perbaikan, {before:at('10:20'),after:at('10:15')});
});
test('merge overlapping tickets on one machine, clip by shift and tracking', () => {
  const make = (s:string,e:string|null,ticket:string) => ({machine:'Bunching 1',start:Date.parse(at(s)),end:e?Date.parse(at(e)):null,ticket,active:true});
  const events = [make('15:40','16:20','1'),make('16:10',null,'2')];
  const run = (shift:number,since=Date.parse(at('08:00'))) => report(['Bunching 1','Bunching 1'],events,1,now,since,shift);
  assert.equal(run(1).down/60000,20); assert.equal(run(2).down/60000,120);
  assert.equal(run(0).down/60000,140); assert.equal(run(0).active,2);
  assert.equal(run(0).runningStops.length,1); assert.equal(run(2).percent,0);
  assert.equal(run(0,now+1).percent,null);
});
