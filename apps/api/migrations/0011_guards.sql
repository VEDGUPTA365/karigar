CREATE FUNCTION touch_updated_at() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW.updated_at := now();
  IF to_jsonb(NEW) ? 'version' THEN
    NEW := jsonb_populate_record(NEW, jsonb_build_object('version',(to_jsonb(OLD)->>'version')::int + 1));
  END IF;
  RETURN NEW;
END
$$;
DO $$
DECLARE item text;
BEGIN
  FOREACH item IN ARRAY ARRAY['users','makers','crafts','candidate_makers','posts','pieces','listings','orders','reservations','availability_requests',
    'payments','payouts','commissions','visual_brief_deliveries','tasks','config_parameters'] LOOP
    EXECUTE format('CREATE TRIGGER touch BEFORE UPDATE ON %I FOR EACH ROW EXECUTE FUNCTION touch_updated_at()',item);
  END LOOP;
  FOREACH item IN ARRAY ARRAY['approvals','approval_withdrawals','listing_terms_versions','order_terms_snapshots','commission_briefs','custody_events',
    'fee_disclosures','ledger_entries','moderation_actions','case_events','config_history','token_uses','audit_log','proposal_approvals'] LOOP
    EXECUTE format('CREATE TRIGGER immutable BEFORE UPDATE OR DELETE ON %I FOR EACH ROW EXECUTE FUNCTION forbid_update_delete()',item);
  END LOOP;
END
$$;

CREATE FUNCTION staff_profile_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE staff_id uuid;
BEGIN
  staff_id := CASE WHEN TG_TABLE_NAME = 'users' THEN (to_jsonb(NEW)->>'id')::uuid ELSE (to_jsonb(OLD)->>'user_id')::uuid END;
  IF EXISTS(SELECT 1 FROM users WHERE id = staff_id AND user_kind = 'staff') AND
     NOT EXISTS(SELECT 1 FROM staff_profiles WHERE user_id = staff_id) THEN
    RAISE EXCEPTION 'C-24 staff profile required' USING ERRCODE='23514';
  END IF;
  RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER c24_user AFTER INSERT OR UPDATE ON users DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION staff_profile_guard();
CREATE CONSTRAINT TRIGGER c24_profile AFTER DELETE ON staff_profiles DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION staff_profile_guard();

CREATE FUNCTION revoke_staff_sessions() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.deactivated_at IS NOT NULL AND OLD.deactivated_at IS NULL THEN
    UPDATE sessions SET revoked_at=now(), revoked_reason='staff_deactivated' WHERE user_id=NEW.user_id AND revoked_at IS NULL;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER staff_deactivation AFTER UPDATE ON staff_profiles FOR EACH ROW EXECUTE FUNCTION revoke_staff_sessions();

CREATE FUNCTION active_maker_approval(kind text, subject uuid, revision int, maker uuid) RETURNS boolean LANGUAGE sql STABLE AS $$
  SELECT EXISTS(SELECT 1 FROM approvals a WHERE a.subject_type=kind AND a.subject_id=subject AND
    (revision IS NULL OR a.subject_version=revision) AND a.maker_id=maker AND a.party='maker'
    AND NOT EXISTS(SELECT 1 FROM approval_withdrawals w WHERE w.approval_id=a.id))
$$;
CREATE FUNCTION maker_pilot_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS(SELECT 1 FROM areas WHERE id=NEW.area_id AND in_pilot) THEN
    RAISE EXCEPTION 'C-21 maker outside pilot' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER c21_maker BEFORE INSERT OR UPDATE ON makers FOR EACH ROW EXECUTE FUNCTION maker_pilot_guard();
CREATE FUNCTION maker_track_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.selling_status='official_partner' AND NOT active_maker_approval('maker_selling',NEW.id,NULL,NEW.id)
     OR NEW.story_status='confirmed' AND NOT active_maker_approval('maker_story',NEW.id,NULL,NEW.id) THEN
    RAISE EXCEPTION 'maker track requires exact approval' USING ERRCODE='23514';
  END IF;
  RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER maker_tracks AFTER INSERT OR UPDATE ON makers DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION maker_track_guard();

