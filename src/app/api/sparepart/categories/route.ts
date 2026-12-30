import { NextRequest, NextResponse } from 'next/server';
import { sql } from '@/lib/db';
import { getSessionUser } from '@/lib/auth';
import { canEditMasterPart, canRegisterMasterPart } from '@/lib/roles';

const ALLOWED_CATEGORIES = ['MECHANICAL', 'ELECTRICAL', 'CONSUMABLE', 'SERVICE'] as const;
type PartCategory = (typeof ALLOWED_CATEGORIES)[number];

function cleanText(raw: unknown): string {
  return String(raw ?? '').replace(/\s+/g, ' ').trim();
}

function normalizeCategory(raw: unknown): PartCategory | null {
  const c = cleanText(raw).toUpperCase();
  return (ALLOWED_CATEGORIES as readonly string[]).includes(c) ? (c as PartCategory) : null;
}

function categoryPrefix(cat: PartCategory): string {
  if (cat === 'MECHANICAL') return 'M';
  if (cat === 'ELECTRICAL') return 'E';
  if (cat === 'CONSUMABLE') return 'C';
  return 'S';
}

function makeShortToken(text: string, maxLen: number): string {
  const cleaned = text
    .toUpperCase()
    .replace(/[^A-Z0-9\s]/g, ' ')
    .trim();
  const words = cleaned.split(/\s+/).filter(Boolean);
  if (words.length === 0) return 'GEN';
  if (words.length === 1) return words[0].slice(0, maxLen);
  const initials = words.map((w) => w[0]).join('');
  if (initials.length >= 3) return initials.slice(0, maxLen);
  return (words[0].slice(0, 3) + words.slice(1).map((w) => w.slice(0, 2)).join('')).slice(0, maxLen);
}

async function generateUniqueSubCatCode(cat: PartCategory, subCategory: string): Promise<string> {
  const prefix = cat === 'SERVICE' ? 'SVC' : categoryPrefix(cat);
  const baseToken = makeShortToken(subCategory, 12);
  const baseCode = `${prefix}-${baseToken}`.slice(0, 24);

  const existing = await sql`
    SELECT sub_cat_code
    FROM master_part_categories
    WHERE sub_cat_code = ${baseCode} OR sub_cat_code LIKE ${baseCode + '-%'}
  `;
  const used = new Set(existing.map((r) => String(r.sub_cat_code).toUpperCase()));
  if (!used.has(baseCode.toUpperCase())) return baseCode;

  for (let i = 2; i <= 999; i++) {
    const candidate = `${baseCode}-${i}`.slice(0, 30);
    if (!used.has(candidate.toUpperCase())) return candidate;
  }
  return `${prefix}-${Date.now().toString(36).toUpperCase()}`.slice(0, 30);
}

