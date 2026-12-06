CREATE TABLE crafts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), slug text NOT NULL UNIQUE, name_en text NOT NULL, name_hi text,
  history_text text, history_language text REFERENCES languages, region_summary text,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','published','archived')),
  authored_by uuid NOT NULL REFERENCES users, created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(), version integer NOT NULL DEFAULT 1
);
CREATE TABLE craft_sources (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), craft_id uuid NOT NULL REFERENCES crafts,
  claim_ref text NOT NULL, source_title text NOT NULL, source_url text, citation text, added_by uuid REFERENCES users
);
CREATE TABLE candidate_makers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), label text NOT NULL,
  status text NOT NULL DEFAULT 'unassigned' CHECK (status IN ('unassigned','assigned','contact_attempted','contacted','interested','declined','unreachable','onboarding','closed')),
  area_id uuid REFERENCES areas, assigned_to uuid REFERENCES users, maker_id uuid REFERENCES makers,
  closed_reason text, reopened_at timestamptz, created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(), version integer NOT NULL DEFAULT 1
);
ALTER TABLE makers ADD FOREIGN KEY (created_from_candidate_id) REFERENCES candidate_makers;
CREATE TABLE posts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), contributor_id uuid REFERENCES users, anonymous_actor_hash bytea,
  title text, body text NOT NULL, language_code text NOT NULL REFERENCES languages, craft_id uuid REFERENCES crafts,
  maker_credit_name text, candidate_maker_id uuid REFERENCES candidate_makers, linked_maker_id uuid REFERENCES makers,
  approx_place text, area_id uuid REFERENCES areas, took_photos boolean NOT NULL, knows_maker_how text, details_from_maker text,
  status text NOT NULL DEFAULT 'submitted' CHECK (status IN ('submitted','held','published','limited','hidden','removed')),
  trust_label text NOT NULL DEFAULT 'community_story' CHECK (trust_label IN ('community_story','maker_confirmed')),
  held_reason text, published_at timestamptz, created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(), version integer NOT NULL DEFAULT 1,
  search tsvector GENERATED ALWAYS AS (to_tsvector('simple',coalesce(title,'') || ' ' || body)) STORED,
  CHECK (contributor_id IS NOT NULL OR anonymous_actor_hash IS NOT NULL),
  CHECK (trust_label <> 'maker_confirmed' OR linked_maker_id IS NOT NULL)
);
CREATE INDEX post_search ON posts USING gin(search);
CREATE INDEX post_status ON posts(status,published_at DESC);
CREATE TABLE post_private_leads (
  post_id uuid PRIMARY KEY REFERENCES posts, maker_phone_e164 text, maker_address text, notes text
);
CREATE TABLE post_media (
  post_id uuid NOT NULL REFERENCES posts, media_id uuid NOT NULL REFERENCES media_assets,
  position integer NOT NULL, caption text, taken_by_contributor boolean NOT NULL, credit text,
  PRIMARY KEY (post_id,media_id)
);
CREATE TABLE post_reactions (
  post_id uuid NOT NULL REFERENCES posts, user_id uuid NOT NULL REFERENCES users,
  kind text NOT NULL CHECK (kind = 'like'), created_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY (post_id,user_id,kind)
);
CREATE TABLE post_saves (
  post_id uuid NOT NULL REFERENCES posts, user_id uuid NOT NULL REFERENCES users,
  created_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY (post_id,user_id)
);
CREATE TABLE post_comments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), post_id uuid NOT NULL REFERENCES posts, author_id uuid REFERENCES users,
  body text NOT NULL, status text NOT NULL DEFAULT 'visible' CHECK (status IN ('visible','hidden','removed')),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE post_interests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), post_id uuid NOT NULL REFERENCES posts,
  user_id uuid REFERENCES users, anonymous_actor_hash bytea, intent text NOT NULL CHECK (intent IN ('learn','buy_work')),
  note text, created_at timestamptz NOT NULL DEFAULT now(), CHECK (user_id IS NOT NULL OR anonymous_actor_hash IS NOT NULL)
);
CREATE UNIQUE INDEX unique_post_interest ON post_interests(post_id,user_id,intent) WHERE user_id IS NOT NULL;
CREATE TABLE post_claims (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), post_id uuid NOT NULL REFERENCES posts,
  claimant_name text, claimant_contact text, claimed_maker_id uuid REFERENCES makers,
  status text NOT NULL DEFAULT 'submitted' CHECK (status IN ('submitted','verifying','verified','rejected')),
  evidence_summary text, assigned_to uuid REFERENCES users, verified_by uuid REFERENCES users,
  verified_at timestamptz, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE claim_actions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), claim_id uuid NOT NULL REFERENCES post_claims,
  action text NOT NULL CHECK (action IN ('confirm','add','correct','dispute','request_removal')),
  content_text text, language_code text REFERENCES languages, attributed_to text NOT NULL DEFAULT 'maker' CHECK (attributed_to = 'maker'),
  approval_id uuid REFERENCES approvals, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE reports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), target_type text NOT NULL CHECK (target_type IN ('post','comment','maker_profile')),
  target_id uuid NOT NULL, reporter_user_id uuid REFERENCES users, anonymous_actor_hash bytea,
  reason text NOT NULL CHECK (reason IN ('copied_images','false_attribution','inaccurate','spam','offensive','duplicate','other')),
  details text, created_at timestamptz NOT NULL DEFAULT now(), CHECK (reporter_user_id IS NOT NULL OR anonymous_actor_hash IS NOT NULL)
);
CREATE TABLE moderation_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), source text NOT NULL CHECK (source IN ('report','auto_check','claim','manual')),
  target_type text, target_id uuid, report_id uuid REFERENCES reports,
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open','in_review','clarification_requested','resolved')),
  assigned_to uuid REFERENCES users, case_id uuid, opened_at timestamptz DEFAULT now(), resolved_at timestamptz
);
CREATE TABLE moderation_actions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), item_id uuid NOT NULL REFERENCES moderation_items,
  action text NOT NULL CHECK (action IN ('publish','limit','hide','request_clarification','merge_duplicate','restore','remove')),
  reason text NOT NULL, actor_id uuid NOT NULL REFERENCES staff_profiles, merge_into_post_id uuid REFERENCES posts,
  performed_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE content_translations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), entity_type text NOT NULL, entity_id uuid NOT NULL, field text NOT NULL,
  language_code text NOT NULL REFERENCES languages, text text NOT NULL, origin text NOT NULL CHECK (origin IN ('human','machine')),
  author_id uuid REFERENCES users, reviewed_by uuid REFERENCES users, provider text, is_simulated boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(), UNIQUE(entity_type,entity_id,field,language_code,origin),
  CHECK (origin <> 'machine' OR provider IS NOT NULL), CHECK ((provider IS NOT DISTINCT FROM 'simulated') = is_simulated)
);
CREATE TABLE candidate_post_links (
  candidate_id uuid NOT NULL REFERENCES candidate_makers, post_id uuid NOT NULL REFERENCES posts,
  match_confidence numeric(4,3) NOT NULL CHECK (match_confidence BETWEEN 0 AND 1), match_basis text NOT NULL,
  linked_by_type text NOT NULL CHECK (linked_by_type IN ('system','staff')), PRIMARY KEY(candidate_id,post_id)
);
CREATE TABLE merge_suggestions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), candidate_a uuid NOT NULL REFERENCES candidate_makers, candidate_b uuid NOT NULL REFERENCES candidate_makers,
  confidence numeric(4,3) NOT NULL CHECK (confidence BETWEEN 0 AND 1), reasons jsonb NOT NULL,
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open','merged','rejected')), resolved_by uuid REFERENCES staff_profiles, resolved_at timestamptz,
  CHECK (candidate_a < candidate_b), UNIQUE(candidate_a,candidate_b), CHECK (status <> 'merged' OR resolved_by IS NOT NULL)
);
CREATE TABLE outreach_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), candidate_id uuid NOT NULL REFERENCES candidate_makers,
  event_type text NOT NULL CHECK (event_type IN ('assigned','attempt','contacted','interested','declined','unreachable','override_rank','reopen','onboarding_started','closed')),
  actor_id uuid NOT NULL REFERENCES staff_profiles, channel text, outcome text, notes text,
  next_attempt_at timestamptz, reason text, occurred_at timestamptz NOT NULL DEFAULT now(),
  CHECK (event_type NOT IN ('override_rank','reopen') OR reason IS NOT NULL)
);
CREATE TABLE outreach_scores (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), candidate_id uuid NOT NULL REFERENCES candidate_makers,
  computed_at timestamptz NOT NULL DEFAULT now(), config_version text NOT NULL,
  total numeric(8,3) NOT NULL, components jsonb NOT NULL, reasons jsonb NOT NULL, post_ids uuid[] NOT NULL
);
