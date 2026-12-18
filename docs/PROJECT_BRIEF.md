# Alcance y reglas de negocio

Compras, recepciones y conciliación conecta un perfil autenticado con proveedores y referencias, borradores y confirmación de pedidos, recepciones parciales, facturas ficticias y conciliación acumulada. Es una aplicación local de un único repositorio, sin ERP, pagos, impuestos, descuentos, portes, contabilidad ni conversiones de moneda o unidades.

## Documentos y catálogo

Cada referencia pertenece a un proveedor y tiene código único dentro de él, descripción y unidad fija. Los documentos históricos conservan relaciones mediante claves foráneas sin borrados en cascada.

Cada pedido pertenece a un proveedor, utiliza EUR y contiene de una a 200 líneas sin repetir referencia. Compras puede cambiar el proveedor, referencias, cantidades y precios del borrador mediante una versión vigente. La confirmación explícita congela cabecera y líneas, incluidas las descripciones y unidades copiadas del catálogo. La numeración se obtiene mediante una secuencia de identidad de PostgreSQL.

Una recepción corresponde a un único pedido confirmado y tiene referencia documental y líneas positivas de ese pedido. Se admiten parciales; si alguna línea supera lo pendiente se rechaza el documento completo.

Una factura ficticia corresponde al proveedor y a un único pedido confirmado. Tiene referencia y fecha sin zona horaria. Sus cantidades son positivas, precios no negativos y líneas no repetidas. La suma facturada por línea no puede superar lo pedido. Se puede facturar antes de recibir. El precio distinto del acordado se admite y se identifica. Se muestra siempre su carácter ficticio y sin validez fiscal. Recepciones y facturas registradas son inmutables.

## Exactitud y referencias

Cantidades NUMERIC(12,3), precios NUMERIC(14,4) e importes NUMERIC(24,2). JSON transporta cadenas, con punto decimal, sin exponentes, signos, espacios, ceros iniciales no canónicos, NaN o infinitos. Se rechazan rangos y escalas excesivas antes de escribir. Cantidades mayores que cero y precios mayores o iguales a cero.

El subtotal se calcula como cantidad por precio, redondeado a dos decimales con empate alejándose de cero. El total suma subtotales ya redondeados. El servidor calcula los importes persistidos. Los precios se comparan exactamente a cuatro decimales. La diferencia monetaria de factura compara el subtotal facturado con el esperado para esa misma cantidad y el precio acordado, utilizando el mismo redondeo.

La normalización documental es `trim().toUpperCase()` de JavaScript, independiente de la configuración regional. Se conserva el literal recibido. La referencia normalizada es única por proveedor y tipo, incluso entre pedidos. Las anulaciones conservan esa reserva. El código de producto utiliza el mismo criterio de recorte y mayúsculas.

La clave de idempotencia es un UUID por usuario y ámbito de operación. El mismo contenido devuelve el resultado original; contenido diferente produce 409. Se persiste en PostgreSQL. No sustituye a la referencia documental única. Los reintentos de una pantalla conservan cuerpo y clave; una operación distinta requiere descartar expresamente el intento tras consultar el estado.

## Conciliación

Se calcula por línea de pedido, sin asignar facturas a recepciones concretas:

- Pendiente de recibir = pedida menos recibida.
- Recibida pendiente de facturar = máximo de recibida menos facturada y cero.
- Facturada pendiente de recibir = máximo de facturada menos recibida y cero.
- También se conserva la cantidad pendiente de facturar respecto de la pedida.

Las cantidades y los precios se presentan separados. Una parcialidad no supone discrepancia de precio. Cada precio facturado identifica documento y línea, precio acordado, subtotal, esperado y diferencia. No se compensan diferencias de líneas distintas. Un pedido con cantidades pendientes no se presenta con cantidades completas; el cierre exige una acción explícita y los criterios completos; las decisiones justificadas se consultan por línea de factura.

## Decisiones de precio

La unidad de decisión es una línea concreta de factura ficticia vinculada a su línea de pedido. Los estados son sin diferencia, diferencia pendiente de justificar, diferencia aceptada y aceptación que requiere revisión. La comparación exacta de precios permite justificar incluso un efecto monetario redondeado de 0,00 EUR.

