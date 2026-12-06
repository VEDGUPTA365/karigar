CREATE FUNCTION guard_brief_image() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE target uuid; asset uuid; commission_status text; commission uuid;
BEGIN
  target := CASE WHEN TG_OP='DELETE' THEN OLD.brief_id ELSE NEW.brief_id END;
  asset := CASE WHEN TG_OP='DELETE' THEN OLD.media_id ELSE NEW.media_id END;
  IF TG_OP='UPDATE' AND NEW.brief_id<>OLD.brief_id THEN
    RAISE EXCEPTION 'reference ownership is immutable' USING ERRCODE='23514';
  END IF;
  SELECT c.id,c.status INTO commission,commission_status FROM commissions c JOIN commission_briefs b ON b.commission_id=c.id
    WHERE b.id=target FOR UPDATE OF c;
  IF commission_status IS DISTINCT FROM 'draft' THEN
    RAISE EXCEPTION 'a sent brief cannot change reference images' USING ERRCODE='23514';
  END IF;
  IF TG_OP<>'DELETE' AND NOT EXISTS(SELECT 1 FROM media_assets WHERE id=asset AND visibility='private' AND owner_type='commission' AND owner_id=commission) THEN
    RAISE EXCEPTION 'brief images must be private assets owned by the commission' USING ERRCODE='23514';
  END IF;
  RETURN CASE WHEN TG_OP='DELETE' THEN OLD ELSE NEW END;
END $$;
CREATE TRIGGER brief_reference_guard BEFORE INSERT OR UPDATE OR DELETE ON brief_images FOR EACH ROW EXECUTE FUNCTION guard_brief_image();
