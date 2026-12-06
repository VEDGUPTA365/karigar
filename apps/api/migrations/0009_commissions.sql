CREATE TABLE commissions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), commission_no text UNIQUE NOT NULL, buyer_id uuid NOT NULL REFERENCES users, maker_id uuid NOT NULL REFERENCES makers,
  status text NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','request_sent','maker_interested','proposal_sent','both_approved_advance_due','in_progress','ready','dispatched','delivered','declined','withdrawn','expired','cancelled','disputed')),
  current_proposal_id uuid, agreed_proposal_id uuid, image_page_viewed_at timestamptz, references_reviewed_at timestamptz,
  references_reviewed_via text CHECK(references_reviewed_via IN ('image_page','printout_shown')),
  ship_to jsonb, ship_pincode char(6) REFERENCES serviceable_pincodes, is_simulated boolean NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(), version integer NOT NULL DEFAULT 1,
  CHECK(agreed_proposal_id IS NULL OR status NOT IN ('draft','request_sent','maker_interested'))
);
CREATE TABLE commission_briefs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), commission_id uuid NOT NULL REFERENCES commissions,
  brief_version integer NOT NULL DEFAULT 1 CHECK(brief_version > 0), object_use text NOT NULL,
  dimensions_text text, material_text text, colour_text text, must_haves text, flexible_points text,
  budget_min_paise bigint CHECK(budget_min_paise >= 0), budget_max_paise bigint CHECK(budget_max_paise >= budget_min_paise),
  desired_date date, source text NOT NULL CHECK(source IN ('form','dictated_ai_draft')), ai_draft_ref uuid,
  buyer_confirmed_at timestamptz NOT NULL, language text NOT NULL REFERENCES languages,
  UNIQUE(commission_id,brief_version)
);
CREATE TABLE brief_images (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), brief_id uuid NOT NULL REFERENCES commission_briefs,
  media_id uuid NOT NULL REFERENCES media_assets, note text NOT NULL DEFAULT '',
  role text NOT NULL CHECK(role IN ('shape_only','colour_inspiration','material','general')),
  visually_essential boolean NOT NULL DEFAULT false, position integer NOT NULL
);
CREATE TABLE thread_turns (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), commission_id uuid NOT NULL REFERENCES commissions, seq integer NOT NULL,
  speaker text NOT NULL CHECK(speaker IN ('buyer','maker','system_notice')), original_language text NOT NULL REFERENCES languages,
  original_text text, original_audio_media_id uuid REFERENCES media_assets, translated_text text,
  translated_language text REFERENCES languages, translation_id uuid, translation_confidence numeric(4,3),
  contains_high_impact boolean NOT NULL DEFAULT false, high_impact_fields jsonb,
  review_status text NOT NULL DEFAULT 'not_required' CHECK(review_status IN ('not_required','pending_human_review','reviewed_ok','reviewed_corrected')),
  concern_raised_at timestamptz, delivered_to_other_party_at timestamptz, source_call_id uuid,
  source_message_id uuid, created_at timestamptz NOT NULL DEFAULT now(), UNIQUE(commission_id,seq),
  CHECK(original_text IS NOT NULL OR original_audio_media_id IS NOT NULL),
  CHECK(translation_confidence BETWEEN 0 AND 1)
);
CREATE TABLE proposals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), commission_id uuid NOT NULL REFERENCES commissions DEFERRABLE INITIALLY DEFERRED,
  version_no integer NOT NULL CHECK(version_no > 0),
  status text NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','ready_for_buyer','sent','buyer_approved','both_approved','superseded','expired')),
  drafted_by text NOT NULL CHECK(drafted_by IN ('maker','ai_draft','staff')), deliverable_text text NOT NULL, references_used jsonb NOT NULL,
  materials_text text, dimensions_text text, choices jsonb NOT NULL, handmade_variation_text text NOT NULL,
  artwork_price_paise bigint NOT NULL CHECK(artwork_price_paise > 0), fee_lines jsonb NOT NULL,
  maker_payout_paise bigint NOT NULL CHECK(maker_payout_paise BETWEEN 0 AND artwork_price_paise), buyer_total_paise bigint NOT NULL,
  making_days integer NOT NULL CHECK(making_days > 0), dispatch_days integer NOT NULL CHECK(dispatch_days > 0),
  advance_paise bigint NOT NULL CHECK(advance_paise > 0), balance_paise bigint NOT NULL CHECK(balance_paise >= 0),
  revisions_included integer NOT NULL CHECK(revisions_included >= 0), cancellation_terms jsonb NOT NULL,
  language_buyer text NOT NULL REFERENCES languages, language_maker text NOT NULL REFERENCES languages,
  maker_readback_at timestamptz, maker_readback_approval_id uuid REFERENCES approvals, expires_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(), UNIQUE(commission_id,version_no),
  CHECK(advance_paise + balance_paise = buyer_total_paise AND buyer_total_paise = artwork_price_paise + buyer_fees(fee_lines)),
  CHECK(status NOT IN ('ready_for_buyer','sent','buyer_approved','both_approved') OR maker_readback_at IS NOT NULL)
);
CREATE UNIQUE INDEX one_offered_proposal ON proposals(commission_id) WHERE status IN ('sent','buyer_approved');
ALTER TABLE commissions ADD FOREIGN KEY(current_proposal_id) REFERENCES proposals DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE commissions ADD FOREIGN KEY(agreed_proposal_id) REFERENCES proposals DEFERRABLE INITIALLY DEFERRED;
CREATE TABLE proposal_approvals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), proposal_id uuid NOT NULL REFERENCES proposals,
  party text NOT NULL CHECK(party IN ('buyer','maker')), approval_id uuid NOT NULL UNIQUE REFERENCES approvals,
  approved_at timestamptz NOT NULL DEFAULT now(), UNIQUE(proposal_id,party)
);
CREATE TABLE milestones (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), commission_id uuid NOT NULL REFERENCES commissions,
  kind text NOT NULL CHECK(kind IN ('advance_paid','materials_bought','started','progress_update','ready','dispatched','delivered')),
  shown_to_buyer boolean NOT NULL DEFAULT false, maker_approved_stage boolean NOT NULL DEFAULT false,
  media_id uuid REFERENCES media_assets, note text, recorded_by_type text NOT NULL, recorded_by_id uuid,
  occurred_at timestamptz NOT NULL DEFAULT now(), created_at timestamptz NOT NULL DEFAULT now(),
  CHECK(kind <> 'progress_update' OR NOT shown_to_buyer OR maker_approved_stage)
);
CREATE TABLE visual_brief_deliveries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), commission_id uuid NOT NULL UNIQUE REFERENCES commissions, brief_id uuid NOT NULL REFERENCES commission_briefs,
  status text NOT NULL DEFAULT 'awaiting_fee' CHECK(status IN ('awaiting_fee','fee_paid','prepared','delivered','reviewing','reviewed_with_maker','failed','fee_refunded')),
  fee_paise bigint NOT NULL CHECK(fee_paise >= 0), fee_disclosure_id uuid NOT NULL REFERENCES fee_disclosures,
  buyer_approved_images_at timestamptz NOT NULL, payment_id uuid REFERENCES payments, assigned_coordinator_id uuid REFERENCES users,
  task_id uuid, prepared_at timestamptz, delivered_at timestamptz, delivered_by uuid REFERENCES users,
  delivery_evidence_media_id uuid REFERENCES media_assets, reviewed_at timestamptz, reviewed_note text, failure_reason text,
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK(status <> 'delivered' OR num_nonnulls(delivered_at,delivered_by,delivery_evidence_media_id) = 3),
  CHECK(status <> 'fee_refunded' OR delivered_at IS NULL)
);
ALTER TABLE payments ADD FOREIGN KEY(commission_id) REFERENCES commissions;
ALTER TABLE payments ADD FOREIGN KEY(visual_brief_id) REFERENCES visual_brief_deliveries;
ALTER TABLE payouts ADD FOREIGN KEY(commission_id) REFERENCES commissions;
ALTER TABLE ledger_entries ADD FOREIGN KEY(commission_id) REFERENCES commissions;
