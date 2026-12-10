export interface MasterUnit {
  no: number;
  code: string;
  group: string;
  keterangan: string;
  contoh: string;
}

export const MASTER_UNITS: MasterUnit[] = [
  // 1-6: Satuan Hitung & Potongan
  { no: 1, code: 'pcs', group: 'Satuan Hitung & Potongan', keterangan: 'Buah', contoh: 'Bearing, fuse, MCB, encoder, baut' },
  { no: 2, code: 'unit', group: 'Satuan Hitung & Potongan', keterangan: 'Satu peralatan lengkap', contoh: 'Motor, pompa, inverter, forklift' },
  { no: 3, code: 'set', group: 'Satuan Hitung & Potongan', keterangan: 'Satu paket komponen dengan isi tertentu', contoh: 'Seal kit, coupling lengkap, baut beserta mur' },
  { no: 4, code: 'pasang', group: 'Satuan Hitung & Potongan', keterangan: 'Sepasang barang', contoh: 'Sarung tangan, sepatu safety' },
  { no: 5, code: 'batang', group: 'Satuan Hitung & Potongan', keterangan: 'Material dengan panjang standar per batang', contoh: 'Pipa 6 m, besi siku, grounding rod' },
  { no: 6, code: 'lembar', group: 'Satuan Hitung & Potongan', keterangan: 'Material dengan ukuran standar per lembar', contoh: 'Pelat baja, gasket sheet, amplas' },

  // 7-10: Panjang, Luas & Volume
  { no: 7, code: 'm', group: 'Panjang, Luas & Volume', keterangan: 'Meter', contoh: 'Kabel, selang, rantai, cable drag chain' },
  { no: 8, code: 'km', group: 'Panjang, Luas & Volume', keterangan: 'Kilometer', contoh: 'Pemesanan dan penjualan kabel jadi' },
  { no: 9, code: 'm²', group: 'Panjang, Luas & Volume', keterangan: 'Meter persegi', contoh: 'Karet lembaran yang dipotong, pengecatan lantai' },
  { no: 10, code: 'm³', group: 'Panjang, Luas & Volume', keterangan: 'Meter kubik', contoh: 'Batu split, pasir, beton, air industri' },

  // 11-15: Berat & Cairan
  { no: 11, code: 'g', group: 'Berat & Cairan', keterangan: 'Gram', contoh: 'Perekat atau bahan kimia yang ditimbang dalam jumlah kecil' },
  { no: 12, code: 'kg', group: 'Berat & Cairan', keterangan: 'Kilogram', contoh: 'Grease, compound PVC, kawat, grout' },
  { no: 13, code: 't', group: 'Berat & Cairan', keterangan: 'Ton metrik, 1.000 kg', contoh: 'Pembelian copper rod, aluminium rod, compound' },
  { no: 14, code: 'L', group: 'Berat & Cairan', keterangan: 'Liter', contoh: 'Oli gearbox, oli hidrolik, coolant' },
  { no: 15, code: 'mL', group: 'Berat & Cairan', keterangan: 'Mililiter', contoh: 'Hardener, aditif, chemical yang ditakar' },

  // 16-19: Gulungan & Kabel
  { no: 16, code: 'roll', group: 'Gulungan & Kabel', keterangan: 'Gulungan', contoh: 'Isolasi, tape, kabel atau selang dalam gulungan standar' },
  { no: 17, code: 'coil', group: 'Gulungan & Kabel', keterangan: 'Gulungan material berbentuk coil', contoh: 'Copper rod, aluminium rod, steel strip' },
  { no: 18, code: 'spool', group: 'Gulungan & Kabel', keterangan: 'Bobin atau gulungan kawat proses', contoh: 'Kawat hasil drawing yang diterima atau diserahkan per bobin' },
  { no: 19, code: 'reel', group: 'Gulungan & Kabel', keterangan: 'Haspel atau drum kabel', contoh: 'Pengiriman kabel jadi per haspel dengan panjang aktual' },

  // 20-28: Kemasan Industri
  { no: 20, code: 'box', group: 'Kemasan Industri', keterangan: 'Dus atau kardus', contoh: 'Fuse, terminal lug, komponen listrik' },
  { no: 21, code: 'pack', group: 'Kemasan Industri', keterangan: 'Bungkus atau pak', contoh: 'Cable tie, masker, kain lap' },
  { no: 22, code: 'sak', group: 'Kemasan Industri', keterangan: 'Karung', contoh: 'Grout, semen, compound dalam kemasan sak' },
  { no: 23, code: 'botol', group: 'Kemasan Industri', keterangan: 'Kemasan botol', contoh: 'Threadlocker, pembersih, bahan kimia' },
  { no: 24, code: 'kaleng', group: 'Kemasan Industri', keterangan: 'Kemasan kaleng', contoh: 'Contact cleaner aerosol, penetrant, cat' },
  { no: 25, code: 'cartridge', group: 'Kemasan Industri', keterangan: 'Kemasan isi ulang untuk alat aplikasi', contoh: 'Grease gun cartridge, sealant untuk caulking gun' },
  { no: 26, code: 'jeriken', group: 'Kemasan Industri', keterangan: 'Wadah cairan bertutup', contoh: 'Coolant, chemical, oli dalam jeriken' },
  { no: 27, code: 'pail', group: 'Kemasan Industri', keterangan: 'Ember industri', contoh: 'Grease, cat, pelumas' },
  { no: 28, code: 'drum', group: 'Kemasan Industri', keterangan: 'Drum kemasan industri', contoh: 'Oli dan chemical. Gunakan label reel untuk haspel kabel' },

  // 29-32: Jasa, Waktu & Angkutan
  { no: 29, code: 'jam', group: 'Jasa, Waktu & Angkutan', keterangan: 'Jam kerja atau jam sewa', contoh: 'Jasa teknisi vendor, sewa crane per jam' },
  { no: 30, code: 'hari', group: 'Jasa, Waktu & Angkutan', keterangan: 'Hari kerja atau hari sewa', contoh: 'Sewa forklift, toe jack, hand pallet' },
  { no: 31, code: 'rit', group: 'Jasa, Waktu & Angkutan', keterangan: 'Satu perjalanan angkut', contoh: 'Mobilisasi mesin dan angkutan material' },
  { no: 32, code: 'lot', group: 'Jasa, Waktu & Angkutan', keterangan: 'Satu paket pekerjaan dengan lingkup yang disepakati', contoh: 'Jasa instalasi atau overhaul borongan sesuai PO' },
];

export const MASTER_UNIT_GROUPS: Array<{ group: string; units: MasterUnit[] }> = (() => {
  const map = new Map<string, MasterUnit[]>();
  for (const u of MASTER_UNITS) {
    const arr = map.get(u.group) || [];
    arr.push(u);
    map.set(u.group, arr);
  }
  return Array.from(map.entries()).map(([group, units]) => ({ group, units }));
})();

export function findMasterUnit(code?: string | null): MasterUnit | null {
  const c = String(code || '').trim();
  if (!c) return null;
  return MASTER_UNITS.find((u) => u.code === c) || null;
}
