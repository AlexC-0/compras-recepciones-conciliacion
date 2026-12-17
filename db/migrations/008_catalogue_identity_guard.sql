SET search_path = compras;
CREATE OR REPLACE FUNCTION guard_catalogue() RETURNS trigger LANGUAGE plpgsql SET search_path=compras,pg_temp AS $$
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Catalogue identities cannot be deleted' USING ERRCODE='23514'; END IF;
 IF NEW.id<>OLD.id OR NEW.version<>OLD.version+1 THEN RAISE EXCEPTION 'Invalid catalogue version' USING ERRCODE='23514'; END IF;
 IF TG_TABLE_NAME='products' THEN
  IF NEW.supplier_id<>OLD.supplier_id OR NEW.code<>OLD.code OR NEW.unit<>OLD.unit
  THEN RAISE EXCEPTION 'Immutable reference identity' USING ERRCODE='23514'; END IF;
 END IF;
 RETURN NEW;
END $$;
