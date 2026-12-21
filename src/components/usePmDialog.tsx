'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

type Question = {
  title: string;
  description: string;
  action: string;
  kind?: 'finding' | 'pic';
  people?: string[];
  current?: string;
};
type Answer = { comment: string; escalate: boolean } | null;

export function usePmDialog() {
  const [question, setQuestion] = useState<Question | null>(null);
  const resolve = useRef<((answer: Answer) => void) | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const [error, setError] = useState('');
  const ask = useCallback((next: Question) => new Promise<Answer>((done) => {
    if (resolve.current) return done(null);
    resolve.current = done;
    setError('');
    setQuestion(next);
  }), []);
  const finish = (answer: Answer) => {
    dialog.current?.close();
    resolve.current?.(answer);
    resolve.current = null;
    setQuestion(null);
  };
  useEffect(() => {
    if (question) dialog.current?.showModal();
  }, [question]);
  useEffect(() => () => { resolve.current?.(null); }, []);

  const modal = question && (
    <dialog ref={dialog} aria-labelledby="pm-question-title" onCancel={e => { e.preventDefault(); finish(null); }}
      className="m-auto w-[min(92vw,440px)] rounded-2xl border border-slate-200 bg-white p-0 text-slate-900 shadow-xl backdrop:bg-slate-950/40 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100">
      <form className="space-y-4 p-5" onSubmit={e => {
        e.preventDefault();
        const fields = new FormData(e.currentTarget);
        const comment = String(fields.get('comment') ?? '').trim();
        if (question.kind && !comment) { setError('Lengkapi isian terlebih dahulu.'); return; }
        finish({comment, escalate: fields.has('escalate')});
      }}>
        <h2 id="pm-question-title" className="text-lg font-bold">{question.title}</h2>
        <p className="text-sm">{question.description}</p>
        {question.kind === 'finding' && <>
          <label className="block text-sm font-semibold">Catatan temuan
            <textarea required name="comment" rows={3} className="mt-1 w-full rounded-lg border border-slate-300 bg-transparent p-2 text-base font-normal" />
          </label>
          <label className="flex items-center gap-2 text-sm"><input className="size-5" type="checkbox" name="escalate" />Terbitkan SPK korektif saat menyimpan</label>
        </>}
        {question.kind === 'pic' && <label className="block text-sm font-semibold">Teknisi
          <select name="comment" required defaultValue={question.current || ''} className="mt-1 block min-h-11 w-full rounded-lg border border-slate-300 bg-white px-2 text-base dark:bg-slate-800">
            <option value="">Pilih teknisi</option>
            {question.people?.map(person => <option key={person} value={person}>{person}</option>)}
          </select>
        </label>}
        {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
        <div className="flex justify-end gap-2">
          <button type="button" className="min-h-11 rounded-lg border border-slate-300 px-4 text-sm font-semibold" onClick={() => finish(null)}>Batal</button>
          <button className="min-h-11 rounded-lg bg-sky-700 px-4 text-sm font-bold text-white" type="submit">{question.action}</button>
        </div>
      </form>
    </dialog>
  );
  return { ask, modal };
}
