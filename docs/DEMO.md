# Demostración del ciclo del pedido

Arrancar con npm run db:start, npm run db:migrate, npm run build y npm start; abrir http://127.0.0.1:3193. Consultar las credenciales de .local/config.json sin copiarlas a documentación. Usar proveedor, referencias y documentos ficticios nuevos.

## Cancelación

1. Con Compras, crear proveedor y referencia con unidad unidad. Crear un borrador de 10 unidades a 12.5000 EUR, total 125,00 EUR.
2. En Ciclo del pedido, preparar cancelación, introducir motivo y marcar la confirmación terminal. Confirmar. Se conservan acuerdo y líneas. Solo Compras puede consultar este borrador cancelado.
3. Crear y confirmar otro pedido sin documentos. Cancelarlo de la misma forma. Los tres perfiles pueden consultar su estado e historial porque llegó a confirmarse.
4. Confirmar otro pedido, registrar recepción de una unidad con Recepción y factura ficticia de una unidad con Administración.
5. Con Compras, intentar cancelar: se rechaza por documentos activos sin alterar nada.
6. Con cada perfil correspondiente, anular íntegramente sus documentos con motivo. Compras puede ahora cancelar el pedido. Los documentos, referencias y actuaciones permanecen históricos; los anulados sin sustituto ya no muestran una tarea ejecutable.

Cancelar termina el pedido. Anular rectifica un documento y cambia sus saldos. Ninguna operación representa una devolución física ni libera referencias.

## Cierre explícito

1. Confirmar otro pedido de 10 unidades a 12.5000 EUR.
2. Recibir 6 unidades. Registrar factura ficticia de 4 al precio acordado y otra de 2 a 13.0000. Aceptar justificadamente la diferencia de 1,00 EUR desde Administración.
3. Con Compras, consultar Ciclo del pedido e intentar cerrar: faltan cantidades. El servidor rechaza la operación.
4. Recibir las 4 restantes y registrar factura ficticia de 4 al precio acordado. Hay 10 recibidas y 10 facturadas, pero la aceptación anterior requiere revisión por el nuevo sustento.
5. Intentar cerrar otra vez: se rechaza por aceptación no vigente.
6. Con Administración, revisar los documentos y aceptar de nuevo con motivo. El pedido muestra Preparado para cerrar; continúa Confirmado.
7. Con Compras, preparar cierre, revisar cantidades y diferencias y marcar la confirmación explícita. Cerrar.
8. Consultar Cerrado, actor, fecha, operación y fotografía. Las cantidades son exactas; los documentos activos y decisiones vigentes que respaldaron el cierre quedan identificados.
9. El total facturado es 126,00 EUR frente a 125,00 acordados. El cierre admite esa diferencia válidamente aceptada y conserva el precio facturado de 13.0000; no lo presenta como corregido.
10. Consultarlo desde los tres perfiles. No deben aparecer nuevas recepciones, facturas, rectificaciones ni decisiones de precio. La API también las rechaza.
11. Volver al listado, filtrar Cerrado y localizarlo. En Confirmado, avanzar a otra página, abrir un pedido y volver: se conservan filtro y página.

Una diferencia exacta con efecto monetario 0,00 EUR también necesita aceptación si el precio unitario difiere. Las facturas anuladas no bloquean la conciliación activa. No hay cierre automático ni se exige inventar un motivo de discrepancia cuando los precios coinciden.

## Cambio de decisiones y respuesta perdida

Preparar el cierre sin enviarlo. En otra sesión autorizada de Administración, reabrir y aceptar de nuevo la diferencia. Los documentos y orderRevision no cambian, pero la revisión del ciclo sí. La preparación anterior devuelve 409 incluso si el pedido vuelve a estar listo. Consultar el ciclo conserva el intento; preparar una nueva operación es explícito.

tests/lifecycle-decisions-request.mjs permite reproducir esa actuación sobre un pedido ficticio concreto de compras_test ya preparado para cerrar. Usa una sesión HTTP propia, verifica la identidad, no imprime credenciales y cierra su sesión al terminar.

El recorrido de navegador interrumpió deliberadamente la respuesta después de confirmar el cierre. Tras consultar el estado terminal se recuperó el intento con la misma clave y cuerpo: un solo cierre, evento y fotografía. Un replay recupera la operación original; no reactiva el pedido ni sustituye la consulta actual.

## Listado paginado

El filtro se aplica en servidor a todos los registros autorizados. Cada página indica número, total de páginas y recuento. Página anterior, Página siguiente e Ir a página permiten navegar; no hay recorte silencioso en 200.

GET /api/orders acepta status=all|draft|confirmed|cancelled|closed, page positivo y pageSize entre 1 y 50, por defecto 20. Devuelve items, total, page, pageSize, totalPages y status. Los borradores y cancelaciones desde borrador se excluyen antes de contar para Recepción y Administración. El orden es número e identificador descendentes.

## Comprobaciones reproducibles y límites

npm run evidence ejecuta 117 pruebas contra PostgreSQL real, incluidas las 85 anteriores. node scripts/check-order-lifecycle-migration.mjs comprueba conservación y dos reejecuciones sin crear transiciones retroactivas. No se borran datos.

node scripts/ui-server.mjs sirve la compilación en http://127.0.0.1:3194 contra compras_test. Identificar la pestaña propia del Chrome existente antes de actuar. tests/order-lifecycle-ui.mjs contiene los pasos funcionales, y tests/price-decisions-ui.mjs la preparación y aceptación reutilizadas.

El recorrido mediante extensión completó cancelaciones, bloqueos, cierre, historial, privacidad, filtro, segunda página y retorno. Chrome mantuvo la pestaña oculta; se activaron controles DOM nativos y se conservaron validaciones. El detalle se comprobó a 1440/768/375 sin desbordamiento. El recorrido físico de teclado y una auditoría exhaustiva de accesibilidad siguen pendientes.

La variante completa npm run test:ui exige COMPRAS_CDP_URL del Chrome autorizado. Está ampliada y comprobada sintácticamente, pero no se ejecutó. No abre un navegador alternativo ni cierra el compartido. Al terminar el recorrido mediante extensión se cerró sesión y únicamente la pestaña auxiliar propia.
