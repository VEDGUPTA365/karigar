CREATE TABLE users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), email citext NOT NULL UNIQUE, email_verified_at timestamptz,
  password_hash text NOT NULL, display_name text NOT NULL,
  phone_e164 text NOT NULL CHECK (phone_e164 ~ '^\+91[6-9][0-9]{9}$'),
  preferred_language text NOT NULL DEFAULT 'en' REFERENCES languages,
  user_kind text NOT NULL DEFAULT 'buyer' CHECK (user_kind IN ('buyer','staff')),
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','suspended','deactivated','anonymised')),
  failed_login_count integer NOT NULL DEFAULT 0, locked_until timestamptz, last_login_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
  version integer NOT NULL DEFAULT 1
);
ALTER TABLE config_parameters ADD FOREIGN KEY (updated_by) REFERENCES users;
ALTER TABLE config_history ADD FOREIGN KEY (changed_by) REFERENCES users;

CREATE TABLE staff_profiles (
  user_id uuid PRIMARY KEY REFERENCES users, staff_role text NOT NULL CHECK (staff_role IN ('admin','coordinator')),
  must_change_password boolean NOT NULL DEFAULT true, is_seed boolean NOT NULL DEFAULT false,
  created_by uuid NOT NULL REFERENCES users, deactivated_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (created_by <> user_id OR (is_seed AND staff_role = 'admin'))
);
CREATE TABLE staff_areas (
  user_id uuid NOT NULL REFERENCES staff_profiles, area_id uuid NOT NULL REFERENCES areas,
  PRIMARY KEY (user_id, area_id)
);
CREATE TABLE permissions (code text PRIMARY KEY, description text NOT NULL);
CREATE TABLE user_permissions (
  user_id uuid NOT NULL REFERENCES staff_profiles, permission_code text NOT NULL REFERENCES permissions,
  granted_by uuid NOT NULL REFERENCES users, granted_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, permission_code)
);
CREATE TABLE sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL REFERENCES users,
  token_hash bytea NOT NULL UNIQUE, csrf_secret_hash bytea NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(), last_seen_at timestamptz NOT NULL DEFAULT now(),
  idle_expires_at timestamptz NOT NULL, absolute_expires_at timestamptz NOT NULL,
  revoked_at timestamptz, revoked_reason text, ip_hash bytea, ua_hash bytea
);
CREATE INDEX active_sessions ON sessions(user_id) WHERE revoked_at IS NULL;
CREATE TABLE email_verifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL REFERENCES users,
  email citext NOT NULL, token_hash bytea NOT NULL UNIQUE, expires_at timestamptz NOT NULL,
  used_at timestamptz, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE password_resets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL REFERENCES users,
  token_hash bytea NOT NULL UNIQUE, expires_at timestamptz NOT NULL,
  used_at timestamptz, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE rate_limits (
  key text PRIMARY KEY, hits integer NOT NULL, expires_at timestamptz NOT NULL
);