export async function GET(req: NextRequest) {
  try {
    const user = await getSessionUser();
    if (!user) {
      return NextResponse.json({ error: 'Sesi login berakhir. Silakan login ulang.' }, { status: 401 });
    }

    const categoryParam = (req.nextUrl.searchParams.get('category') || 'ALL').trim().toUpperCase();

    const rows = await sql`
      WITH part_counts AS (
        SELECT
          UPPER(TRIM(category)) AS cat_key,
          LOWER(TRIM(COALESCE(sub_category, ''))) AS sub_key,
          COUNT(*)::int AS cnt
        FROM master_parts
        GROUP BY 1, 2
      )
      SELECT
        c.sub_cat_code,
        UPPER(TRIM(c.category)) AS category,
        COALESCE(c.type_code, '') AS type_code,
        TRIM(c.type_name) AS type_name,
        TRIM(c.sub_category) AS sub_category,
        COALESCE(c.description, '') AS description,
        COALESCE(pc.cnt, 0)::int AS sku_count
      FROM master_part_categories c
      LEFT JOIN part_counts pc
        ON pc.cat_key = UPPER(TRIM(c.category))
       AND pc.sub_key = LOWER(TRIM(c.sub_category))
      WHERE (${categoryParam} = 'ALL' OR UPPER(TRIM(c.category)) = ${categoryParam})
      ORDER BY UPPER(TRIM(c.category)) ASC, TRIM(c.type_name) ASC, TRIM(c.sub_category) ASC
    `;

    return NextResponse.json(
      {
        data: rows.map((r) => ({
          sub_cat_code: String(r.sub_cat_code),
          category: String(r.category),
          type_code: String(r.type_code || ''),
          type_name: String(r.type_name),
          sub_category: String(r.sub_category),
          description: String(r.description || ''),
          sku_count: Number(r.sku_count || 0),
        })),
      },
      { headers: { 'Cache-Control': 'private, no-store' } }
    );
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Gagal memuat master kategori sparepart';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const user = await getSessionUser();
    if (!user) {
      return NextResponse.json({ error: 'Sesi login berakhir. Silakan login ulang.' }, { status: 401 });
    }

    const allowAddSub = canRegisterMasterPart(user.role_akses, user.is_system_admin);
    const allowAddFamily = canEditMasterPart(user.role_akses, user.is_system_admin);

    if (!allowAddSub) {
      return NextResponse.json(
        { error: 'Hanya Admin Sistem atau Manager Maintenance yang dapat menambah kategori sparepart.' },
        { status: 403 }
      );
    }

    const body = await req.json();
    const category = normalizeCategory(body.category);
    if (!category) {
      return NextResponse.json(
        { error: 'Kategori utama tidak valid (MECHANICAL, ELECTRICAL, CONSUMABLE, SERVICE).' },
        { status: 400 }
      );
    }

    const rawTypeName = category === 'SERVICE' ? 'Jasa / Service' : cleanText(body.type_name);
    const subCategory = cleanText(body.sub_category);
    const description = cleanText(body.description) || null;

    if (!rawTypeName) {
      return NextResponse.json({ error: 'Kelompok Barang wajib diisi.' }, { status: 400 });
    }
    if (!subCategory) {
      return NextResponse.json({ error: 'Nama Jenis / Sub-Kategori wajib diisi.' }, { status: 400 });
    }
    if (rawTypeName.length > 100 || subCategory.length > 100) {
      return NextResponse.json({ error: 'Nama kelompok atau sub-kategori maksimal 100 karakter.' }, { status: 400 });
    }

    // 1. Cek apakah Jenis / Sub-Kategori sudah ada (case-insensitive) di kategori ini
    const dupSub = await sql`
      SELECT sub_cat_code, category, type_code, type_name, sub_category, description
      FROM master_part_categories
      WHERE UPPER(TRIM(category)) = ${category}
        AND LOWER(TRIM(sub_category)) = LOWER(${subCategory})
      LIMIT 1
    `;
    if (dupSub[0]) {
      return NextResponse.json({
        success: true,
        existed: true,
        item: {
          sub_cat_code: String(dupSub[0].sub_cat_code),
          category: String(dupSub[0].category),
          type_code: String(dupSub[0].type_code || ''),
          type_name: String(dupSub[0].type_name),
          sub_category: String(dupSub[0].sub_category),
          description: String(dupSub[0].description || ''),
          sku_count: 0,
        },
        message: `Jenis "${dupSub[0].sub_category}" sudah terdaftar pada kelompok "${dupSub[0].type_name}" — langsung digunakan tanpa membuat duplikat.`,
      });
    }

    // 2. Cek apakah Kelompok Barang induk sudah ada; jika belum, kunci khusus Admin Sistem
    const existingFamily = await sql`
      SELECT type_code, type_name
      FROM master_part_categories
      WHERE UPPER(TRIM(category)) = ${category}
        AND LOWER(TRIM(type_name)) = LOWER(${rawTypeName})
      LIMIT 1
    `;

    let finalTypeName = rawTypeName;
    let finalTypeCode = '';

    if (existingFamily[0]) {
      finalTypeName = String(existingFamily[0].type_name);
      finalTypeCode = String(existingFamily[0].type_code || '').slice(0, 10);
    } else {
      if (!allowAddFamily) {
        return NextResponse.json(
          {
            error:
              'Penambahan Kelompok Barang induk baru khusus untuk Admin Sistem CMMS. Pilih Kelompok Barang yang sudah ada atau gunakan kelompok "Lainnya" sementara.',
          },
          { status: 403 }
        );
      }
      const pfx = category === 'SERVICE' ? 'SVC' : categoryPrefix(category);
      finalTypeCode = `${pfx}-${makeShortToken(finalTypeName, 6)}`.slice(0, 10);
    }

    if (!finalTypeCode) {
      const pfx = category === 'SERVICE' ? 'SVC' : categoryPrefix(category);
      finalTypeCode = `${pfx}-${makeShortToken(finalTypeName, 6)}`.slice(0, 10);
    }

    let row: Record<string, unknown> | null = null;
    for (let attempt = 0; attempt < 5; attempt++) {
      const subCatCode = await generateUniqueSubCatCode(category, subCategory);
      try {
        const inserted = await sql`
          INSERT INTO master_part_categories (
            sub_cat_code, category, type_code, type_name, sub_category, description
          )
          VALUES (
            ${subCatCode}, ${category}, ${finalTypeCode}, ${finalTypeName}, ${subCategory}, ${description}
          )
          RETURNING sub_cat_code, category, type_code, type_name, sub_category, description
        `;
        if (inserted[0]) {
          row = inserted[0] as Record<string, unknown>;
          break;
        }
      } catch (insErr: unknown) {
        const pgCode =
          insErr && typeof insErr === 'object' && 'code' in insErr
            ? String((insErr as { code?: unknown }).code || '')
            : '';
        if (pgCode === '23505' && attempt < 4) {
          const dupRecheck = await sql`
            SELECT sub_cat_code, category, type_code, type_name, sub_category, description
            FROM master_part_categories
            WHERE UPPER(TRIM(category)) = ${category}
              AND LOWER(TRIM(sub_category)) = LOWER(${subCategory})
            LIMIT 1
          `;
          if (dupRecheck[0]) {
            return NextResponse.json({
              success: true,
              existed: true,
              item: {
                sub_cat_code: String(dupRecheck[0].sub_cat_code),
                category: String(dupRecheck[0].category),
                type_code: String(dupRecheck[0].type_code || ''),
                type_name: String(dupRecheck[0].type_name),
                sub_category: String(dupRecheck[0].sub_category),
                description: String(dupRecheck[0].description || ''),
                sku_count: 0,
              },
              message: `Jenis "${dupRecheck[0].sub_category}" sudah terdaftar pada kelompok "${dupRecheck[0].type_name}" — langsung digunakan tanpa membuat duplikat.`,
            });
          }
          continue;
        }
        throw insErr;
      }
    }

    if (!row) {
      return NextResponse.json(
        { error: 'Gagal menghasilkan kode sub-kategori unik. Silakan coba lagi.' },
        { status: 409 }
      );
    }
    return NextResponse.json(
      {
        success: true,
        existed: false,
        item: {
          sub_cat_code: String(row.sub_cat_code),
          category: String(row.category),
          type_code: String(row.type_code || ''),
          type_name: String(row.type_name),
          sub_category: String(row.sub_category),
          description: String(row.description || ''),
          sku_count: 0,
        },
        message: existingFamily[0]
          ? `Jenis baru "${row.sub_category}" ditambahkan ke kelompok "${row.type_name}".`
          : `Kelompok baru "${row.type_name}" dan jenis "${row.sub_category}" berhasil ditambahkan.`,
      },
      { status: 201 }
    );
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Gagal menambah kategori sparepart';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const user = await getSessionUser();
    if (!user) {
      return NextResponse.json({ error: 'Sesi login berakhir. Silakan login ulang.' }, { status: 401 });
    }
    if (!canEditMasterPart(user.role_akses, user.is_system_admin)) {
      return NextResponse.json(
        { error: 'Hanya Admin Sistem CMMS yang dapat mengubah atau menggabungkan master kategori sparepart.' },
        { status: 403 }
      );
    }

    const body = await req.json();
    const action = cleanText(body.action || 'UPDATE_SUB').toUpperCase();

    // Aksi 1: Edit nama Jenis, pindah Kelompok Barang, atau ubah deskripsi
    if (action === 'UPDATE_SUB') {
      const subCatCode = cleanText(body.sub_cat_code);
      if (!subCatCode) {
        return NextResponse.json({ error: 'sub_cat_code wajib diisi.' }, { status: 400 });
      }

      const currentRows = await sql`
        SELECT sub_cat_code, UPPER(TRIM(category)) AS category, type_code, type_name, sub_category, description
        FROM master_part_categories
        WHERE sub_cat_code = ${subCatCode}
        LIMIT 1
      `;
      const cur = currentRows[0];
      if (!cur) {
        return NextResponse.json({ error: 'Kategori tidak ditemukan.' }, { status: 404 });
      }

      const cat = String(cur.category) as PartCategory;
      const nextTypeName = cat === 'SERVICE' ? 'Jasa / Service' : cleanText(body.type_name || cur.type_name);
      const nextSub = cleanText(body.sub_category || cur.sub_category);
      const nextDesc =
        body.description !== undefined ? cleanText(body.description) || null : (cur.description ?? null);

      if (!nextTypeName || !nextSub) {
        return NextResponse.json({ error: 'Kelompok Barang dan Jenis / Sub-Kategori wajib diisi.' }, { status: 400 });
      }

      const dup = await sql`
        SELECT sub_cat_code, type_name
        FROM master_part_categories
        WHERE UPPER(TRIM(category)) = ${cat}
          AND LOWER(TRIM(sub_category)) = LOWER(${nextSub})
          AND sub_cat_code <> ${subCatCode}
        LIMIT 1
      `;
      if (dup[0]) {
        return NextResponse.json(
          {
            error: `Jenis "${nextSub}" sudah ada di kelompok "${dup[0].type_name}". Gunakan aksi "Gabung (Merge)" jika ingin menyatukannya.`,
          },
          { status: 409 }
        );
      }

      const famLookup = await sql`
        SELECT type_code
        FROM master_part_categories
        WHERE UPPER(TRIM(category)) = ${cat}
          AND LOWER(TRIM(type_name)) = LOWER(${nextTypeName})
        LIMIT 1
      `;
      const pfx = cat === 'SERVICE' ? 'SVC' : categoryPrefix(cat);
      const nextTypeCode = famLookup[0]?.type_code
        ? String(famLookup[0].type_code).slice(0, 10)
        : `${pfx}-${makeShortToken(nextTypeName, 6)}`.slice(0, 10);

      await sql`
        UPDATE master_part_categories
        SET
          type_code = ${nextTypeCode},
          type_name = ${nextTypeName},
          sub_category = ${nextSub},
          description = ${nextDesc}
        WHERE sub_cat_code = ${subCatCode}
      `;

      const syncedParts = await sql`
        UPDATE master_parts
        SET
          type_name = ${nextTypeName},
          sub_category = ${nextSub},
          updated_at = NOW()
        WHERE UPPER(TRIM(category)) = ${cat}
          AND LOWER(TRIM(COALESCE(sub_category, ''))) = LOWER(TRIM(${String(cur.sub_category)}))
        RETURNING item_id
      `;

      return NextResponse.json({
        success: true,
        syncedPartsCount: syncedParts.length,
        message: `Kategori diperbarui ke "${nextTypeName} → ${nextSub}" (${syncedParts.length} SKU ikut disinkronkan).`,
      });
    }

    // Aksi 2: Rename 1 Kelompok Barang induk sekaligus di seluruh sub-kategori & master_parts
    if (action === 'RENAME_FAMILY') {
      const cat = normalizeCategory(body.category);
      const oldFamily = cleanText(body.old_type_name);
      const newFamily = cleanText(body.new_type_name);

      if (!cat || cat === 'SERVICE') {
        return NextResponse.json({ error: 'Kategori harus MECHANICAL, ELECTRICAL, atau CONSUMABLE.' }, { status: 400 });
      }
      if (!oldFamily || !newFamily) {
        return NextResponse.json({ error: 'Nama kelompok lama dan baru wajib diisi.' }, { status: 400 });
      }

      const famLookup = await sql`
        SELECT type_code
        FROM master_part_categories
        WHERE UPPER(TRIM(category)) = ${cat}
          AND LOWER(TRIM(type_name)) = LOWER(${newFamily})
        LIMIT 1
      `;
      const pfx = categoryPrefix(cat);
      const nextTypeCode = famLookup[0]?.type_code
        ? String(famLookup[0].type_code).slice(0, 10)
        : `${pfx}-${makeShortToken(newFamily, 6)}`.slice(0, 10);

      const updatedCats = await sql`
        UPDATE master_part_categories
        SET type_name = ${newFamily}, type_code = ${nextTypeCode}
        WHERE UPPER(TRIM(category)) = ${cat}
          AND LOWER(TRIM(type_name)) = LOWER(${oldFamily})
        RETURNING sub_cat_code
      `;

      const updatedParts = await sql`
        UPDATE master_parts
        SET type_name = ${newFamily}, updated_at = NOW()
        WHERE UPPER(TRIM(category)) = ${cat}
          AND LOWER(TRIM(COALESCE(type_name, ''))) = LOWER(${oldFamily})
        RETURNING item_id
      `;

      return NextResponse.json({
        success: true,
        updatedCategories: updatedCats.length,
        updatedParts: updatedParts.length,
        message: `Kelompok "${oldFamily}" diubah menjadi "${newFamily}" (${updatedCats.length} jenis & ${updatedParts.length} SKU diperbarui).`,
      });
    }

    // Aksi 3: Gabung (Merge) satu jenis ke jenis target lain dalam kategori yang sama
    if (action === 'MERGE_SUB') {
      const sourceCode = cleanText(body.source_sub_cat_code);
      const targetCode = cleanText(body.target_sub_cat_code);

      if (!sourceCode || !targetCode || sourceCode === targetCode) {
        return NextResponse.json({ error: 'Pilih jenis sumber dan target yang berbeda.' }, { status: 400 });
      }

      const [srcRows, tgtRows] = await Promise.all([
        sql`
          SELECT sub_cat_code, UPPER(TRIM(category)) AS category, type_name, sub_category
          FROM master_part_categories WHERE sub_cat_code = ${sourceCode} LIMIT 1
        `,
        sql`
          SELECT sub_cat_code, UPPER(TRIM(category)) AS category, type_name, sub_category
          FROM master_part_categories WHERE sub_cat_code = ${targetCode} LIMIT 1
        `,
      ]);

      const src = srcRows[0];
      const tgt = tgtRows[0];
      if (!src || !tgt) {
        return NextResponse.json({ error: 'Jenis sumber atau target tidak ditemukan.' }, { status: 404 });
      }
      if (String(src.category) !== String(tgt.category)) {
        return NextResponse.json(
          { error: 'Penggabungan hanya dapat dilakukan dalam Kategori Utama yang sama.' },
          { status: 400 }
        );
      }

      const movedParts = await sql`
        UPDATE master_parts
        SET
          type_name = ${String(tgt.type_name)},
          sub_category = ${String(tgt.sub_category)},
          updated_at = NOW()
        WHERE UPPER(TRIM(category)) = ${String(src.category)}
          AND LOWER(TRIM(COALESCE(sub_category, ''))) = LOWER(TRIM(${String(src.sub_category)}))
        RETURNING item_id
      `;

      await sql`DELETE FROM master_part_categories WHERE sub_cat_code = ${sourceCode}`;

      return NextResponse.json({
        success: true,
        movedPartsCount: movedParts.length,
        message: `"${src.sub_category}" digabungkan ke "${tgt.type_name} → ${tgt.sub_category}" (${movedParts.length} SKU dipindahkan).`,
      });
    }

    return NextResponse.json({ error: 'Aksi PATCH tidak dikenal.' }, { status: 400 });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Gagal memperbarui kategori sparepart';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const user = await getSessionUser();
    if (!user) {
      return NextResponse.json({ error: 'Sesi login berakhir. Silakan login ulang.' }, { status: 401 });
    }
    if (!canEditMasterPart(user.role_akses, user.is_system_admin)) {
      return NextResponse.json(
        { error: 'Hanya Admin Sistem CMMS yang dapat menghapus master kategori sparepart.' },
        { status: 403 }
      );
    }

    const code = cleanText(req.nextUrl.searchParams.get('code'));
    if (!code) {
      return NextResponse.json({ error: 'Parameter code wajib diisi.' }, { status: 400 });
    }

    const curRows = await sql`
      SELECT sub_cat_code, UPPER(TRIM(category)) AS category, type_name, sub_category
      FROM master_part_categories
      WHERE sub_cat_code = ${code}
      LIMIT 1
    `;
    const cur = curRows[0];
    if (!cur) {
      return NextResponse.json({ error: 'Kategori tidak ditemukan.' }, { status: 404 });
    }

    const refRows = await sql`
      SELECT COUNT(*)::int AS cnt
      FROM master_parts
      WHERE UPPER(TRIM(category)) = ${String(cur.category)}
        AND LOWER(TRIM(COALESCE(sub_category, ''))) = LOWER(TRIM(${String(cur.sub_category)}))
    `;
    const cnt = Number(refRows[0]?.cnt ?? 0);
    if (cnt > 0) {
      return NextResponse.json(
        {
          error: `Tidak dapat menghapus "${cur.sub_category}" karena masih dipakai oleh ${cnt} SKU di Katalog. Gunakan aksi "Gabung (Merge)" terlebih dahulu.`,
        },
        { status: 409 }
      );
    }

    await sql`DELETE FROM master_part_categories WHERE sub_cat_code = ${code}`;
    return NextResponse.json({
      success: true,
      message: `Jenis "${cur.sub_category}" (${cur.sub_cat_code}) berhasil dihapus.`,
    });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Gagal menghapus kategori sparepart';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
