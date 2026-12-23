-- ============================================================================
-- SUQMA CMMS — Migrasi Notification Center (Event & Read State per User)
-- CATATAN: Non-destruktif & idempoten. Jangan dijalankan di produksi sebelum
-- mendapatkan persetujuan. Tidak menghapus atau mengubah tabel historis existing.
-- ============================================================================

CREATE TABLE IF NOT EXISTS notification_events (
  id_event BIGSERIAL PRIMARY KEY,
  dedup_key TEXT NOT NULL UNIQUE,
  module VARCHAR(32) NOT NULL,            -- SPK | PM | PROCUREMENT | SHIFT | INVENTORY | OPNAME
  priority VARCHAR(24) NOT NULL,          -- CRITICAL | HIGH | APPROVAL | INFORMATION | SUCCESS
  event_type VARCHAR(64) NOT NULL,
  title TEXT NOT NULL,
  body TEXT NOT NULL DEFAULT '',
  reference_type VARCHAR(32) NOT NULL,    -- SPK | PP | PO | PM | SHIFT | PART | OPNAME
  reference_id TEXT NOT NULL,
  reference_label TEXT NOT NULL DEFAULT '',
  equipment TEXT NULL,
  status_badge TEXT NULL,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  action_required BOOLEAN NOT NULL DEFAULT FALSE,
  target_url TEXT NOT NULL DEFAULT '/dashboard',
  event_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  resolved_at TIMESTAMPTZ NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS notification_recipients (
  id_recipient BIGSERIAL PRIMARY KEY,
  id_event BIGINT NOT NULL REFERENCES notification_events(id_event) ON DELETE CASCADE,
  id_teknisi INTEGER NOT NULL REFERENCES master_teknisi(id_teknisi) ON DELETE CASCADE,
  read_at TIMESTAMPTZ NULL,
  action_done_at TIMESTAMPTZ NULL,
  dismissed_at TIMESTAMPTZ NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (id_event, id_teknisi)
);

CREATE INDEX IF NOT EXISTS idx_notif_events_active_time
  ON notification_events (resolved_at, event_at DESC);

CREATE INDEX IF NOT EXISTS idx_notif_events_mod_prio
  ON notification_events (module, priority, event_at DESC);

CREATE INDEX IF NOT EXISTS idx_notif_events_ref
  ON notification_events (reference_type, reference_id);

CREATE INDEX IF NOT EXISTS idx_notif_recipients_user_unread
  ON notification_recipients (id_teknisi, read_at, id_event DESC);

CREATE INDEX IF NOT EXISTS idx_notif_recipients_event
  ON notification_recipients (id_event);

-- ============================================================================
-- ROLLBACK (hanya bila diperlukan):
-- DROP TABLE IF EXISTS notification_recipients;
-- DROP TABLE IF EXISTS notification_events;
-- ============================================================================
