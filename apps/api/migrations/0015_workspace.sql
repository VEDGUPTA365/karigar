-- Account sign-up is active immediately; retain historical verification data.
ALTER TABLE users ALTER COLUMN email_verified_at SET DEFAULT now();
UPDATE users SET email_verified_at=now() WHERE email_verified_at IS NULL;

CREATE OR REPLACE FUNCTION guard_buyer() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS(SELECT 1 FROM users WHERE id=NEW.buyer_id AND user_kind='buyer' AND status='active') THEN
    RAISE EXCEPTION 'C-23 active buyer required' USING ERRCODE='23514';
  END IF;
  IF NEW.ship_pincode IS NOT NULL AND NOT EXISTS(SELECT 1 FROM serviceable_pincodes WHERE pincode=NEW.ship_pincode AND delivery_supported) THEN
    RAISE EXCEPTION 'C-22 pincode not serviceable' USING ERRCODE='23514';
  END IF;
  IF NOT EXISTS(SELECT 1 FROM makers m JOIN areas a ON a.id=m.area_id WHERE m.id=NEW.maker_id AND a.in_pilot) THEN
    RAISE EXCEPTION 'C-21 maker outside pilot' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END $$;

ALTER TABLE makers ADD COLUMN biography text NOT NULL DEFAULT '';
ALTER TABLE makers ADD COLUMN techniques text NOT NULL DEFAULT '';

-- Uploaded files use opaque storage keys; public views expose a controlled URL.
CREATE OR REPLACE VIEW post_public AS
  SELECT p.id,p.title,p.body,p.language_code,p.craft_id,p.maker_credit_name,p.linked_maker_id,p.approx_place,p.trust_label,p.published_at,
    (SELECT CASE WHEN m.storage_key LIKE '/photos/%' THEN m.storage_key ELSE '/api/v1/public/media/'||m.id END
      FROM post_media pm JOIN media_assets m ON m.id=pm.media_id AND m.visibility='public'
      WHERE pm.post_id=p.id ORDER BY pm.position LIMIT 1) AS image_url
  FROM posts p WHERE p.status='published' AND
    (p.trust_label='community_story' OR active_maker_approval('maker_story',p.linked_maker_id,NULL,p.linked_maker_id));
CREATE OR REPLACE VIEW listing_public AS
  SELECT l.id,t.title,t.description,l.listing_type,t.price_paise,m.id AS maker_id,m.display_name AS maker_name,a.name AS region,
    d.display_state,t.custody_statement,t.id AS terms_id,
    (SELECT CASE WHEN ma.storage_key LIKE '/photos/%' THEN ma.storage_key ELSE '/api/v1/public/media/'||ma.id END
      FROM piece_media pm JOIN media_assets ma ON ma.id=pm.media_id AND ma.visibility='public'
      WHERE pm.piece_id=l.piece_id ORDER BY pm.position LIMIT 1) AS image_url
  FROM listings l JOIN listing_terms_versions t ON t.id=l.live_terms_version_id AND t.listing_id=l.id
    JOIN makers m ON m.id=l.maker_id JOIN areas a ON a.id=m.area_id JOIN listing_display_state d ON d.id=l.id
  WHERE l.status IN ('published','sold') AND m.selling_status='official_partner'
    AND active_maker_approval('maker_selling',m.id,NULL,m.id) AND active_maker_approval('listing_terms',t.id,t.version_no,m.id);