Administración acepta o reabre con motivo obligatorio, recortado y de máximo 1000 caracteres. Cada actuación añade una versión inmutable con actor autenticado, instante del servidor, motivo y fotografía calculada en servidor: pedido y líneas, factura, cantidad, precios, subtotales, diferencia, cantidades acumuladas y revisión del sustento. Compras y Recepción solo consultan. Reabrir conserva la aceptación anterior y devuelve la diferencia a pendiente.

La fotografía histórica explica los datos evaluados; la consulta actual refleja documentos posteriores. Aceptar no corrige una factura, no compensa otras líneas y no altera importes, cantidades ni referencias. No completa pendientes ni cierra por sí sola el pedido.

La revisión del sustento pertenece a la línea del pedido y cambia al registrar una recepción o factura que la afecte. La versión de decisión pertenece a la línea facturada y cambia al añadir una actuación. Un cambio en otra línea no invalida decisiones ajenas; un replay no modifica ninguna revisión. Una aceptación con sustento antiguo requiere nueva revisión explícita y conserva su fotografía. Las anulaciones y sustitutos utilizan el mismo punto compartido de actualización.

Las mutaciones esperan ambas versiones. La información obsoleta devuelve 409 sin escrituras parciales; consultar información vigente no reemplaza automáticamente las versiones del intento conservado. La respuesta idempotente identifica la operación original; el estado vigente procede de una consulta posterior.

## Rectificaciones documentales

Recepción anula recepciones y registra sus sustitutos; Administración hace lo mismo exclusivamente con facturas ficticias. Compras consulta documentos, cadenas, saldos e historial, sin controles de rectificación.

La anulación es íntegra, irreversible y única por documento. Exige motivo recortado de 1 a 1000 caracteres y conserva cabecera, líneas, cantidades, precios, importes y referencia. Actor autenticado, instante del servidor e identificador de operación quedan registrados en una estructura inmutable. No es una devolución física ni una compensación con cantidades negativas.

La vista active_documents define un documento activo por ausencia de anulación. Solo los activos contribuyen a recibido y facturado netos, disponibilidad, acumulados económicos, conciliación y fotografías actuales. Los anulados siguen visibles con sus importes históricos. Anular una recepción puede dejar facturas pendientes de recepción; anular una factura libera cantidad facturable sin alterar recepciones.

El sustituto es un nuevo documento del mismo proveedor, pedido y tipo, con referencia nueva y líneas válidas del pedido. Solo parte de un original ya anulado y sin sustituto directo. PostgreSQL protege relaciones, unicidad y ausencia de ciclos. Un sustituto también puede anularse y sustituirse, manteniendo una cadena sin bifurcaciones. La referencia original sigue reservada. Un fallo al registrar sustituto no reactiva el original.

Ambos pasos son explícitos y separados; no hay modalidad combinada. La interfaz muestra el estado intermedio sin sustituto y permite navegar a anterior y siguiente. La versión documental es 0 para activo, 1 para anulado sin sustituto y 2 para sustituido. La revisión operativa es el recuento creciente de cambios de sustento del pedido; ambos valores se comparan bajo cabecera bloqueada antes de actuar. Una consulta obsoleta devuelve 409 y requiere preparación consciente con datos vigentes.

Cada anulación cambia una vez el sustento de sus líneas; cada sustituto registra su propio cambio sobre sus líneas. Un documento rechazado o un replay no lo cambia. Los textos distinguen altas, anulaciones y sustituciones. Las aceptaciones activas de facturas de una línea afectada requieren revisión; otras líneas conservan su revisión.

Una factura anulada conserva todas sus diferencias y fotografías históricas sin decisiones operativas y sin nuevas aceptaciones o reaperturas. Su sustituto comienza con diferencias propias y sin aceptaciones heredadas. Se conserva el acuerdo original y la separación de cantidades, precios y decisiones.

## Permisos y trazabilidad

