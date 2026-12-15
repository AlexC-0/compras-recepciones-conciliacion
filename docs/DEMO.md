# Demostración de rectificaciones documentales

Arrancar con npm run db:start, npm run db:migrate, npm run build y npm start; abrir http://127.0.0.1:3193. Consultar las credenciales locales de .local/config.json sin copiarlas a archivos versionados. Usar proveedor, referencias y documentos ficticios nuevos en cada repetición.

## Preparación

1. Con Compras, crear proveedor y referencia con unidad unidad. Confirmar un pedido de 10 unidades a 12.5000 EUR: total 125,00 EUR. El acuerdo queda inmutable.
2. Con Recepción, registrar una recepción de 6 unidades, con referencia y fecha nuevas.
3. Con Administración, registrar una factura ficticia de 4 unidades a 12.5000 y otra de 2 a 13.0000. La segunda tiene subtotal 26,00 EUR, esperado 25,00 y diferencia 1,00.
4. Inspeccionar esa diferencia y aceptarla con un motivo. La aceptación conserva originales y pendientes. Compras y Recepción pueden consultar el historial.

## Recepción anulada y sustituta

1. Con Recepción, abrir Documentos e inspeccionar la recepción. Comprobar estado Activo y sus seis unidades originales.
2. Pulsar Preparar anulación con datos vigentes. Leer el efecto, introducir motivo y marcar la confirmación explícita de anulación íntegra. Confirmar.
3. Consultar recibido neto 0, pendiente de recibir 10 y facturado pendiente de recibir 6. Las facturas permanecen registradas. La aceptación requiere revisión y conserva su fotografía de seis recibidas.
4. Volver a Documentos: el original figura Anulado · sustituto pendiente. Consultar motivo, actor, fecha y operación. Sus seis unidades y valoración histórica de 75,00 EUR siguen visibles.
5. Preparar sustituto desde ese original. Introducir nueva referencia y cinco unidades. Registrar. El original sigue anulado y el nuevo documento está activo: recibido neto 5 y facturado pendiente de recibir 1.
6. Navegar mediante Ver documento siguiente y Ver documento anterior. Consultar vínculo y operación de sustitución.
7. Para probar una cadena, anular ese sustituto con motivo y registrar desde él otro de siete unidades y otra referencia. La cadena contiene dos históricos y un activo; recibido neto 7. El primer original no admite otra rama.

La anulación es documental, sin devolución física ni cantidades negativas. No se puede deshacer. Si falla el sustituto, el original permanece anulado sin documento parcial. Las referencias anuladas continúan reservadas para impedir duplicados y conservar trazabilidad.

## Factura anulada y sustituta

1. Con Administración, revisar la aceptación afectada y aceptar de nuevo con otro motivo tras consultar el sustento.
2. En Documentos, inspeccionar la factura de dos unidades a 13.0000 y anularla íntegramente con motivo y confirmación.
3. Consultar facturado neto 4, recibido pendiente de facturar 3 y total facturado activo 50,00 EUR. La factura anulada mantiene subtotal 26,00 EUR y sus dos aceptaciones históricas, sin efecto operativo. No admite nuevas aceptaciones ni reaperturas.
4. Preparar sustituto de dos unidades al precio acordado 12.5000. Intentar primero la referencia anterior: debe recibirse conflicto sin crear nada y el original seguirá anulado.
5. Consultar documentos vigentes y preparar conscientemente otro intento con referencia nueva. Registrar: el sustituto tiene subtotal 25,00 EUR, sin diferencia y sin decisiones heredadas. Facturado neto 6, recibido neto 7 y total facturado activo 75,00 EUR.
6. Consultar la cadena y Actividad. Compras lee todo sin controles de rectificación. Recepción solo tiene controles sobre recepciones; Administración solo sobre facturas ficticias.

Un sustituto no hereda aceptaciones porque es otra factura con cantidades y precios propios. La fotografía anterior explica una decisión sobre el original y permanece inmutable.

## Versiones, conflictos y respuesta perdida

Las rectificaciones se preparan con la versión del documento y la revisión operativa del pedido mostradas. Registrar otro documento antes de confirmar provoca 409. El borrador y la clave se conservan; consultar el estado no cambia automáticamente sus versiones. Esperar a que termine la consulta y preparar otra decisión es explícito. La preparación se deshabilita durante la consulta documental.

En el recorrido automatizado se añadió una factura acordada de una unidad mientras estaba preparada la anulación de la factura discrepante. Por eso sus saldos finales incluyen esa unidad adicional: facturado neto 7 y total activo 87,50 EUR. El documento concurrente usa una referencia nueva y queda identificado en su evidencia.

La pérdida deliberada de una respuesta ya confirmada se prueba en anulación y sustitución de recepción. Reenviar cuerpo y clave idénticos recupera la operación original sin duplicar registros, eventos ni revisiones. Después se consulta el estado vigente; un replay de la creación original tampoco reactiva un documento anulado. Los intentos del navegador no sobreviven al cierre de la pantalla.

## Comprobación reproducible

npm run evidence ejecuta 85 pruebas contra compras_test real, incluidas las 52 anteriores. node scripts/check-rectifications-migration.mjs verifica identidades, conserva una instantánea privada, aplica migraciones y comprueba dos reejecuciones. No se borran datos.

Para interfaz, node scripts/ui-server.mjs sirve la compilación en http://127.0.0.1:3194 contra compras_test. Identificar primero la pestaña autorizada del Chrome existente. tests/document-rectifications-ui.mjs contiene pasos con teclado, sin abrir ni cerrar navegadores o contextos. La preparación utiliza los pasos existentes de tests/price-decisions-ui.mjs; la comprobación mediante extensión adaptó sus activaciones a teclado cuando Chrome indicó pestaña oculta.

La repetición conservada completó ambos recorridos, pérdida de respuesta, conflicto, referencia reservada, navegación de cadena y actividad. Se comprobaron anchos 1440/768/375 sin desbordamiento global y controles según perfil. La navegación con ratón se comprobó al volver a estar visible la pestaña. Se conservan los ensayos corregidos, el aviso externo del gestor de contraseñas y las capturas reales.

Como alternativa, configurar COMPRAS_CDP_URL del Chrome autorizado, mantener una única pestaña propia en el origen de pruebas y ejecutar npm run test:ui. Este ejecutor incorpora los pasos de rectificación y crea rutas independientes dentro de la ejecución. Su variante CDP completa no se ejecutó. No abre otro navegador ni cierra el compartido; termina únicamente su proceso para desconectar.
