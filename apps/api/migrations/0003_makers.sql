CREATE TABLE media_assets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), owner_type text NOT NULL, owner_id uuid NOT NULL,
  storage_key text NOT NULL UNIQUE, mime text NOT NULL, bytes bigint NOT NULL CHECK (bytes >= 0),
  width integer, height integer, sha256 bytea NOT NULL, visibility text NOT NULL CHECK (visibility IN ('public','private')),
  variants jsonb, exif_stripped boolean NOT NULL DEFAULT true, uploaded_by_type text NOT NULL, uploaded_by_id uuid,
  scan_status text NOT NULL DEFAULT 'not_scanned', created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX media_owner ON media_assets(owner_type,owner_id);
CREATE TABLE makers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), display_name text NOT NULL,
  maker_kind text NOT NULL DEFAULT 'individual' CHECK (maker_kind IN ('individual','collective')),
  area_id uuid NOT NULL REFERENCES areas, assigned_coordinator_id uuid REFERENCES users,
  story_status text NOT NULL DEFAULT 'unconfirmed' CHECK (story_status IN ('unconfirmed','confirmed','withdrawn')),
  selling_status text NOT NULL DEFAULT 'not_selling' CHECK (selling_status IN ('not_selling','onboarding','official_partner','paused','exited')),
  accepts_commissions boolean NOT NULL DEFAULT false, commission_open_limit integer CHECK (commission_open_limit >= 0),
  made_for_you_enabled boolean NOT NULL DEFAULT false, primary_language text NOT NULL REFERENCES languages,
  created_from_candidate_id uuid, created_by uuid NOT NULL REFERENCES users,
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(), version integer NOT NULL DEFAULT 1,
  CHECK (NOT accepts_commissions OR commission_open_limit IS NOT NULL)
);
CREATE TABLE maker_private (
  maker_id uuid PRIMARY KEY REFERENCES makers, phone_e164 text, alt_phone_e164 text, address_line text,
  postcode char(6), lat numeric(9,6), lng numeric(9,6), device_capability text, notes_internal text,
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE maker_preferences (
  maker_id uuid PRIMARY KEY REFERENCES makers, preferred_view text NOT NULL DEFAULT 'simple' CHECK (preferred_view IN ('simple','studio')),
  channel_pref text NOT NULL DEFAULT 'mixed' CHECK (channel_pref IN ('voice','written','studio','mixed')),
  call_window_start time, call_window_end time, timezone text NOT NULL DEFAULT 'Asia/Kolkata',
  callback_requested boolean NOT NULL DEFAULT false, packing_pref text,
  opt_out_calls boolean NOT NULL DEFAULT false
);
CREATE TABLE approvals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), subject_type text NOT NULL CHECK (subject_type IN
    ('maker_profile','maker_story','maker_selling','listing_terms','option_set','payout_terms','custom_capability',
     'commission_proposal','mfy_spec','order_revision','delegation','recording_consent')),
  subject_id uuid NOT NULL, subject_version integer NOT NULL DEFAULT 1 CHECK (subject_version > 0),
  party text NOT NULL CHECK (party IN ('maker','buyer','trusted_contact')),
  actor_type text NOT NULL CHECK (actor_type IN ('maker','buyer','trusted_contact','staff_assisted')),
  actor_user_id uuid REFERENCES users, maker_id uuid REFERENCES makers, token_id uuid, delegation_id uuid,
  assisting_staff_id uuid REFERENCES staff_profiles, method text NOT NULL CHECK (method IN
    ('otp_simulated','otp_real','coordinator_assisted_spoken','call_keypad','call_voice','studio_login','buyer_web_session')),
  language text NOT NULL REFERENCES languages, recording_ref uuid REFERENCES media_assets DEFERRABLE INITIALLY DEFERRED,
  consent_to_recording boolean, statement_text text NOT NULL, approved_at timestamptz NOT NULL DEFAULT now(),
  is_simulated boolean NOT NULL, UNIQUE (subject_type,subject_id,subject_version,party),
  CHECK (party <> 'maker' OR maker_id IS NOT NULL),
  CHECK (party <> 'buyer' OR actor_user_id IS NOT NULL),
  CHECK (actor_type <> 'staff_assisted' OR (assisting_staff_id IS NOT NULL AND method = 'coordinator_assisted_spoken')),
  CHECK (method <> 'coordinator_assisted_spoken' OR (recording_ref IS NOT NULL AND consent_to_recording IS TRUE)),
  CHECK (method <> 'otp_simulated' OR is_simulated),
  CHECK (method <> 'otp_real' OR NOT is_simulated)
);
CREATE TABLE approval_withdrawals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), approval_id uuid NOT NULL UNIQUE REFERENCES approvals,
  withdrawn_by_type text NOT NULL, withdrawn_by_id uuid, reason text NOT NULL,
  withdrawn_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE delegations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), maker_id uuid NOT NULL REFERENCES makers,
  contact_name text NOT NULL, contact_phone_e164 text NOT NULL, relationship text,
  scopes text[] NOT NULL CHECK (scopes <@ ARRAY['view','respond_requests','approve_terms','upload_images','receive_calls']),
  granted_via_approval_id uuid NOT NULL REFERENCES approvals, valid_from timestamptz NOT NULL DEFAULT now(),
  valid_until timestamptz, revoked_at timestamptz, revoked_by uuid
);
CREATE TABLE maker_tokens (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), tier smallint NOT NULL CHECK (tier IN (1,2,3)),
  token_hash bytea NOT NULL UNIQUE, maker_id uuid NOT NULL REFERENCES makers, delegation_id uuid REFERENCES delegations,
  purpose text NOT NULL, subject_type text, subject_id uuid, subject_version integer,
  second_step_method text CHECK (second_step_method IN ('otp_simulated','otp_real','coordinator_assisted_spoken','call_keypad','call_voice','studio_login')),
  issued_by_type text NOT NULL CHECK (issued_by_type IN ('system','staff','maker')),
  issued_by_id uuid, delivery_message_id uuid, issued_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL, first_used_at timestamptz, use_count integer NOT NULL DEFAULT 0,
  max_uses integer, revoked_at timestamptz, revoked_by uuid, revoked_reason text,
  CHECK (expires_at > issued_at),
  CHECK ((tier = 1 AND purpose IN ('availability_response','mfy_response','commission_turn','image_page') AND subject_type IS NOT NULL AND subject_id IS NOT NULL) OR
    (tier = 2 AND purpose = 'simple_view' AND subject_type IS NULL AND subject_id IS NULL AND subject_version IS NULL) OR
    (tier = 3 AND purpose = 'binding_approval' AND subject_type IS NOT NULL AND subject_id IS NOT NULL
      AND subject_version IS NOT NULL AND max_uses IS NOT DISTINCT FROM 1 AND second_step_method IS NOT NULL))
);
ALTER TABLE approvals ADD FOREIGN KEY (token_id) REFERENCES maker_tokens;
ALTER TABLE approvals ADD FOREIGN KEY (delegation_id) REFERENCES delegations;
CREATE TABLE token_uses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), token_id uuid NOT NULL REFERENCES maker_tokens,
  used_at timestamptz NOT NULL DEFAULT now(), action text NOT NULL,
  result text NOT NULL CHECK (result IN ('ok','denied_expired','denied_revoked','denied_scope','denied_tier')),
  ip_hash bytea, ua_hash bytea
);
CREATE TABLE maker_credentials (
  maker_id uuid PRIMARY KEY REFERENCES makers, login_identifier citext UNIQUE NOT NULL,
  password_hash text NOT NULL, enabled boolean NOT NULL DEFAULT false, invited_by uuid REFERENCES users,
  invited_at timestamptz, activated_at timestamptz, last_login_at timestamptz
);
CREATE TABLE payout_accounts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), maker_id uuid NOT NULL REFERENCES makers,
  method text NOT NULL CHECK (method IN ('bank_account','upi')), account_holder text NOT NULL,
  encrypted_details bytea NOT NULL, key_version int NOT NULL, last4 text NOT NULL,
  verification_status text NOT NULL DEFAULT 'unverified' CHECK (verification_status IN ('unverified','verified','failed')),
  verified_by uuid REFERENCES users, verified_at timestamptz, is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX active_payout_account ON payout_accounts(maker_id) WHERE is_active;