Compras crea proveedores, referencias y pedidos, edita borradores y confirma. Recepción consulta pedidos confirmados y registra y rectifica recepciones. Administración consulta pedidos y recepciones y registra y rectifica facturas ficticias y gestiona decisiones justificadas de precio, sin privilegios de superusuario. Los tres consultan documentos, actividad y conciliación. La falta de sesión devuelve 401; una escritura de otro perfil devuelve 403; un borrador ajeno al perfil devuelve 404.

Sesiones de servidor con expiración, cuentas activas, hash scrypt, cookie HttpOnly/SameSite, protección CSRF y origen y limitación de intentos. No hay secretos de sesión en localStorage. La auditoría conserva actor, instante del servidor, acción, entidad, líneas, transición y UUID de operación; no registra credenciales, cookies ni claves de idempotencia. Las fechas documentales son DATE y los eventos TIMESTAMPTZ.

## Integridad y concurrencia

La clave idempotente se bloquea por actor y operación antes de la cabecera. Recepciones, facturas, decisiones de precio, edición y confirmación bloquean la misma cabecera. Después del bloqueo se releen sesión y acumulados; documento, líneas, evento y resultado se escriben en un único cliente y transacción. Los límites de bloqueo y conflictos transaccionales se traducen a errores comprensibles. Las claves foráneas, unicidad y restricciones de PostgreSQL complementan las validaciones del servicio.

## Ciclo operativo y listado

Compras puede cancelar un borrador o confirmado sin documentos activos, con motivo recortado de 1 a 1000 caracteres y confirmación explícita. Los confirmados con documentos históricos todos anulados también pueden cancelarse. La cancelación no borra el acuerdo ni libera referencias. Los borradores cancelados siguen siendo privados de Compras; los pedidos que llegaron a confirmarse siguen visibles a los tres perfiles.

Compras puede cerrar expresamente un confirmado cuando cada línea esté recibida y facturada exactamente y todas las diferencias de facturas activas tengan aceptación vigente. Completar cantidades solo muestra Preparado para cerrar. Una diferencia aceptada conserva el precio facturado; el total puede diferir del acuerdo. El cierre guarda actor, instante, operación, documentos, cantidades y decisiones comprobados.

Cancelado y Cerrado son terminales: permiten consulta y recuperación autorizada de resultados anteriores, pero no nuevas modificaciones, documentos, rectificaciones o decisiones. La revisión de preparación incorpora tanto sustento como actuaciones de precio; orderRevision conserva su significado documental publicado.

El listado filtra en servidor por estado y pagina con orden estable. GET /api/orders devuelve un objeto con items, total, page, pageSize, totalPages y status; admite status=all|draft|confirmed|cancelled|closed, page positivo y pageSize de 1 a 50, por defecto 20. La autorización se aplica antes de contar y paginar. La interfaz muestra páginas y recuento y conserva filtro/página al volver del detalle.

## Alcance local V1 aceptado

Persistencia, respaldo, restauración, instalación independiente y recorrido de teclado visible comprobados el 18 de diciembre de 2026. La aceptación funcional de la base publicada e06c7a8152e034574da28e945de99cc422bff13d está contrastada y permite cerrar el alcance local de V1. La corrección final de mantenimiento y documentación permanece sin publicar.

Las rectificaciones conservan originales y referencias. No incorporan pagos, abonos fiscales, contabilidad ni devoluciones físicas. El cierre local de V1 no amplía esos límites ni implica despliegue externo.

## Catálogo y consulta operativa

Compras busca y mantiene proveedores y referencias desde Proveedores y referencias. Puede modificar el nombre del proveedor o la descripción y desactivar o reactivar cada identidad. Proveedor de pertenencia, código y unidad permanecen estables; una corrección identificativa requiere otra referencia. No hay eliminación ni precios de catálogo. Los códigos de referencias inactivas siguen reservados.

La actividad propia de cada referencia se conserva al desactivar o reactivar su proveedor. Su disponibilidad efectiva exige ambas marcas activas. La API y los selectores de nuevos pedidos comprueban esa condición. Un pedido confirmado continúa con sus fotografías originales aunque el catálogo esté inactivo; el mantenimiento no altera cantidades, precios, moneda, documentos, sustento, aceptaciones ni cierres.

