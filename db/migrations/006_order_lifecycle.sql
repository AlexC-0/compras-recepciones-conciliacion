SET search_path = compras;
CREATE TABLE order_transitions (
 id uuid PRIMARY KEY,
 order_id uuid NOT NULL UNIQUE REFERENCES orders,
 from_status text NOT NULL CHECK(from_status IN ('draft','confirmed')),
 to_status text NOT NULL CHECK(to_status IN ('cancelled','closed')),
 reason text,
 actor_id uuid NOT NULL REFERENCES users,
 occurred_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 operation_id uuid NOT NULL UNIQUE,
 snapshot jsonb NOT NULL CHECK(jsonb_typeof(snapshot)='object'),
 CHECK((to_status='cancelled' AND reason IS NOT NULL AND reason=btrim(reason) AND length(reason) BETWEEN 1 AND 1000)
    OR (to_status='closed' AND from_status='confirmed' AND reason IS NULL))
);
CREATE VIEW order_states AS
 SELECT o.id,o.number,o.supplier_id,o.currency,coalesce(t.to_status,o.status) AS status,
 o.version,o.supplier_name,o.total,o.created_at,o.status AS agreement_status,
 o.status='confirmed' AS ever_confirmed,t.id AS transition_id
 FROM orders o LEFT JOIN order_transitions t ON t.order_id=o.id;
CREATE VIEW closing_quantities AS
 SELECT ol.id AS order_line_id,ol.order_id,ol.code,ol.unit,ol.quantity AS ordered,
 coalesce((SELECT sum(dl.quantity) FROM document_lines dl JOIN active_documents d ON d.id=dl.document_id WHERE dl.order_line_id=ol.id AND d.kind='receipt'),0)::numeric(12,3) AS received,
 coalesce((SELECT sum(dl.quantity) FROM document_lines dl JOIN active_documents d ON d.id=dl.document_id WHERE dl.order_line_id=ol.id AND d.kind='invoice'),0)::numeric(12,3) AS invoiced,
 coalesce((SELECT max(revision) FROM support_changes s WHERE s.order_line_id=ol.id),0)::text AS support_revision
 FROM order_lines ol;
CREATE VIEW closing_prices AS
 SELECT dl.id AS invoice_line_id,dl.order_id,dl.document_id,dl.order_line_id,d.reference,
 dl.quantity,ol.price AS agreed_price,dl.price AS invoiced_price,dl.subtotal,
 dl.price<>ol.price AS price_mismatch,a.id AS decision_id,a.version AS decision_version,a.action AS decision_action,
 a.support_revision::text AS decision_support_revision,
 coalesce((SELECT max(revision) FROM support_changes s WHERE s.order_line_id=ol.id),0)::text AS support_revision,
 (dl.price=ol.price OR coalesce(a.action='accepted' AND a.support_revision=(SELECT max(revision) FROM support_changes s WHERE s.order_line_id=ol.id),false)) AS valid
 FROM document_lines dl JOIN active_documents d ON d.id=dl.document_id AND d.kind='invoice'
 JOIN order_lines ol ON ol.id=dl.order_line_id
 LEFT JOIN LATERAL (SELECT * FROM price_decision_actions x WHERE x.invoice_line_id=dl.id ORDER BY x.version DESC LIMIT 1) a ON true;
CREATE FUNCTION validate_order_transition() RETURNS trigger LANGUAGE plpgsql SET search_path=compras,pg_temp AS $$
DECLARE original_state text;
BEGIN
 SELECT status INTO original_state FROM orders WHERE id=NEW.order_id FOR UPDATE;
 IF original_state IS NULL OR original_state<>NEW.from_status
 THEN RAISE EXCEPTION 'Invalid transition origin' USING ERRCODE='23514'; END IF;
 IF NEW.to_status='cancelled' AND EXISTS(SELECT 1 FROM active_documents WHERE order_id=NEW.order_id)
 THEN RAISE EXCEPTION 'Active documents prevent cancellation' USING ERRCODE='23514'; END IF;
 IF NEW.to_status='closed' AND (
   original_state<>'confirmed' OR NOT EXISTS(SELECT 1 FROM order_lines WHERE order_id=NEW.order_id)
   OR EXISTS(SELECT 1 FROM closing_quantities WHERE order_id=NEW.order_id AND (received<>ordered OR invoiced<>ordered))
   OR EXISTS(SELECT 1 FROM closing_prices WHERE order_id=NEW.order_id AND NOT valid))
 THEN RAISE EXCEPTION 'Unmet closing requirements' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE FUNCTION guard_operational_order() RETURNS trigger LANGUAGE plpgsql SET search_path=compras,pg_temp AS $$
