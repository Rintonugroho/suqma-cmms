-- Additive Migration: Equipment Technical Documents Repository
-- Tabel lampiran dokumen teknis mesin (Manual, Wiring Diagram, Parts Book, SOP/WI, Datasheet, Modifikasi)
-- Aman dijalankan berulang kali (idempotent) dan tidak mengubah tabel existing.

CREATE TABLE IF NOT EXISTS equipment_documents (
  id_doc              BIGSERIAL PRIMARY KEY,
  kode_equipment      VARCHAR(80) NOT NULL,
  kode_sub_equipment  VARCHAR(120),
  sub_equipment       VARCHAR(200),
  doc_category        VARCHAR(40) NOT NULL DEFAULT 'MANUAL_BOOK',
  doc_no              VARCHAR(80),
  title               VARCHAR(255) NOT NULL,
  rev_no              VARCHAR(24) NOT NULL DEFAULT 'Rev 00',
  revision_note       TEXT,
  status              VARCHAR(24) NOT NULL DEFAULT 'ACTIVE',
  parent_doc_id       BIGINT REFERENCES equipment_documents(id_doc) ON DELETE SET NULL,
  storage_type        VARCHAR(24) NOT NULL DEFAULT 'NEXTCLOUD',
  storage_path        TEXT,
  external_url        TEXT,
  file_name           VARCHAR(255),
  mime_type           VARCHAR(120),
  file_size_bytes     BIGINT,
  is_pinned           BOOLEAN NOT NULL DEFAULT FALSE,
  uploaded_by         VARCHAR(150) NOT NULL,
  uploaded_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_by          VARCHAR(150),
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  archived_by         VARCHAR(150),
  archived_at         TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_eq_docs_equipment_status
  ON equipment_documents (UPPER(TRIM(kode_equipment)), status, is_pinned DESC, uploaded_at DESC);

CREATE INDEX IF NOT EXISTS idx_eq_docs_category
  ON equipment_documents (doc_category);

CREATE INDEX IF NOT EXISTS idx_eq_docs_parent
  ON equipment_documents (parent_doc_id);
