CREATE TABLE store_points (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), name text NOT NULL, area_id uuid NOT NULL REFERENCES areas,
  address text NOT NULL, is_walk_in boolean NOT NULL DEFAULT false, active boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE pieces (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), maker_id uuid NOT NULL REFERENCES makers,
  kind text NOT NULL CHECK (kind IN ('exact_piece','design')), title text NOT NULL, title_language text NOT NULL REFERENCES languages,
  process_story text, story_language text REFERENCES languages, materials_text text, dimensions_text text,
  weight_g integer, fragility text CHECK (fragility IN ('low','medium','high')),
  custody text NOT NULL CHECK (custody IN ('karigar_store','maker')), store_point_id uuid REFERENCES store_points,
  inventory_state text NOT NULL DEFAULT 'not_received' CHECK (inventory_state IN ('not_received','received','in_dispatch','dispatched','sold')),
  search tsvector GENERATED ALWAYS AS (to_tsvector('simple',title || ' ' || coalesce(materials_text,''))) STORED,
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(), version integer NOT NULL DEFAULT 1,
  CHECK (custody <> 'karigar_store' OR (store_point_id IS NOT NULL AND kind = 'exact_piece')),
  CHECK (kind <> 'design' OR custody = 'maker')
);
CREATE INDEX pieces_search ON pieces USING gin(search);
CREATE INDEX pieces_title_trigram ON pieces USING gin (title gin_trgm_ops);
CREATE TABLE piece_media (
  piece_id uuid NOT NULL REFERENCES pieces, media_id uuid NOT NULL REFERENCES media_assets,
  position integer NOT NULL, represents text NOT NULL CHECK (represents IN ('exact_piece','example','process','maker')),
  caption text, PRIMARY KEY(piece_id,media_id)
);
CREATE TABLE listings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), piece_id uuid NOT NULL REFERENCES pieces, maker_id uuid NOT NULL REFERENCES makers,
  listing_type text NOT NULL CHECK (listing_type IN ('store_held','maker_held','made_for_you','commission')),
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','awaiting_maker_approval','approved_unpublished','published','paused','sold','withdrawn')),
  live_terms_version_id uuid, pending_terms_version_id uuid, published_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(), version integer NOT NULL DEFAULT 1,
  CHECK (status <> 'published' OR live_terms_version_id IS NOT NULL)
);
CREATE UNIQUE INDEX listing_exact_piece ON listings(piece_id)
  WHERE listing_type IN ('store_held','maker_held') AND status NOT IN ('withdrawn','sold');
CREATE TABLE listing_terms_versions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), listing_id uuid NOT NULL REFERENCES listings DEFERRABLE INITIALLY DEFERRED,
  version_no integer NOT NULL CHECK (version_no > 0), title text NOT NULL, body_language text NOT NULL REFERENCES languages,
  description text NOT NULL, price_paise bigint NOT NULL CHECK (price_paise >= 0),
  maker_payout_paise bigint NOT NULL CHECK (maker_payout_paise BETWEEN 0 AND price_paise),
  fee_lines jsonb NOT NULL, shipping_estimate jsonb,
  dispatch_estimate_days_min integer, dispatch_estimate_days_max integer, making_estimate_days_min integer, making_estimate_days_max integer,
  packing_by text NOT NULL CHECK (packing_by IN ('maker','karigar')),
  availability_model text NOT NULL CHECK (availability_model IN ('exact_piece','made_to_order','slots')),
  custody_statement text NOT NULL, policy_text_version text NOT NULL, option_set_id uuid, capacity_limit integer,
  created_by uuid NOT NULL REFERENCES users, created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(listing_id,version_no), UNIQUE(id,option_set_id)
);
ALTER TABLE listings ADD FOREIGN KEY (live_terms_version_id) REFERENCES listing_terms_versions DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE listings ADD FOREIGN KEY (pending_terms_version_id) REFERENCES listing_terms_versions DEFERRABLE INITIALLY DEFERRED;
CREATE TABLE option_groups (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), set_id uuid NOT NULL, listing_terms_version_id uuid NOT NULL,
  FOREIGN KEY (listing_terms_version_id,set_id) REFERENCES listing_terms_versions(id,option_set_id),
  code text NOT NULL, label_en text NOT NULL, label_hi text, required boolean NOT NULL DEFAULT true, position integer NOT NULL,
  UNIQUE(set_id,code)
);
CREATE TABLE option_values (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), group_id uuid NOT NULL REFERENCES option_groups,
  code text NOT NULL, label_en text NOT NULL, label_hi text, price_delta_paise bigint NOT NULL DEFAULT 0,
  making_days_delta integer NOT NULL DEFAULT 0, maker_payout_delta_paise bigint NOT NULL DEFAULT 0, sort integer,
  active boolean NOT NULL DEFAULT true, UNIQUE(group_id,code)
);
CREATE TABLE option_rules (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), set_id uuid NOT NULL, rule_type text NOT NULL CHECK (rule_type IN ('incompatible','requires')),
  value_a_id uuid NOT NULL REFERENCES option_values, value_b_id uuid NOT NULL REFERENCES option_values,
  message_en text, CHECK (value_a_id <> value_b_id)
);
CREATE TABLE capacity_slots (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), listing_id uuid NOT NULL REFERENCES listings, maker_id uuid NOT NULL REFERENCES makers,
  total_slots integer NOT NULL CHECK(total_slots > 0), reserved_slots integer NOT NULL DEFAULT 0,
  window_start date, window_end date, committed_by_approval_id uuid NOT NULL REFERENCES approvals, rule_ref text,
  CHECK(reserved_slots BETWEEN 0 AND total_slots)
);
CREATE TABLE taxonomy_terms (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), kind text NOT NULL, slug text NOT NULL, label_en text NOT NULL,
  label_hi text, UNIQUE(kind,slug)
);
CREATE TABLE listing_taxonomy (
  listing_id uuid NOT NULL REFERENCES listings, term_id uuid NOT NULL REFERENCES taxonomy_terms,
  confirmed_by uuid NOT NULL REFERENCES staff_profiles, PRIMARY KEY(listing_id,term_id)
);
CREATE TABLE search_synonyms (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), term text NOT NULL, equivalent text NOT NULL,
  language_code text REFERENCES languages, UNIQUE(term,equivalent)
);
