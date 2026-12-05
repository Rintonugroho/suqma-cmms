import Link from 'next/link';

export default function HomePage() {
  return (
    <main className="flex min-h-screen flex-col items-center justify-center bg-slate-900 p-6 text-white">
      <div className="w-full max-w-md rounded-2xl border border-slate-700 bg-slate-800 p-8 shadow-xl">
        <p className="text-xs font-semibold uppercase tracking-wider text-sky-400">
          PT Summa Makmur Persada
        </p>
        <h1 className="mt-1 text-2xl font-bold">SUQMA CMMS PORTAL</h1>
        <p className="mt-2 text-sm text-slate-300">
          Sistem Terpadu Work Order (SPK) &amp; Preventive Maintenance
        </p>

        <div className="mt-6 space-y-3">
          <Link
            href="/spk"
            className="block w-full rounded-xl bg-sky-600 py-3.5 text-center text-sm font-bold text-white hover:bg-sky-500"
          >
            BUKA FORM REQUEST SPK (OPERATOR)
          </Link>
          <Link
            href="/dashboard"
            className="block w-full rounded-xl border border-slate-600 bg-slate-700 py-3.5 text-center text-sm font-bold text-slate-100 hover:bg-slate-600"
          >
            PORTAL MAINTENANCE &amp; JADWAL PM
          </Link>
        </div>
      </div>
    </main>
  );
}