Cada elemento tiene su versión. Los cambios comparan la versión esperada, incrementan una vez y registran valores anteriores/posteriores, actor, instante del servidor y operación en catalogue_changes inmutable, junto al evento y recibo idempotente. El formulario mantiene cuerpo, destino y clave tras errores o respuesta perdida. Consultar no sustituye el intento: Preparar nueva decisión adopta los valores consultados, y el descarte de un intento pendiente es explícito.

Los borradores conservan las versiones del catálogo en draft_catalogue, independientes de orders.version. Si cambia un nombre, descripción o actividad, la confirmación exige consultar, revisar y guardar expresamente. La pantalla muestra la fotografía guardada y los valores actuales de los selectores. La interfaz envía catalogue con versiones de proveedor y referencias; se conserva como campo opcional para consumidores anteriores. La comprobación de versiones guardadas al confirmar es obligatoria para todos los consumidores.

El listado combina proveedor, búsqueda literal por número/nombre del acuerdo, estado y situación. Las situaciones pendientes usan documentos activos: pendiente de recibir, pendiente de facturar, facturado pendiente de recepción, diferencias sin aceptación vigente y preparado para cerrar. Solo se aplican a confirmados operativos. order_work comparte la preparación del cierre con la validación real y el detalle; se conservan closing_quantities y closing_prices como fuentes de cantidades y precios.

La autorización SQL precede a opciones, recuentos y páginas. Los proveedores del filtro proceden exclusivamente de pedidos autorizados y muestran su nombre acordado más reciente; Recepción y Administración no reciben el catálogo completo. Orden estable por número/identificador descendentes, página ajustada al último resultado disponible, retorno con contexto y descarte de respuestas tardías.

GET /api/orders añade supplierId opcional, q hasta 160 caracteres y situation=all|pending_receipt|pending_invoice|invoiced_unreceived|pending_price|ready_to_close. Conserva status, page y pageSize y añade suppliers al resultado. GET /api/suppliers y /api/products conservan los arrays completos para consumidores existentes; con paged=1 devuelven items/total/page/totalPages/pageSize, admiten q y activity=all|active|inactive|available, y products también supplierId. No existe un corte silencioso. PUT /api/suppliers/:id admite version y name/active; PUT /api/products/:id, version y description/active. GET de cada identidad seguido de /history consulta todo su historial de mantenimiento, solo para Compras.

Migraciones nuevas 007 y 008: actividad/versiones, historial, versiones de borradores y criterio operativo compartido; corrección posterior de la protección de identidad con ramas SQL separadas por tipo. Las migraciones ya aplicadas, incluidas 007 y sus huellas, permanecen intactas. No se modifican 001–006 ni la compatibilidad acotada de 001/002.

## Recuperación y cierre local

Las herramientas locales incorporan respaldo custom verificable, aprovisionamiento de un clúster nuevo, restauración/comparación y preparación de fuentes independientes con sus dependencias y configuración propias. Las cuentas/hashes/estados, históricos, fotografías, permisos, secuencias y resultados idempotentes se conservan; las filas de sesiones se excluyen para impedir su reactivación.

Los reinicios de API y PostgreSQL se comprobaron por separado. La restauración comparó todas las tablas de negocio antes de nuevas operaciones, y después comprobó acceso por perfiles, cuenta inactiva, terminales, replay, secuencias, migraciones/seed y un reinicio del destino. La copia limpia aplicó 001–008 desde cero, compiló, arrancó y ejecutó la regresión 142/142. Los casos y datos completos son privados; los manifiestos públicos contienen recuentos y huellas.

Las dos instalaciones pasaron consulta y operación de interfaz. El recorrido pendiente de teclado se completó mediante Windows SendInput sobre la ventana propia visible, con foco, error/corrección y cancelación explícita. No acredita otros sistemas operativos, accesibilidad exhaustiva, capacidad productiva ni despliegue. RECOVERY.md y ACCEPTANCE.md detallan procedimientos y evidencias.
