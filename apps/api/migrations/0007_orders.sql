CREATE FUNCTION buyer_fees(lines jsonb) RETURNS bigint IMMUTABLE LANGUAGE sql AS $$
  SELECT coalesce(sum((line->>'amount_paise')::bigint),0) FROM jsonb_array_elements(lines) line WHERE line->>'paid_by' = 'buyer'
$$;
CREATE TABLE order_terms_snapshots (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), order_id uuid NOT NULL, listing_terms_version_id uuid NOT NULL REFERENCES listing_terms_versions,
  price_paise bigint NOT NULL CHECK(price_paise >= 0), fee_lines jsonb NOT NULL, buyer_total_paise bigint NOT NULL,
  maker_payout_paise bigint NOT NULL CHECK(maker_payout_paise >= 0), shipping_paise bigint NOT NULL CHECK(shipping_paise >= 0),
  option_selection jsonb, spec_card jsonb, making_estimate jsonb, dispatch_estimate jsonb,
  acceptance_rule text NOT NULL CHECK (acceptance_rule IN ('exact_piece_confirm','maker_acceptance','committed_slot')),
  payment_rule text NOT NULL, windows jsonb NOT NULL, policy_text_version text NOT NULL, custody_statement text NOT NULL,
  language text NOT NULL REFERENCES languages, shown_to_buyer_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(), CHECK (buyer_total_paise = price_paise + shipping_paise + buyer_fees(fee_lines))
);
CREATE TABLE orders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), order_no text UNIQUE NOT NULL,
  order_type text NOT NULL CHECK(order_type IN ('store_held','maker_held','made_for_you')),
  buyer_id uuid NOT NULL REFERENCES users, maker_id uuid NOT NULL REFERENCES makers,
  listing_id uuid NOT NULL REFERENCES listings, piece_id uuid NOT NULL REFERENCES pieces,
  terms_snapshot_id uuid NOT NULL REFERENCES order_terms_snapshots DEFERRABLE INITIALLY DEFERRED,
  quantity integer NOT NULL DEFAULT 1 CHECK(quantity >= 1 AND (order_type = 'made_for_you' OR quantity = 1)),
  status text NOT NULL, cancel_reason text, cancelled_by_type text, ship_to jsonb NOT NULL,
  ship_pincode char(6) NOT NULL REFERENCES serviceable_pincodes,
  placed_at timestamptz NOT NULL DEFAULT now(), paid_at timestamptz, delivered_at timestamptz,
  response_due_at timestamptz, payment_due_at timestamptz,
  idempotency_key text NOT NULL, is_simulated boolean NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(), version integer NOT NULL DEFAULT 1,
  UNIQUE(buyer_id,idempotency_key),
  CHECK ((order_type = 'store_held' AND status IN ('reserved','paid','preparing','packed','shipped','delivered','cancelled','exception','disputed')) OR
         (order_type = 'maker_held' AND status IN ('availability_pending','awaiting_payment','paid','awaiting_collection','packed','shipped','delivered','cancelled','exception','disputed')) OR
         (order_type = 'made_for_you' AND status IN ('spec_submitted','awaiting_maker_acceptance','accepted_payment_due','in_production','awaiting_revision_approvals','packed','shipped','delivered','declined','timed_out','expired','cancelled','exception','disputed')))
);
ALTER TABLE order_terms_snapshots ADD FOREIGN KEY(order_id) REFERENCES orders DEFERRABLE INITIALLY DEFERRED;
CREATE UNIQUE INDEX uq_orders_exact_piece_live ON orders(piece_id) WHERE order_type IN ('store_held','maker_held') AND status <> 'cancelled';
CREATE INDEX buyer_orders ON orders(buyer_id,placed_at DESC);
CREATE INDEX maker_orders ON orders(maker_id,status);
CREATE TABLE order_transitions (
  order_type text NOT NULL, from_status text NOT NULL, to_status text NOT NULL, PRIMARY KEY(order_type,from_status,to_status)
);
CREATE TABLE reservations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), order_id uuid NOT NULL UNIQUE REFERENCES orders, piece_id uuid NOT NULL REFERENCES pieces,
  status text NOT NULL DEFAULT 'active' CHECK(status IN ('active','converted','released','expired')),
  expires_at timestamptz NOT NULL, released_reason text, created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX uq_reservations_active_piece ON reservations(piece_id) WHERE status = 'active';
