# SUQMA CMMS — Universal QR & Barcode Architecture Specification

## 1. Prinsip Dasar
- **ONE MACHINE — ONE QR CODE:** Setiap mesin memakai satu QR permanen berbasis `kode_equipment` dari master data.
- **ONE SPAREPART — ONE ITEM ID:** Setiap sparepart/jasa memakai identifier stabil `item_id`.
- **ZERO DYNAMIC DATA IN QR:** Tidak ada status transaksi, stok, password, atau token sensitif di dalam QR sehingga stiker tidak perlu dicetak ulang saat data berubah.
- **SERVER-SIDE VALIDATION & RBAC:** Seluruh hasil scan divalidasi melalui `POST /api/qr/resolve` sesuai sesi login dan hak akses peran (`src/lib/roles.ts`).
- **NO AUTO-TRANSACTION:** Pemindaian QR tidak pernah mengeksekusi pengurangan stok, penutupan SPK, atau penyelesaian PM secara otomatis; pengguna wajib meninjau & mengonfirmasi.

## 2. Format Payload yang Didukung (`src/lib/qrParser.ts`)
| Entitas | Format Internal Kanonik | Format Publik / Legacy Kompatibel |
| --- | --- | --- |
| Equipment | `SUQMA:EQ:{kode_equipment}` | `https://{domain}/spk?eq={kode_equipment}`, `?kode_equipment=...`, `SMP-*` |
| Sub-Equipment | `SUQMA:SUB:{sub_id}:{kode_equipment}` | `?sub_eq=...` |
| Sparepart | `SUQMA:PART:{item_id}` | Barcode existing `M-xxxx`, `E-xxxx`, `C-xxxx`, `S-xxxx`, `?item_id=...` |
| Storage Location | `SUQMA:LOC:{location}` | `RAK-...`, `BIN-...`, `?loc=...` |
| PM Point | `SUQMA:PM:{kode_task}:{kode_equipment}` | `?pm=...` |
| PdM Inspection Point | `SUQMA:PDM:{point_code}:{kode_equipment}` | `?pdm=...` |
| Work Order (SPK) | `SUQMA:SPK:{no_spk}` | `#SPK-123`, `SPK-123`, `?spk=...` |
| Purchase Request (PP) | `SUQMA:PP:{pp_no}` | `013/47/SMP/XII/2026`, `?pp=...` |
| Purchase Order (PO) | `SUQMA:PO:{po_no}` | `PO-...`, `?po=...` |

## 3. Kontrol Keamanan
1. Memblokir skema berbahaya (`javascript:`, `data:`, `vbscript:`, `file:`, `blob:`).
2. Tidak membuka URL eksternal secara otomatis.
3. Hak akses berbasis peran diterapkan di server (misalnya akun `TEKNISI` mendapat `403 Forbidden` jika memindai QR `PP` atau `PO`).
4. Pencegahan *duplicate scan* (jeda 2,5 detik per kode identik + kunci proses *in-flight*).
5. Stream kamera otomatis dihentikan saat modal ditutup, berpindah halaman, atau tombol Back Android ditekan.
