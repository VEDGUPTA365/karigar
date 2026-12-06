CREATE TABLE studio_invites (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), maker_id uuid NOT NULL REFERENCES makers,
  token_hash bytea NOT NULL UNIQUE, issued_by uuid NOT NULL REFERENCES staff_profiles,
  expires_at timestamptz NOT NULL, used_at timestamptz, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE studio_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), maker_id uuid NOT NULL REFERENCES maker_credentials,
  token_hash bytea NOT NULL UNIQUE, csrf_secret_hash bytea NOT NULL,
  expires_at timestamptz NOT NULL, revoked_at timestamptz, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX studio_session_maker ON studio_sessions(maker_id) WHERE revoked_at IS NULL;