CREATE FUNCTION post_trust_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.trust_label='maker_confirmed' AND NOT active_maker_approval('maker_story',NEW.linked_maker_id,NULL,NEW.linked_maker_id) THEN
    RAISE EXCEPTION 'maker-confirmed post requires approval' USING ERRCODE='23514';
  END IF;
  RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER post_trust AFTER INSERT OR UPDATE ON posts DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION post_trust_guard();

CREATE FUNCTION guard_listing() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE p pieces; t listing_terms_versions;
BEGIN
  SELECT * INTO p FROM pieces WHERE id=NEW.piece_id;
  IF NOT FOUND OR p.maker_id <> NEW.maker_id OR
     (NEW.listing_type='store_held' AND (p.kind,p.custody) <> ('exact_piece','karigar_store')) OR
     (NEW.listing_type='maker_held' AND (p.kind,p.custody) <> ('exact_piece','maker')) OR
     (NEW.listing_type IN ('made_for_you','commission') AND p.kind <> 'design') THEN
    RAISE EXCEPTION 'C-33 incompatible listing and piece' USING ERRCODE='23514';
  END IF;
  IF NEW.status='published' THEN
    SELECT * INTO t FROM listing_terms_versions WHERE id=NEW.live_terms_version_id AND listing_id=NEW.id;
    IF NOT FOUND OR NOT active_maker_approval('listing_terms',t.id,t.version_no,NEW.maker_id)
       OR NOT active_maker_approval('maker_selling',NEW.maker_id,NULL,NEW.maker_id)
       OR NOT EXISTS(SELECT 1 FROM makers WHERE id=NEW.maker_id AND selling_status='official_partner') THEN
      RAISE EXCEPTION 'C-05 live terms and selling approvals required' USING ERRCODE='23514';
    END IF;
    IF NEW.listing_type='store_held' AND NOT EXISTS(
      SELECT 1 FROM custody_events c JOIN evidence_files e ON e.custody_event_id=c.id AND e.kind='condition_photo'
      WHERE c.piece_id=NEW.piece_id AND c.kind='received_into_custody' AND c.store_point_id=p.store_point_id
    ) THEN
      RAISE EXCEPTION 'C-05 physical custody evidence required' USING ERRCODE='23514';
    END IF;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER listing_guard BEFORE INSERT OR UPDATE ON listings FOR EACH ROW EXECUTE FUNCTION guard_listing();
CREATE FUNCTION freeze_options() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE rowdata jsonb; set_ref uuid;
BEGIN
  rowdata := CASE WHEN TG_OP='INSERT' THEN to_jsonb(NEW) ELSE to_jsonb(OLD) END;
  IF TG_TABLE_NAME='option_values' THEN
    SELECT set_id INTO set_ref FROM option_groups WHERE id=(rowdata->>'group_id')::uuid;
  ELSE
    set_ref := (rowdata->>'set_id')::uuid;
  END IF;
  IF EXISTS(SELECT 1 FROM listing_terms_versions t JOIN listings l ON l.id=t.listing_id
            WHERE t.option_set_id=set_ref AND (l.live_terms_version_id=t.id OR
              active_maker_approval('listing_terms',t.id,t.version_no,l.maker_id))) THEN
    RAISE EXCEPTION 'approved options are immutable' USING ERRCODE='23514';
  END IF;
  IF TG_OP='UPDATE' AND (to_jsonb(NEW)->'group_id' IS DISTINCT FROM to_jsonb(OLD)->'group_id'
     OR to_jsonb(NEW)->'set_id' IS DISTINCT FROM to_jsonb(OLD)->'set_id') THEN
    RAISE EXCEPTION 'option membership is immutable' USING ERRCODE='23514';
  END IF;
  RETURN CASE WHEN TG_OP='DELETE' THEN OLD ELSE NEW END;
