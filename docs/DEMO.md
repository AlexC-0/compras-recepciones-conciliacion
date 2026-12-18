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

npm run evidence ejecuta 142 pruebas contra PostgreSQL real, incluidas las 117 anteriores. node scripts/check-order-lifecycle-migration.mjs comprueba conservación y dos reejecuciones sin crear transiciones retroactivas. No se borran datos.

node scripts/ui-server.mjs sirve la compilación en http://127.0.0.1:3194 contra compras_test. Identificar la pestaña propia del Chrome existente antes de actuar. tests/order-lifecycle-ui.mjs contiene los pasos funcionales, y tests/price-decisions-ui.mjs la preparación y aceptación reutilizadas.

El recorrido mediante extensión completó cancelaciones, bloqueos, cierre, historial, privacidad, filtro, segunda página y retorno. Chrome mantuvo la pestaña oculta; se activaron controles DOM nativos y se conservaron validaciones. El detalle se comprobó a 1440/768/375 sin desbordamiento. En aquella ejecución quedó pendiente el recorrido físico de teclado; se completó el 18 de diciembre mediante Windows SendInput. La auditoría exhaustiva de accesibilidad no se declara realizada.

La variante completa npm run test:ui exige COMPRAS_CDP_URL del Chrome autorizado. Está ampliada y comprobada sintácticamente, pero no se ejecutó. No abre un navegador alternativo ni cierra el compartido. Al terminar el recorrido mediante extensión se cerró sesión y únicamente la pestaña auxiliar propia.

## Demostración del catálogo y filtros

1. En Compras, crear Suministros de taller con dos referencias ficticias y preparar dos pedidos de 10 unidades a 12,5000 EUR; confirmar uno.
2. En Mantenimiento del catálogo, buscar el proveedor, consultar su ficha y cambiar el nombre. Consultar la referencia y cambiar su descripción. Revisar historial con anterior/posterior, actor e instante.
3. Abrir el confirmado: su nombre, descripción, unidad, cantidad y precio siguen siendo los originales. Abrir el borrador e intentar confirmar: conflicto por catálogo cambiado, aunque la versión del pedido no haya variado.
4. Comparar la fotografía guardada, Consultar valores actuales del catálogo, revisar y Guardar borrador. Descartar el intento de confirmación obsoleto tras consultar y preparar la confirmación de la nueva versión.
5. Desactivar una referencia. Comprobar actividad propia y disponibilidad efectiva; el selector de Nuevo pedido la excluye. La batería HTTP comprueba también el rechazo directo de la API y la reserva del código.
6. Desactivar el proveedor, consultar los bloqueos en borradores y mantener consultables/cancelables los afectados. Con Recepción o Administración continuar documentos del pedido confirmado: la referencia inactiva no impide cumplir el acuerdo.
7. Reactivar el proveedor mediante una nueva decisión explícita. La referencia desactivada expresamente permanece inactiva y conserva el identificador e historial.
8. En Pedidos, combinar proveedor, nombre/número, estado y situación. Consultar recepción/facturación parcial, factura anticipada, diferencia pendiente, aceptación reabierta/obsoleta y preparación de cierre. Cancelados/cerrados no aparecen como trabajo pendiente.
9. Abrir detalle y volver: se conservan filtros y página. Página siguiente e Ir a página permiten localizar otros resultados; una página vaciada se ajusta. Probar también el estado vacío con filtros incompatibles.
10. Una respuesta perdida mantiene el intento. Consultar estado vigente y reenviar la misma operación recupera el resultado original sin duplicar historia; adoptar otros datos exige una nueva decisión y descartar expresamente el intento anterior.

node scripts/check-catalogue-migration.mjs verifica identidades, conservación y dos reejecuciones. La instantánea completa con usuarios/sesiones queda solo en .local ignorado; la evidencia pública contiene recuentos/huellas. npm run evidence ejecuta las 142 pruebas.

tests/catalogue-ui.mjs contiene pasos reproducibles sobre la pestaña propia ya autenticada; recibe datos de setup para conservar contexto al cambiar de perfil. npm run test:catalogue-ui necesita COMPRAS_CDP_URL del Chrome autorizado y la única pestaña propia en http://127.0.0.1:3194. Usa credenciales ficticias de configuración local en memoria, no abre otro navegador ni cierra el compartido. Este ejecutor CDP completo está comprobado sintácticamente y pendiente de ejecución; los pasos equivalentes sí se ejecutaron mediante la conexión disponible.

Los recorridos del 17 de diciembre utilizaron controles DOM en Chrome 158 y fotografías a 1440/375. Incluyen revisión de borrador, actividad, historial, respuesta perdida, filtros, página 2, respuesta tardía y continuidad de documentos con referencia inactiva para ambos perfiles. La pestaña estaba oculta y Windows no identificó una ventana con el título del proyecto: quedan pendientes Tab/Enter, foco/error y el panel de cancelación/cierre con teclado físico visible. No se atribuye esa comprobación a las activaciones DOM.

## Recuperación y teclado comprobados

La guía RECOVERY.md ejecuta respaldo/restauración e instalación limpia, con referencias a manifiestos y comprobaciones. El recorrido añadió ocho casos representativos privados y conservó sus identificadores, cantidades, fotografías, vínculos y recibos después de reiniciar y recuperar. La instalación independiente usa sus propios datos nuevos, no el respaldo del origen.

En cada instalación: acceder como Compras, localizar el pedido parcial mediante filtros, abrir documentos y actividad, volver conservando contexto, consultar la cadena de sustitución y revisar Cerrado/Cancelado. Crear otro borrador con una referencia disponible, corregir una cantidad negativa, guardar y confirmar. El importe comprobado de 2,250 por 12,3456 es 27,78 EUR. tests/recovery-ui.mjs conserva los pasos DOM sobre la pestaña autorizada; los datos concretos permanecen en la referencia privada del ensayo.

El recorrido visible de teclado utilizó scripts/recovery-keyboard.ps1, que envía Windows SendInput únicamente a la ventana propia verificada. Se alcanzaron búsqueda/situación con Tab y teclas, se abrió y volvió del detalle con Enter, se revisó un error real, se consultó/descartó expresamente el intento, se corrigió/guardó/confirmó y se completó cancelación con motivo y casilla. Las pulsaciones registradas fueron confiables con visibilidad y foco reales. La preparación de datos y un clic nativo de recuperación del foco no se presentan como teclas.

Solo se cerraron las auxiliares propias tras cerrar sesión. APIs y clústeres de ensayo quedaron detenidos; configuración y respaldos permanecen privados. ACCEPTANCE.md contiene la matriz vigente. El alcance local de V1 está aceptado sobre e06c7a8152e034574da28e945de99cc422bff13d. La publicación manual de la corrección final es independiente del cierre local y no implica despliegue.
