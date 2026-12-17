SET search_path = compras;
ALTER TABLE suppliers ADD COLUMN active boolean NOT NULL DEFAULT true, ADD COLUMN version integer NOT NULL DEFAULT 1 CHECK(version>0);
ALTER TABLE products ADD COLUMN active boolean NOT NULL DEFAULT true, ADD COLUMN version integer NOT NULL DEFAULT 1 CHECK(version>0);
CREATE TABLE catalogue_changes (
 id uuid PRIMARY KEY, entity_kind text NOT NULL CHECK(entity_kind IN ('supplier','product')),
 entity_id uuid NOT NULL, version integer NOT NULL CHECK(version>1),
 actor_id uuid NOT NULL REFERENCES users, occurred_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 operation_id uuid NOT NULL UNIQUE, before_value jsonb NOT NULL, after_value jsonb NOT NULL,
 UNIQUE(entity_kind,entity_id,version)
);
CREATE TRIGGER catalogue_history_immutable BEFORE UPDATE OR DELETE OR TRUNCATE ON catalogue_changes FOR EACH STATEMENT EXECUTE FUNCTION immutable();
CREATE FUNCTION guard_catalogue() RETURNS trigger LANGUAGE plpgsql SET search_path=compras,pg_temp AS $$
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Catalogue identities cannot be deleted' USING ERRCODE='23514'; END IF;
 IF NEW.id<>OLD.id OR NEW.version<>OLD.version+1 THEN RAISE EXCEPTION 'Invalid catalogue version' USING ERRCODE='23514'; END IF;
 IF TG_TABLE_NAME='products' AND (NEW.supplier_id<>OLD.supplier_id OR NEW.code<>OLD.code OR NEW.unit<>OLD.unit)
 THEN RAISE EXCEPTION 'Immutable reference identity' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER supplier_identity BEFORE UPDATE OR DELETE ON suppliers FOR EACH ROW EXECUTE FUNCTION guard_catalogue();
CREATE TRIGGER product_identity BEFORE UPDATE OR DELETE ON products FOR EACH ROW EXECUTE FUNCTION guard_catalogue();
CREATE TRIGGER suppliers_no_truncate BEFORE TRUNCATE ON suppliers FOR EACH STATEMENT EXECUTE FUNCTION immutable();
CREATE TRIGGER products_no_truncate BEFORE TRUNCATE ON products FOR EACH STATEMENT EXECUTE FUNCTION immutable();
CREATE TABLE draft_catalogue (
 order_id uuid PRIMARY KEY REFERENCES orders,
 supplier_version integer NOT NULL CHECK(supplier_version>0),
 product_versions jsonb NOT NULL CHECK(jsonb_typeof(product_versions)='object')
);
INSERT INTO draft_catalogue SELECT o.id,s.version,coalesce(jsonb_object_agg(p.id::text,p.version) FILTER(WHERE p.id IS NOT NULL),'{}'::jsonb)
 FROM orders o JOIN suppliers s ON s.id=o.supplier_id LEFT JOIN order_lines l ON l.order_id=o.id LEFT JOIN products p ON p.id=l.product_id
 WHERE o.status='draft' GROUP BY o.id,s.version;
CREATE FUNCTION guard_draft_catalogue() RETURNS trigger LANGUAGE plpgsql SET search_path=compras,pg_temp AS $$
BEGIN
 PERFORM 1 FROM orders WHERE id=NEW.order_id AND status='draft' FOR UPDATE;
 IF NOT FOUND OR EXISTS(SELECT 1 FROM order_transitions WHERE order_id=NEW.order_id)
 THEN RAISE EXCEPTION 'Draft catalogue is frozen' USING ERRCODE='23514'; END IF;
 IF TG_OP='UPDATE' AND NEW.order_id<>OLD.order_id THEN RAISE EXCEPTION 'Immutable draft identity' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER draft_catalogue_guard BEFORE INSERT OR UPDATE ON draft_catalogue FOR EACH ROW EXECUTE FUNCTION guard_draft_catalogue();
CREATE VIEW order_work AS
 SELECT o.id,
 o.status='confirmed' AND EXISTS(SELECT 1 FROM closing_quantities q WHERE q.order_id=o.id AND q.ordered>q.received) AS pending_receipt,
 o.status='confirmed' AND EXISTS(SELECT 1 FROM closing_quantities q WHERE q.order_id=o.id AND q.ordered>q.invoiced) AS pending_invoice,
 o.status='confirmed' AND EXISTS(SELECT 1 FROM closing_quantities q WHERE q.order_id=o.id AND q.invoiced>q.received) AS invoiced_unreceived,
 o.status='confirmed' AND EXISTS(SELECT 1 FROM closing_prices p WHERE p.order_id=o.id AND NOT p.valid) AS pending_price,
 o.status='confirmed' AND EXISTS(SELECT 1 FROM order_lines l WHERE l.order_id=o.id)
 AND NOT EXISTS(SELECT 1 FROM closing_quantities q WHERE q.order_id=o.id AND (q.received<>q.ordered OR q.invoiced<>q.ordered))
 AND NOT EXISTS(SELECT 1 FROM closing_prices p WHERE p.order_id=o.id AND NOT p.valid) AS ready_to_close
 FROM order_states o;
CREATE OR REPLACE FUNCTION validate_order_transition() RETURNS trigger LANGUAGE plpgsql SET search_path=compras,pg_temp AS $$
DECLARE original_state text;
BEGIN
 SELECT status INTO original_state FROM orders WHERE id=NEW.order_id FOR UPDATE;
 IF original_state IS NULL OR original_state<>NEW.from_status THEN RAISE EXCEPTION 'Invalid transition origin' USING ERRCODE='23514'; END IF;
 IF NEW.to_status='cancelled' AND EXISTS(SELECT 1 FROM active_documents WHERE order_id=NEW.order_id)
 THEN RAISE EXCEPTION 'Active documents prevent cancellation' USING ERRCODE='23514'; END IF;
 IF NEW.to_status='closed' AND NOT coalesce((SELECT ready_to_close FROM order_work WHERE id=NEW.order_id),false)
 THEN RAISE EXCEPTION 'Unmet closing requirements' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION guard_catalogue(),guard_draft_catalogue() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION guard_catalogue(),guard_draft_catalogue() TO compras_runtime;
GRANT UPDATE(name,active,version) ON suppliers TO compras_runtime;
GRANT UPDATE(description,active,version) ON products TO compras_runtime;
GRANT SELECT,INSERT ON catalogue_changes TO compras_runtime;
GRANT SELECT,INSERT ON draft_catalogue TO compras_runtime;
GRANT UPDATE(supplier_version,product_versions) ON draft_catalogue TO compras_runtime;
GRANT SELECT ON order_work TO compras_runtime;