END $$;
CREATE TRIGGER option_group_freeze BEFORE INSERT OR UPDATE OR DELETE ON option_groups FOR EACH ROW EXECUTE FUNCTION freeze_options();
CREATE TRIGGER option_value_freeze BEFORE INSERT OR UPDATE OR DELETE ON option_values FOR EACH ROW EXECUTE FUNCTION freeze_options();
CREATE TRIGGER option_rule_freeze BEFORE INSERT OR UPDATE OR DELETE ON option_rules FOR EACH ROW EXECUTE FUNCTION freeze_options();

CREATE FUNCTION guard_custody_evidence() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE event_id uuid;
BEGIN
  event_id := CASE WHEN TG_TABLE_NAME='custody_events' THEN (to_jsonb(NEW)->>'id')::uuid ELSE (to_jsonb(OLD)->>'custody_event_id')::uuid END;
  IF EXISTS(SELECT 1 FROM custody_events WHERE id=event_id AND kind IN ('received_into_custody','packed','handed_to_carrier')) AND
     NOT EXISTS(SELECT 1 FROM evidence_files WHERE custody_event_id=event_id) THEN
    RAISE EXCEPTION 'custody event requires evidence' USING ERRCODE='23514';
  END IF;
  RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER custody_evidence AFTER INSERT ON custody_events DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION guard_custody_evidence();
CREATE CONSTRAINT TRIGGER evidence_removal AFTER UPDATE OR DELETE ON evidence_files DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION guard_custody_evidence();

CREATE FUNCTION guard_buyer() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS(SELECT 1 FROM users WHERE id=NEW.buyer_id AND user_kind='buyer' AND status='active' AND email_verified_at IS NOT NULL) THEN
    RAISE EXCEPTION 'C-23 verified buyer required' USING ERRCODE='23514';
  END IF;
  IF NEW.ship_pincode IS NOT NULL AND NOT EXISTS(SELECT 1 FROM serviceable_pincodes WHERE pincode=NEW.ship_pincode AND delivery_supported) THEN
    RAISE EXCEPTION 'C-22 pincode not serviceable' USING ERRCODE='23514';
  END IF;
  IF NOT EXISTS(SELECT 1 FROM makers m JOIN areas a ON a.id=m.area_id WHERE m.id=NEW.maker_id AND a.in_pilot) THEN
    RAISE EXCEPTION 'C-21 maker outside pilot' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER buyer_order BEFORE INSERT OR UPDATE OF buyer_id,maker_id,ship_pincode ON orders FOR EACH ROW EXECUTE FUNCTION guard_buyer();
CREATE TRIGGER buyer_commission BEFORE INSERT OR UPDATE OF buyer_id,maker_id,ship_pincode ON commissions FOR EACH ROW EXECUTE FUNCTION guard_buyer();

CREATE FUNCTION guard_order_transition() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.order_type <> OLD.order_type OR (NEW.status <> OLD.status AND NOT EXISTS(
    SELECT 1 FROM order_transitions WHERE order_type=OLD.order_type AND from_status=OLD.status AND to_status=NEW.status
  )) THEN
    RAISE EXCEPTION 'C-29 illegal order transition' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER order_status BEFORE UPDATE OF status,order_type ON orders FOR EACH ROW EXECUTE FUNCTION guard_order_transition();

CREATE FUNCTION guard_payment() RETURNS trigger LANGUAGE plpgsql AS $$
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
    SELECT v.fee_paise INTO total FROM visual_brief_deliveries v JOIN commissions c ON c.id=v.commission_id
      WHERE v.id=NEW.visual_brief_id AND v.status='awaiting_fee' AND c.buyer_id=NEW.payer_id;
  END IF;
  IF total IS DISTINCT FROM NEW.amount_paise THEN
    RAISE EXCEPTION 'C-32 payment does not match snapshot' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER payment_guard BEFORE INSERT ON payments FOR EACH ROW EXECUTE FUNCTION guard_payment();

