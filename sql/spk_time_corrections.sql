CREATE TABLE IF NOT EXISTS spk_time_corrections (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  id_spk bigint NOT NULL,
  corrected_at timestamptz NOT NULL DEFAULT now(),
  corrected_by text NOT NULL,
  reason text NOT NULL CHECK (btrim(reason) <> ''),
  changes jsonb NOT NULL
);