DECLARE parent uuid;
BEGIN
 IF TG_OP='UPDATE' AND OLD.order_id IS DISTINCT FROM NEW.order_id THEN
  PERFORM 1 FROM orders WHERE id=OLD.order_id FOR UPDATE;
  IF EXISTS(SELECT 1 FROM order_transitions WHERE order_id=OLD.order_id)
  THEN RAISE EXCEPTION 'Terminal order' USING ERRCODE='23514'; END IF;
 END IF;
 parent:=CASE WHEN TG_OP='DELETE' THEN OLD.order_id ELSE NEW.order_id END;
 PERFORM 1 FROM orders WHERE id=parent FOR UPDATE;
 IF EXISTS(SELECT 1 FROM order_transitions WHERE order_id=parent)
 THEN RAISE EXCEPTION 'Terminal order' USING ERRCODE='23514'; END IF;
 IF TG_OP='DELETE' THEN RETURN OLD; END IF;
 RETURN NEW;
END $$;
CREATE FUNCTION guard_terminal_header() RETURNS trigger LANGUAGE plpgsql SET search_path=compras,pg_temp AS $$
BEGIN
 IF EXISTS(SELECT 1 FROM order_transitions WHERE order_id=OLD.id)
 THEN RAISE EXCEPTION 'Terminal agreement' USING ERRCODE='23514'; END IF;
 IF TG_OP='DELETE' THEN RETURN OLD; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER transition_origin BEFORE INSERT ON order_transitions FOR EACH ROW EXECUTE FUNCTION validate_order_transition();
CREATE TRIGGER transitions_immutable BEFORE UPDATE OR DELETE OR TRUNCATE ON order_transitions FOR EACH STATEMENT EXECUTE FUNCTION immutable();
CREATE TRIGGER terminal_header BEFORE UPDATE OR DELETE ON orders FOR EACH ROW EXECUTE FUNCTION guard_terminal_header();
CREATE TRIGGER terminal_lines BEFORE INSERT OR UPDATE OR DELETE ON order_lines FOR EACH ROW EXECUTE FUNCTION guard_operational_order();
CREATE TRIGGER terminal_documents BEFORE INSERT ON documents FOR EACH ROW EXECUTE FUNCTION guard_operational_order();
CREATE TRIGGER terminal_document_lines BEFORE INSERT ON document_lines FOR EACH ROW EXECUTE FUNCTION guard_operational_order();
CREATE TRIGGER terminal_annulments BEFORE INSERT ON document_annulments FOR EACH ROW EXECUTE FUNCTION guard_operational_order();
CREATE TRIGGER terminal_substitutions BEFORE INSERT ON document_substitutions FOR EACH ROW EXECUTE FUNCTION guard_operational_order();
CREATE TRIGGER terminal_support BEFORE INSERT ON support_changes FOR EACH ROW EXECUTE FUNCTION guard_operational_order();
CREATE TRIGGER terminal_decisions BEFORE INSERT ON price_decision_actions FOR EACH ROW EXECUTE FUNCTION guard_operational_order();
CREATE TRIGGER agreement_lines_no_truncate BEFORE TRUNCATE ON order_lines FOR EACH STATEMENT EXECUTE FUNCTION immutable();
REVOKE ALL ON FUNCTION validate_order_transition(),guard_operational_order(),guard_terminal_header() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION validate_order_transition(),guard_operational_order(),guard_terminal_header() TO compras_runtime;
GRANT SELECT,INSERT ON order_transitions TO compras_runtime;
GRANT SELECT ON order_states,closing_quantities,closing_prices TO compras_runtime;
