CREATE OR REPLACE FUNCTION guard_payment() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE o orders; c commissions; total bigint;
BEGIN
  IF NEW.subject_type='order' THEN
    SELECT * INTO o FROM orders WHERE id=NEW.order_id FOR UPDATE;
    IF o.buyer_id IS DISTINCT FROM NEW.payer_id OR
       (o.order_type='store_held' AND o.status <> 'reserved') OR
       (o.order_type='maker_held' AND (o.status <> 'awaiting_payment' OR NOT EXISTS(
          SELECT 1 FROM availability_requests a WHERE a.order_id=o.id AND a.status='available_awaiting_payment' AND a.payment_due_at>now()))) OR
       (o.order_type='made_for_you' AND o.status <> 'accepted_payment_due') OR
       o.payment_due_at IS NULL OR o.payment_due_at<=now() THEN
      RAISE EXCEPTION 'C-11 order not payable' USING ERRCODE='23514';
    END IF;
    SELECT buyer_total_paise INTO total FROM order_terms_snapshots WHERE id=o.terms_snapshot_id AND order_id=o.id;
  ELSIF NEW.subject_type IN ('commission_advance','commission_balance') THEN
    SELECT * INTO c FROM commissions WHERE id=NEW.commission_id FOR UPDATE;
    IF c.buyer_id IS DISTINCT FROM NEW.payer_id OR
        (NEW.subject_type='commission_advance' AND c.status <> 'both_approved_advance_due') OR
        (NEW.subject_type='commission_balance' AND c.status <> 'ready') THEN
      RAISE EXCEPTION 'C-10 commission not payable' USING ERRCODE='23514';
    END IF;
    SELECT CASE WHEN NEW.subject_type='commission_advance' THEN advance_paise ELSE balance_paise END INTO total
    FROM proposals WHERE id=c.agreed_proposal_id AND commission_id=c.id AND status='both_approved';
  ELSE
    SELECT v.fee_paise INTO total FROM visual_brief_deliveries v JOIN commissions cm ON cm.id=v.commission_id
      WHERE v.id=NEW.visual_brief_id AND v.status='awaiting_fee' AND cm.buyer_id=NEW.payer_id;
  END IF;
  IF total IS DISTINCT FROM NEW.amount_paise THEN
    RAISE EXCEPTION 'C-32 payment does not match snapshot' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END $$;