CREATE FUNCTION guard_proposal() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.status <> 'draft' AND (to_jsonb(NEW) - ARRAY['status','expires_at']) <> (to_jsonb(OLD) - ARRAY['status','expires_at']) THEN
    RAISE EXCEPTION 'C-13 offered proposal is immutable' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER proposal_freeze BEFORE UPDATE ON proposals FOR EACH ROW EXECUTE FUNCTION guard_proposal();

CREATE FUNCTION proposal_locks() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE p proposals; matches int;
BEGIN
  SELECT * INTO p FROM proposals WHERE id=CASE WHEN TG_TABLE_NAME='proposals' THEN (to_jsonb(NEW)->>'id')::uuid ELSE (to_jsonb(NEW)->>'proposal_id')::uuid END;
  SELECT count(*) INTO matches
    FROM proposal_approvals pa JOIN approvals a ON a.id=pa.approval_id JOIN commissions c ON c.id=p.commission_id
    WHERE pa.proposal_id=p.id AND a.subject_type='commission_proposal' AND a.subject_id=p.id AND a.subject_version=p.version_no
      AND ((pa.party='buyer' AND a.party='buyer' AND a.actor_user_id=c.buyer_id)
        OR (pa.party='maker' AND a.party IN ('maker','trusted_contact') AND a.maker_id=c.maker_id))
      AND NOT EXISTS(SELECT 1 FROM approval_withdrawals w WHERE w.approval_id=a.id);
  IF p.status='both_approved' AND matches<>2 THEN
    RAISE EXCEPTION 'C-08 proposal requires two locks for the same version' USING ERRCODE='23514';
  END IF;
  RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER both_locks AFTER INSERT OR UPDATE ON proposals DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION proposal_locks();
CREATE CONSTRAINT TRIGGER lock_links AFTER INSERT ON proposal_approvals DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION proposal_locks();

CREATE FUNCTION guard_commission() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE m makers;
BEGIN
  IF NEW.status='request_sent' AND (TG_OP='INSERT' OR OLD.status <> 'request_sent') THEN
    SELECT * INTO m FROM makers WHERE id=NEW.maker_id FOR UPDATE;
    IF NOT m.accepts_commissions OR m.commission_open_limit <= (SELECT count(*) FROM commissions
       WHERE maker_id=NEW.maker_id AND id<>NEW.id AND status IN ('request_sent','maker_interested','proposal_sent','both_approved_advance_due','in_progress','ready','dispatched')) THEN
      RAISE EXCEPTION 'maker commission capacity reached' USING ERRCODE='23514';
    END IF;
    IF NOT EXISTS(SELECT 1 FROM commission_briefs WHERE commission_id=NEW.id) THEN
      RAISE EXCEPTION 'confirmed brief required' USING ERRCODE='23514';
    END IF;
  END IF;
  IF NEW.status IN ('both_approved_advance_due','in_progress','ready','dispatched','delivered') AND NOT EXISTS(
    SELECT 1 FROM proposals WHERE id=NEW.agreed_proposal_id AND commission_id=NEW.id AND status='both_approved'
  ) THEN
    RAISE EXCEPTION 'C-09 agreed proposal required' USING ERRCODE='23514';
  END IF;
  IF NEW.status='proposal_sent' AND NEW.references_reviewed_at IS NULL AND EXISTS(
    SELECT 1 FROM brief_images i JOIN commission_briefs b ON b.id=i.brief_id WHERE b.commission_id=NEW.id AND i.visually_essential
  ) THEN
    RAISE EXCEPTION 'essential references have not been reviewed' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER commission_guard BEFORE INSERT OR UPDATE ON commissions FOR EACH ROW EXECUTE FUNCTION guard_commission();

