SET search_path = compras;
-- Solo reconstruye el sustento documental existente; no crea aceptaciones.
INSERT INTO support_changes(order_line_id,revision,order_id,document_id,change_kind,occurred_at)
SELECT dl.order_line_id,row_number() OVER(PARTITION BY dl.order_line_id ORDER BY d.created_at,d.id),dl.order_id,d.id,d.kind,d.created_at
FROM document_lines dl JOIN documents d ON d.id=dl.document_id;
