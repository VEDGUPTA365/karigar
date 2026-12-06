CREATE TABLE serviceable_pincodes (
  pincode char(6) PRIMARY KEY CHECK(pincode ~ '^[1-9][0-9]{5}$'), state text NOT NULL,
  district text, delivery_supported boolean NOT NULL DEFAULT false, est_days_min integer, est_days_max integer, notes text
);
CREATE TABLE idempotency_keys (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), scope text NOT NULL, route text NOT NULL, key text NOT NULL,
  request_hash text NOT NULL, response_status integer, response_body jsonb, locked_at timestamptz, expires_at timestamptz NOT NULL,
  UNIQUE(scope,route,key)
);
CREATE TABLE domain_event_outbox (
  id bigserial PRIMARY KEY, event_type text NOT NULL, aggregate_type text NOT NULL, aggregate_id uuid NOT NULL,
  payload jsonb NOT NULL, occurred_at timestamptz NOT NULL DEFAULT now(), dispatched_at timestamptz,
  attempts integer NOT NULL DEFAULT 0, last_error text
);
CREATE INDEX outbox_undispatched ON domain_event_outbox(id) WHERE dispatched_at IS NULL;
