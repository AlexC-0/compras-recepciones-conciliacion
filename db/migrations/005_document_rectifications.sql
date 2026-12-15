SET search_path = compras;
CREATE TABLE document_annulments (
 id uuid PRIMARY KEY,
 document_id uuid NOT NULL UNIQUE,
 order_id uuid NOT NULL,
 reason text NOT NULL CHECK(reason=btrim(reason) AND length(reason) BETWEEN 1 AND 1000),
 actor_id uuid NOT NULL REFERENCES users,
 occurred_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 operation_id uuid NOT NULL UNIQUE,
 FOREIGN KEY(document_id,order_id) REFERENCES documents(id,order_id)
);
CREATE TABLE document_substitutions (
 original_document_id uuid PRIMARY KEY,
 replacement_document_id uuid NOT NULL UNIQUE,
 order_id uuid NOT NULL,
 actor_id uuid NOT NULL REFERENCES users,
 occurred_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 operation_id uuid NOT NULL UNIQUE,
 CHECK(original_document_id<>replacement_document_id),
 FOREIGN KEY(original_document_id,order_id) REFERENCES documents(id,order_id),
 FOREIGN KEY(replacement_document_id,order_id) REFERENCES documents(id,order_id),
 FOREIGN KEY(original_document_id) REFERENCES document_annulments(document_id)
);
CREATE INDEX document_annulments_order ON document_annulments(order_id);
CREATE INDEX document_substitutions_order ON document_substitutions(order_id);
CREATE FUNCTION validate_document_substitution() RETURNS trigger LANGUAGE plpgsql SET search_path=compras,pg_temp AS $$
BEGIN
 IF NOT EXISTS (
   SELECT 1 FROM documents original JOIN documents replacement ON replacement.id=NEW.replacement_document_id
   WHERE original.id=NEW.original_document_id AND original.order_id=NEW.order_id
     AND replacement.order_id=original.order_id AND replacement.supplier_id=original.supplier_id
     AND replacement.kind=original.kind
     AND NOT EXISTS(SELECT 1 FROM document_annulments a WHERE a.document_id=replacement.id)
 ) THEN RAISE EXCEPTION 'Invalid document substitution' USING ERRCODE='23514'; END IF;
 IF EXISTS (
   WITH RECURSIVE chain(id) AS (
     SELECT NEW.replacement_document_id
     UNION
     SELECT s.replacement_document_id FROM document_substitutions s JOIN chain c ON s.original_document_id=c.id
   ) SELECT 1 FROM chain WHERE id=NEW.original_document_id
 ) THEN RAISE EXCEPTION 'Cyclic document substitution' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER substitution_origin BEFORE INSERT ON document_substitutions FOR EACH ROW EXECUTE FUNCTION validate_document_substitution();
CREATE TRIGGER annulments_immutable BEFORE UPDATE OR DELETE OR TRUNCATE ON document_annulments FOR EACH STATEMENT EXECUTE FUNCTION immutable();
CREATE TRIGGER substitutions_immutable BEFORE UPDATE OR DELETE OR TRUNCATE ON document_substitutions FOR EACH STATEMENT EXECUTE FUNCTION immutable();
CREATE VIEW active_documents AS
 SELECT d.* FROM documents d WHERE NOT EXISTS(SELECT 1 FROM document_annulments a WHERE a.document_id=d.id);
CREATE VIEW document_states AS
 SELECT d.*,a.id AS annulment_id,a.reason AS annulment_reason,a.actor_id AS annulment_actor_id,
   u.display_name AS annulment_actor,a.occurred_at AS annulled_at,a.operation_id AS annulment_operation_id,
   successor.replacement_document_id AS successor_id,predecessor.original_document_id AS predecessor_id,
   successor.actor_id AS substitution_actor_id,su.display_name AS substitution_actor,
   successor.occurred_at AS substituted_at,successor.operation_id AS substitution_operation_id,
   a.id IS NULL AS is_active,
   CASE WHEN a.id IS NULL THEN 'active' WHEN successor.replacement_document_id IS NULL THEN 'annulled' ELSE 'replaced' END AS document_status,
   CASE WHEN a.id IS NULL THEN 0 WHEN successor.replacement_document_id IS NULL THEN 1 ELSE 2 END AS rectification_version
 FROM documents d
 LEFT JOIN document_annulments a ON a.document_id=d.id
 LEFT JOIN users u ON u.id=a.actor_id
 LEFT JOIN document_substitutions successor ON successor.original_document_id=d.id
 LEFT JOIN document_substitutions predecessor ON predecessor.replacement_document_id=d.id
 LEFT JOIN users su ON su.id=successor.actor_id;
CREATE FUNCTION require_active_invoice() RETURNS trigger LANGUAGE plpgsql SET search_path=compras,pg_temp AS $$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM active_documents WHERE id=NEW.invoice_id AND kind='invoice')
 THEN RAISE EXCEPTION 'Annulled invoice cannot receive decisions' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER price_decision_active BEFORE INSERT ON price_decision_actions FOR EACH ROW EXECUTE FUNCTION require_active_invoice();
REVOKE ALL ON FUNCTION validate_document_substitution(),require_active_invoice() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION validate_document_substitution(),require_active_invoice() TO compras_runtime;
GRANT SELECT,INSERT ON document_annulments,document_substitutions TO compras_runtime;
GRANT SELECT ON active_documents,document_states TO compras_runtime;
