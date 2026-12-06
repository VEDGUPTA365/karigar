CREATE TABLE call_attempts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), subject_type text NOT NULL CHECK(subject_type IN
    ('availability_request','order_mfy','commission_turn','proposal_readback','proposal_approval','visual_brief','general')),
  subject_id uuid NOT NULL, maker_id uuid NOT NULL REFERENCES makers, to_phone_e164 text NOT NULL, language text NOT NULL REFERENCES languages,
  script_ref text NOT NULL, attempt_no integer NOT NULL CHECK(attempt_no > 0),
  status text NOT NULL DEFAULT 'scheduled' CHECK(status IN ('scheduled','ringing','in_conversation','done','failed','abandoned')),
  result text CHECK(result IN ('accepted','declined','callback_requested','question','proposal_spoken','keypad_approval','voice_approval','no_answer','busy')),
  result_payload jsonb, scheduled_for timestamptz NOT NULL, started_at timestamptz, ended_at timestamptz, provider text NOT NULL,
  provider_ref text, recording_media_id uuid REFERENCES media_assets, recording_consent boolean, is_simulated boolean NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(), CHECK((provider = 'simulated') = is_simulated),
  CHECK(recording_media_id IS NULL OR recording_consent IS TRUE),
  UNIQUE(subject_type,subject_id,attempt_no), UNIQUE(provider,provider_ref)
);
CREATE UNIQUE INDEX one_live_call ON call_attempts(subject_type,subject_id) WHERE status IN ('ringing','in_conversation');
CREATE TABLE message_templates (
  ref text NOT NULL, channel text NOT NULL, language text NOT NULL REFERENCES languages, subject text, body text NOT NULL,
  variables text[] NOT NULL DEFAULT '{}', status text NOT NULL DEFAULT 'active', PRIMARY KEY(ref,language)
);
CREATE TABLE messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), channel text NOT NULL CHECK(channel IN ('email','sms','whatsapp','in_app')),
  recipient_type text NOT NULL CHECK(recipient_type IN ('user','maker','trusted_contact')), recipient_id uuid, to_address text NOT NULL,
  template_ref text NOT NULL, language text REFERENCES languages, body_rendered text NOT NULL, subject_type text, subject_id uuid,
  status text NOT NULL DEFAULT 'queued' CHECK(status IN ('queued','sent','delivered','failed')),
  provider text NOT NULL, provider_ref text, is_simulated boolean NOT NULL, sent_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(), CHECK((provider = 'simulated') = is_simulated), UNIQUE(provider,provider_ref)
);
CREATE TABLE translations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), source_language text NOT NULL REFERENCES languages, target_language text NOT NULL REFERENCES languages,
  source_text text NOT NULL, translated_text text NOT NULL, confidence numeric(4,3) CHECK(confidence BETWEEN 0 AND 1), domain_hints jsonb,
  provider text NOT NULL, is_simulated boolean NOT NULL, created_at timestamptz NOT NULL DEFAULT now(), CHECK((provider = 'simulated') = is_simulated)
);
CREATE TABLE transcripts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), audio_media_id uuid NOT NULL REFERENCES media_assets, language text NOT NULL REFERENCES languages,
  text text NOT NULL, confidence numeric(4,3) CHECK(confidence BETWEEN 0 AND 1), provider text NOT NULL, is_simulated boolean NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(), CHECK((provider = 'simulated') = is_simulated)
);
CREATE TABLE cases (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), case_no text UNIQUE NOT NULL, class text NOT NULL CHECK(class IN
    ('post_identity_dispute','candidate_outreach','maker_onboarding','physical_brief','availability_failure','pickup_delivery','damage','payment_payout','translation_commission','general_enquiry')),
  severity text NOT NULL DEFAULT 'normal' CHECK(severity IN ('low','normal','high','urgent')),
  status text NOT NULL DEFAULT 'open' CHECK(status IN ('open','assigned','in_progress','awaiting_user','awaiting_local','escalated','resolved','closed')),
  origin_type text NOT NULL, origin_id uuid NOT NULL, opened_by_type text NOT NULL, opened_by_id uuid,
  owner_id uuid REFERENCES staff_profiles, area_id uuid REFERENCES areas, maker_contact_user uuid REFERENCES users,
  reason text NOT NULL, next_action text, next_action_due_at timestamptz,
  order_id uuid REFERENCES orders, commission_id uuid REFERENCES commissions, post_id uuid REFERENCES posts,
  opened_at timestamptz NOT NULL DEFAULT now(), resolved_at timestamptz, closed_at timestamptz, resolution text,
  version integer NOT NULL DEFAULT 1,
  CHECK(status = 'open' OR owner_id IS NOT NULL), CHECK(status NOT IN ('resolved','closed') OR resolution IS NOT NULL)
);
CREATE INDEX case_owner_status ON cases(owner_id,status);
CREATE INDEX case_area_status ON cases(area_id,status);
CREATE TABLE case_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), case_id uuid NOT NULL REFERENCES cases,
  event_type text NOT NULL CHECK(event_type IN ('opened','assigned','handoff','escalated','status_changed','note_added','user_update','evidence_added','resolved','reopened','closed')),
  from_owner uuid REFERENCES staff_profiles, to_owner uuid REFERENCES staff_profiles, next_action text, actor_id uuid REFERENCES users,
  actor_type text, payload jsonb, occurred_at timestamptz NOT NULL DEFAULT now(),
  CHECK(event_type NOT IN ('assigned','handoff','escalated') OR (to_owner IS NOT NULL AND next_action IS NOT NULL))
);
CREATE TABLE case_notes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), case_id uuid NOT NULL REFERENCES cases,
  visibility text NOT NULL CHECK(visibility IN ('internal','buyer_visible')), body text NOT NULL,
  author_id uuid NOT NULL REFERENCES users, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE tasks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), case_id uuid REFERENCES cases,
  kind text NOT NULL CHECK(kind IN ('maker_visit','brief_delivery','pickup','callback','physical_check','other')),
  maker_id uuid REFERENCES makers, area_id uuid NOT NULL REFERENCES areas, assignee_id uuid REFERENCES users,
  status text NOT NULL DEFAULT 'open' CHECK(status IN ('open','in_progress','done','failed_attempt','cancelled')),
  due_at timestamptz, attempts integer NOT NULL DEFAULT 0, last_failure_reason text, next_attempt_at timestamptz,
  grouped_visit_id uuid, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid REFERENCES users, maker_id uuid REFERENCES makers,
  kind text NOT NULL CHECK(kind IN ('request','availability_confirmation','mutual_agreement','payment','making','dispatch','help_update','moderation','system')),
  title text NOT NULL, body text NOT NULL, link text, subject_type text, subject_id uuid, read_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(), CHECK(user_id IS NOT NULL OR maker_id IS NOT NULL)
);
CREATE TABLE notification_preferences (
  user_id uuid PRIMARY KEY REFERENCES users, email_enabled boolean, in_app_enabled boolean, language text REFERENCES languages,
  quiet_start time, quiet_end time
);
CREATE TABLE audit_log (
  id bigserial PRIMARY KEY, occurred_at timestamptz NOT NULL DEFAULT now(), actor_type text NOT NULL CHECK(actor_type IN
    ('user','maker_token','trusted_contact','staff','system','simulator')), actor_id uuid, actor_role text, token_id uuid,
  ip_hash bytea, ua_hash bytea, action text NOT NULL, entity_type text NOT NULL, entity_id uuid,
  before jsonb, after jsonb, reason text, request_id text, is_simulated boolean NOT NULL DEFAULT false
);
CREATE INDEX audit_entity ON audit_log(entity_type,entity_id,occurred_at);
CREATE TABLE metric_events (
  id bigserial PRIMARY KEY, kind text NOT NULL, occurred_at timestamptz NOT NULL DEFAULT now(),
  area_id uuid, maker_id uuid, subject_type text, subject_id uuid, value numeric, dims jsonb
);
ALTER TABLE maker_tokens ADD FOREIGN KEY(delivery_message_id) REFERENCES messages;
ALTER TABLE moderation_items ADD FOREIGN KEY(case_id) REFERENCES cases;
ALTER TABLE evidence_files ADD FOREIGN KEY(case_id) REFERENCES cases;
ALTER TABLE refunds ADD FOREIGN KEY(case_id) REFERENCES cases;
ALTER TABLE availability_requests ADD FOREIGN KEY(response_call_id) REFERENCES call_attempts;
ALTER TABLE visual_brief_deliveries ADD FOREIGN KEY(task_id) REFERENCES tasks;
ALTER TABLE thread_turns ADD FOREIGN KEY(translation_id) REFERENCES translations;
ALTER TABLE thread_turns ADD FOREIGN KEY(source_call_id) REFERENCES call_attempts;
ALTER TABLE thread_turns ADD FOREIGN KEY(source_message_id) REFERENCES messages;
CREATE TABLE processed_domain_events (
  event_id bigint PRIMARY KEY REFERENCES domain_event_outbox, processed_at timestamptz NOT NULL DEFAULT now()
);