CREATE FUNCTION guard_turn() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE threshold numeric;
BEGIN
  IF TG_OP='UPDATE' AND (NEW.original_language,NEW.original_text,NEW.original_audio_media_id)
     IS DISTINCT FROM (OLD.original_language,OLD.original_text,OLD.original_audio_media_id) THEN
    RAISE EXCEPTION 'C-14 original thread fields cannot change' USING ERRCODE='23514';
  END IF;
  SELECT (value #>> '{}')::numeric INTO threshold FROM config_parameters WHERE key='comms.high_impact_min_confidence' AND status <> 'UNSET';
  IF NEW.contains_high_impact AND (threshold IS NULL OR NEW.translation_confidence IS NULL OR NEW.translation_confidence<threshold)
    AND (NEW.review_status='not_required' OR (TG_OP='INSERT' AND NEW.review_status<>'pending_human_review')) THEN
    RAISE EXCEPTION 'C-18 translation requires human review' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER turn_guard BEFORE INSERT OR UPDATE ON thread_turns FOR EACH ROW EXECUTE FUNCTION guard_turn();

CREATE FUNCTION guard_refund() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE p payments;
BEGIN
  SELECT * INTO p FROM payments WHERE id=NEW.payment_id FOR UPDATE;
  IF p.subject_type='visual_brief' AND EXISTS (SELECT 1 FROM visual_brief_deliveries
    WHERE id=p.visual_brief_id AND (delivered_at IS NOT NULL OR status IN ('delivered','reviewing','reviewed_with_maker'))) THEN
    RAISE EXCEPTION 'C-19 visual brief already delivered' USING ERRCODE='23514';
  END IF;
  IF p.is_simulated IS DISTINCT FROM NEW.is_simulated OR NEW.amount_paise > p.amount_paise OR
    (NEW.status='issued' AND NEW.amount_paise + coalesce((SELECT sum(amount_paise) FROM refunds WHERE payment_id=p.id AND id<>NEW.id AND status='issued'),0)>p.amount_paise) THEN
    RAISE EXCEPTION 'refund exceeds payment or conflicts with simulation flag' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER refund_guard BEFORE INSERT OR UPDATE ON refunds FOR EACH ROW EXECUTE FUNCTION guard_refund();

CREATE FUNCTION guard_fee_lines() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE line jsonb; lines jsonb;
BEGIN
  lines := coalesce(to_jsonb(NEW)->'fee_lines',to_jsonb(NEW)->'lines');
  FOR line IN SELECT jsonb_array_elements(lines) LOOP
    IF (line->>'paid_by') IS NULL OR (line->>'paid_by') NOT IN ('buyer','maker','karigar') OR
       (line->>'amount_paise') IS NULL OR (line->>'amount_paise')::bigint < 0 OR
       (line->>'paid_by'='maker' AND coalesce(line->>'code','') NOT IN ('storage','photography','packaging','pickup','dispatch','reference_delivery','platform')) THEN
      RAISE EXCEPTION 'C-20 invalid fee line' USING ERRCODE='23514';
    END IF;
  END LOOP;
  RETURN NEW;
END $$;
CREATE TRIGGER fee_lines BEFORE INSERT OR UPDATE ON fee_disclosures FOR EACH ROW EXECUTE FUNCTION guard_fee_lines();
CREATE TRIGGER fee_lines BEFORE INSERT OR UPDATE ON listing_terms_versions FOR EACH ROW EXECUTE FUNCTION guard_fee_lines();
CREATE TRIGGER fee_lines BEFORE INSERT OR UPDATE ON order_terms_snapshots FOR EACH ROW EXECUTE FUNCTION guard_fee_lines();
CREATE TRIGGER fee_lines BEFORE INSERT OR UPDATE ON proposals FOR EACH ROW EXECUTE FUNCTION guard_fee_lines();

CREATE FUNCTION guard_outreach() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE blocked_at timestamptz;
BEGIN
  IF NEW.status='onboarding' AND OLD.status<>'onboarding' THEN
    SELECT max(occurred_at) INTO blocked_at FROM outreach_events
      WHERE candidate_id=NEW.id AND event_type IN ('declined','unreachable');
    IF (blocked_at IS NOT NULL OR OLD.status IN ('declined','unreachable'))
      AND NOT EXISTS(SELECT 1 FROM outreach_events WHERE candidate_id=NEW.id AND event_type='contacted'
        AND occurred_at > coalesce(blocked_at,OLD.updated_at)) THEN
      RAISE EXCEPTION 'C-26 fresh contact is required' USING ERRCODE='23514';
    END IF;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER outreach_guard BEFORE UPDATE OF status ON candidate_makers FOR EACH ROW EXECUTE FUNCTION guard_outreach();

CREATE FUNCTION ledger_balance() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF EXISTS(SELECT 1 FROM ledger_entries WHERE entry_group_id=NEW.entry_group_id GROUP BY entry_group_id
    HAVING sum(CASE WHEN direction='debit' THEN amount_paise ELSE -amount_paise END)<>0 OR bool_or(is_simulated)<>bool_and(is_simulated)) THEN
    RAISE EXCEPTION 'C-30 ledger group must balance and share simulation flag' USING ERRCODE='23514';
  END IF;
  RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER ledger_group_balance AFTER INSERT ON ledger_entries DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION ledger_balance();

CREATE VIEW maker_public AS
  SELECT m.id,m.display_name,m.maker_kind,a.name AS region,m.story_status,m.selling_status,m.accepts_commissions
  FROM makers m JOIN areas a ON a.id=m.area_id
  WHERE m.story_status='confirmed' AND active_maker_approval('maker_story',m.id,NULL,m.id);
CREATE VIEW post_public AS
  SELECT p.id,p.title,p.body,p.language_code,p.craft_id,p.maker_credit_name,p.linked_maker_id,p.approx_place,p.trust_label,p.published_at,
    (SELECT m.storage_key FROM post_media pm JOIN media_assets m ON m.id=pm.media_id AND m.visibility='public'
      WHERE pm.post_id=p.id ORDER BY pm.position LIMIT 1) AS image_url
  FROM posts p WHERE p.status='published' AND
    (p.trust_label='community_story' OR active_maker_approval('maker_story',p.linked_maker_id,NULL,p.linked_maker_id));
CREATE VIEW listing_display_state AS
  SELECT l.id, CASE
    WHEN l.status='sold' OR p.inventory_state='sold' THEN 'sold'
    WHEN l.status<>'published' THEN 'unavailable'
    WHEN EXISTS(SELECT 1 FROM reservations r WHERE r.piece_id=p.id AND r.status='active' AND r.expires_at>now()) OR
      EXISTS(SELECT 1 FROM availability_requests a WHERE a.piece_id=p.id AND
        ((a.status='awaiting_response' AND a.response_due_at>now()) OR (a.status='available_awaiting_payment' AND a.payment_due_at>now()))) THEN 'temporarily_pending'
    ELSE 'available' END AS display_state
  FROM listings l JOIN pieces p ON p.id=l.piece_id;
CREATE VIEW listing_public AS
  SELECT l.id,t.title,t.description,l.listing_type,t.price_paise,m.id AS maker_id,m.display_name AS maker_name,a.name AS region,
    d.display_state,t.custody_statement,t.id AS terms_id,
    (SELECT ma.storage_key FROM piece_media pm JOIN media_assets ma ON ma.id=pm.media_id AND ma.visibility='public'
      WHERE pm.piece_id=l.piece_id ORDER BY pm.position LIMIT 1) AS image_url
  FROM listings l JOIN listing_terms_versions t ON t.id=l.live_terms_version_id AND t.listing_id=l.id
    JOIN makers m ON m.id=l.maker_id JOIN areas a ON a.id=m.area_id JOIN listing_display_state d ON d.id=l.id
  WHERE l.status IN ('published','sold') AND m.selling_status='official_partner'
    AND active_maker_approval('maker_selling',m.id,NULL,m.id) AND active_maker_approval('listing_terms',t.id,t.version_no,m.id);
CREATE VIEW real_ledger_entries AS SELECT * FROM ledger_entries WHERE NOT is_simulated;
