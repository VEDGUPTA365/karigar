CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE EXTENSION IF NOT EXISTS citext;
CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE EXTENSION IF NOT EXISTS unaccent;

CREATE FUNCTION forbid_update_delete() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION '% is append-only', TG_TABLE_NAME USING ERRCODE = '23000';
END
$$;

CREATE TABLE languages (
  code text PRIMARY KEY, name_native text NOT NULL, name_en text NOT NULL, script text NOT NULL,
  direction text NOT NULL DEFAULT 'ltr' CHECK (direction IN ('ltr','rtl')),
  ui_enabled boolean NOT NULL DEFAULT false, content_enabled boolean NOT NULL DEFAULT false,
  call_enabled boolean NOT NULL DEFAULT false, stt_enabled boolean NOT NULL DEFAULT false,
  tts_enabled boolean NOT NULL DEFAULT false, translate_enabled boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE areas (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), code text UNIQUE NOT NULL,
  name text NOT NULL, state text NOT NULL, district text,
  in_pilot boolean NOT NULL DEFAULT false, created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE config_parameters (
  key text PRIMARY KEY, value jsonb,
  status text NOT NULL DEFAULT 'UNSET' CHECK (status IN ('UNSET','TEST_VALUE','APPROVED')),
  source_decision text NOT NULL, label text NOT NULL, description text, updated_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT c34_config_value CHECK ((status = 'UNSET') = (value IS NULL) AND value IS DISTINCT FROM 'null'::jsonb)
);
CREATE TABLE config_history (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), key text NOT NULL REFERENCES config_parameters,
  old_value jsonb, new_value jsonb, old_status text, new_status text NOT NULL,
  changed_by uuid NOT NULL, reason text NOT NULL, decision_log_ref text,
  changed_at timestamptz NOT NULL DEFAULT now()
);
