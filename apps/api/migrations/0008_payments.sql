CREATE TABLE fee_disclosures (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), subject_type text NOT NULL CHECK(subject_type IN ('order','commission_proposal','visual_brief')),
  subject_id uuid NOT NULL, lines jsonb NOT NULL, total_paise bigint NOT NULL CHECK(total_paise >= 0), maker_payout_paise bigint,
  fee_schedule_ref text, shown_to_buyer_at timestamptz NOT NULL DEFAULT now(), shown_to_maker_at timestamptz,
  language text REFERENCES languages, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), subject_type text NOT NULL CHECK(subject_type IN ('order','commission_advance','commission_balance','visual_brief')),
  order_id uuid REFERENCES orders, commission_id uuid, visual_brief_id uuid, payer_id uuid NOT NULL REFERENCES users,
  amount_paise bigint NOT NULL CHECK(amount_paise > 0), currency char(3) NOT NULL DEFAULT 'INR' CHECK(currency = 'INR'),
  status text NOT NULL DEFAULT 'created' CHECK(status IN ('created','pending','succeeded','failed','expired','refunded','partially_refunded')),
  provider text NOT NULL, provider_ref text, is_simulated boolean NOT NULL,
  snapshot_total_paise bigint NOT NULL, expires_at timestamptz, succeeded_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK((provider = 'simulated') = is_simulated),
  CHECK(num_nonnulls(order_id,commission_id,visual_brief_id) = 1),
  CHECK((subject_type = 'order' AND order_id IS NOT NULL) OR (subject_type = 'visual_brief' AND visual_brief_id IS NOT NULL) OR
        (subject_type IN ('commission_advance','commission_balance') AND commission_id IS NOT NULL)),
  CHECK(amount_paise = snapshot_total_paise), UNIQUE(provider,provider_ref)
);
CREATE UNIQUE INDEX open_order_payment ON payments(order_id) WHERE status IN ('created','pending') AND subject_type = 'order';
CREATE UNIQUE INDEX open_commission_payment ON payments(commission_id,subject_type) WHERE status IN ('created','pending','succeeded') AND commission_id IS NOT NULL;
CREATE TABLE payment_attempts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), payment_id uuid NOT NULL REFERENCES payments, idempotency_key text NOT NULL UNIQUE,
  provider_ref text, status text NOT NULL CHECK(status IN ('initiated','pending','succeeded','failed')),
  failure_code text, is_simulated boolean NOT NULL, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE webhook_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), provider text NOT NULL, provider_event_id text NOT NULL,
  kind text NOT NULL CHECK(kind IN ('payment','call','message')), signature_valid boolean NOT NULL, payload jsonb NOT NULL,
  received_at timestamptz NOT NULL DEFAULT now(), processed_at timestamptz,
  outcome text CHECK(outcome IN ('applied','duplicate_ignored','late_to_case','rejected','ignored_illegal_transition')),
  is_simulated boolean NOT NULL, UNIQUE(provider,provider_event_id), CHECK((provider = 'simulated') = is_simulated)
);
CREATE TABLE payouts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), maker_id uuid NOT NULL REFERENCES makers,
  payout_account_id uuid NOT NULL REFERENCES payout_accounts, order_id uuid REFERENCES orders, commission_id uuid,
  kind text NOT NULL CHECK(kind IN ('sale_payout','materials_advance','balance_payout')),
  amount_paise bigint NOT NULL CHECK(amount_paise > 0),
  status text NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','scheduled','paid','failed','held','reversed')),
  due_at timestamptz, paid_at timestamptz, hold_reason text, is_simulated boolean NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE refunds (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), payment_id uuid NOT NULL REFERENCES payments,
  kind text NOT NULL CHECK(kind IN ('order','commission','visual_brief')), amount_paise bigint NOT NULL CHECK(amount_paise > 0),
  reason_code text NOT NULL CHECK(length(reason_code) > 0), status text NOT NULL DEFAULT 'requested' CHECK(status IN ('requested','approved','issued','failed')),
  case_id uuid, approved_by uuid REFERENCES staff_profiles, is_simulated boolean NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(), issued_at timestamptz,
  CHECK(status NOT IN ('approved','issued') OR approved_by IS NOT NULL)
);
CREATE TABLE ledger_entries (
  id bigserial PRIMARY KEY, entry_group_id uuid NOT NULL, account text NOT NULL CHECK(account IN
    ('buyer_receivable','karigar_clearing','karigar_fee_revenue','maker_payable','delivery_payable','visual_brief_revenue','refund_payable','payout_cash')),
  direction text NOT NULL CHECK(direction IN ('debit','credit')), amount_paise bigint NOT NULL CHECK(amount_paise > 0),
  payment_id uuid REFERENCES payments, refund_id uuid REFERENCES refunds, payout_id uuid REFERENCES payouts,
  order_id uuid REFERENCES orders, commission_id uuid, memo text, is_simulated boolean NOT NULL, posted_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ledger_group ON ledger_entries(entry_group_id);