CREATE TABLE availability_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), order_id uuid NOT NULL UNIQUE REFERENCES orders,
  listing_id uuid NOT NULL REFERENCES listings, piece_id uuid NOT NULL REFERENCES pieces,
  buyer_id uuid NOT NULL REFERENCES users, maker_id uuid NOT NULL REFERENCES makers,
  status text NOT NULL DEFAULT 'awaiting_response' CHECK(status IN ('awaiting_response','available_awaiting_payment','unavailable','timed_out','cancelled','expired','paid')),
  response_due_at timestamptz NOT NULL, payment_due_at timestamptz, responded_at timestamptz,
  response_source text CHECK(response_source IN ('token','call','studio','staff_assisted')),
  response_token_id uuid REFERENCES maker_tokens, response_call_id uuid,
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK(status <> 'available_awaiting_payment' OR (payment_due_at IS NOT NULL AND responded_at IS NOT NULL)),
  CHECK(status NOT IN ('available_awaiting_payment','unavailable') OR response_source IS NOT NULL)
);
CREATE UNIQUE INDEX uq_avail_active_listing ON availability_requests(listing_id) WHERE status IN ('awaiting_response','available_awaiting_payment');
CREATE UNIQUE INDEX uq_avail_active_piece ON availability_requests(piece_id) WHERE status IN ('awaiting_response','available_awaiting_payment');
CREATE TABLE custody_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), piece_id uuid NOT NULL REFERENCES pieces, order_id uuid REFERENCES orders,
  kind text NOT NULL CHECK(kind IN ('received_into_custody','condition_checked','collected_from_maker','packed','handed_to_carrier','delivered_to_buyer','delivery_failed','returned_to_custody','damage_found')),
  actor_id uuid NOT NULL REFERENCES users, actor_role text NOT NULL, location_ref text, store_point_id uuid REFERENCES store_points,
  condition text CHECK(condition IN ('ok','minor_issue','damaged')), notes text,
  occurred_at timestamptz NOT NULL DEFAULT now(), recorded_at timestamptz NOT NULL DEFAULT now(),
  is_simulated boolean NOT NULL DEFAULT false,
  CHECK(kind NOT IN ('received_into_custody','condition_checked','packed','damage_found') OR condition IS NOT NULL)
);
CREATE TABLE evidence_files (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), custody_event_id uuid REFERENCES custody_events, case_id uuid,
  media_id uuid NOT NULL REFERENCES media_assets, kind text NOT NULL CHECK(kind IN ('condition_photo','packaging_photo','delivery_proof','damage_photo_buyer')),
  uploaded_by uuid NOT NULL REFERENCES users, created_at timestamptz NOT NULL DEFAULT now(),
  CHECK(num_nonnulls(custody_event_id,case_id) = 1)
);
CREATE TABLE shipments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), order_id uuid NOT NULL REFERENCES orders, carrier text, tracking_ref text,
  ship_from_type text NOT NULL CHECK(ship_from_type IN ('karigar_store','maker')),
  status text NOT NULL DEFAULT 'created' CHECK(status IN ('created','handed_over','in_transit','delivered','failed','returned')),
  shipping_paise bigint NOT NULL CHECK(shipping_paise >= 0), estimated_delivery date,
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE order_revisions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), order_id uuid NOT NULL REFERENCES orders,
  from_snapshot_id uuid NOT NULL REFERENCES order_terms_snapshots, to_snapshot_id uuid NOT NULL REFERENCES order_terms_snapshots,
  status text NOT NULL CHECK(status IN ('proposed','buyer_approved','maker_approved','both_approved','rejected')),
  created_at timestamptz NOT NULL DEFAULT now()
);
