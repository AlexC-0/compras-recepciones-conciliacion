SET search_path = compras;
CREATE TABLE support_changes (
 order_line_id uuid NOT NULL, revision bigint NOT NULL CHECK(revision>0),
 order_id uuid NOT NULL, document_id uuid NOT NULL, change_kind text NOT NULL CHECK(length(change_kind) BETWEEN 1 AND 60),
 occurred_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(order_line_id,revision),
 UNIQUE(order_line_id,document_id,change_kind),
 FOREIGN KEY(order_line_id,order_id) REFERENCES order_lines(id,order_id),
 FOREIGN KEY(document_id,order_id) REFERENCES documents(id,order_id)
);
CREATE TABLE price_decision_actions (
 id uuid PRIMARY KEY, invoice_line_id uuid NOT NULL REFERENCES document_lines,
 invoice_id uuid NOT NULL, order_line_id uuid NOT NULL, order_id uuid NOT NULL,
 version integer NOT NULL CHECK(version>0), previous_id uuid,
 action text NOT NULL CHECK(action IN ('accepted','reopened')),
 support_revision bigint NOT NULL CHECK(support_revision>0),
 reason text NOT NULL CHECK(length(btrim(reason)) BETWEEN 1 AND 1000),
 actor_id uuid NOT NULL REFERENCES users, occurred_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 snapshot jsonb NOT NULL CHECK(jsonb_typeof(snapshot)='object'),
 UNIQUE(invoice_line_id,version), UNIQUE(id,invoice_line_id),
 CHECK((version=1 AND previous_id IS NULL) OR (version>1 AND previous_id IS NOT NULL)),
 FOREIGN KEY(previous_id,invoice_line_id) REFERENCES price_decision_actions(id,invoice_line_id),
 FOREIGN KEY(invoice_id,order_id) REFERENCES documents(id,order_id),
 FOREIGN KEY(order_line_id,order_id) REFERENCES order_lines(id,order_id),
 FOREIGN KEY(order_line_id,support_revision) REFERENCES support_changes(order_line_id,revision)
);
CREATE INDEX support_changes_order ON support_changes(order_id,order_line_id,revision);
CREATE INDEX price_decision_order ON price_decision_actions(order_id,invoice_line_id,version);
CREATE FUNCTION validate_price_decision() RETURNS trigger LANGUAGE plpgsql SET search_path=compras,pg_temp AS $$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM document_lines dl JOIN documents d ON d.id=dl.document_id JOIN order_lines ol ON ol.id=dl.order_line_id WHERE dl.id=NEW.invoice_line_id AND dl.document_id=NEW.invoice_id AND dl.order_line_id=NEW.order_line_id AND dl.order_id=NEW.order_id AND d.kind='invoice' AND dl.price<>ol.price) THEN RAISE EXCEPTION 'Invalid decision origin' USING ERRCODE='23514'; END IF;
 IF NEW.previous_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM price_decision_actions a WHERE a.id=NEW.previous_id AND a.invoice_line_id=NEW.invoice_line_id AND a.version=NEW.version-1) THEN RAISE EXCEPTION 'Invalid decision chain' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION validate_price_decision() FROM PUBLIC;
CREATE TRIGGER price_decision_origin BEFORE INSERT ON price_decision_actions FOR EACH ROW EXECUTE FUNCTION validate_price_decision();
GRANT EXECUTE ON FUNCTION validate_price_decision() TO compras_runtime;
CREATE TRIGGER support_changes_immutable BEFORE UPDATE OR DELETE OR TRUNCATE ON support_changes FOR EACH STATEMENT EXECUTE FUNCTION immutable();
CREATE TRIGGER price_decisions_immutable BEFORE UPDATE OR DELETE OR TRUNCATE ON price_decision_actions FOR EACH STATEMENT EXECUTE FUNCTION immutable();
GRANT SELECT,INSERT ON support_changes,price_decision_actions TO compras_runtime;
