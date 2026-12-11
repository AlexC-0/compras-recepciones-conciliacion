# Demostración funcional

Arrancar con `npm run db:start`, `npm run db:migrate`, `npm run build` y `npm start`; abrir http://127.0.0.1:3193. Consultar las credenciales de `.local/config.json` sin copiarlas a archivos versionados. Usar proveedor, referencia y documentos ficticios nuevos en cada repetición, sin depender de identificadores anteriores.

1. Acceder con Compras. Crear proveedor y referencia con unidad `unidad`. Crear un borrador de 10 unidades a `12.5000`, comprobar 125,00 EUR y confirmar expresamente. El acuerdo queda inmutable.
2. Entrar con Recepción. Registrar 6 unidades con referencia documental nueva y fecha.
3. Entrar con Administración. Registrar una factura ficticia de 4 unidades a `12.5000`. Comprobar 50,00 EUR, 4 pendientes de recibir y 2 recibidas pendientes de facturar.
4. Registrar otra factura ficticia de 2 unidades a `13.0000`.
5. En Conciliación, comprobar subtotal 26,00 EUR, esperado 25,00 EUR y diferencia 1,00 EUR. Inspeccionar esa factura en Justificaciones de diferencias y abrir sus documentos de origen.
6. Volver a inspeccionarla, pulsar Preparar aceptación con datos vigentes, escribir un motivo como “Precio excepcional de suministro urgente documentado” y Aceptar diferencia. El motivo admite de 1 a 1000 caracteres tras recortar espacios.
7. Comprobar el estado aceptado, actor, fecha y motivo. Consultar la fotografía histórica. Los documentos y precios siguen iguales, la diferencia original sigue siendo 1,00 EUR y quedan 4 unidades pendientes de recibir.
8. Consultar la justificación y su historial desde Compras y Recepción: no deben aparecer controles de aceptación o reapertura.
9. Con Recepción, registrar una unidad adicional válida sobre esa misma línea. No exceder las 10 pedidas.
10. Comprobar Aceptación que requiere revisión. La pantalla identifica el nuevo albarán y compara 6 recibidas en la fotografía con 7 actuales; la fotografía anterior permanece disponible.
11. Con Administración, preparar otra aceptación con datos vigentes y un motivo nuevo tras revisar los documentos. Consultar las dos aceptaciones ordenadas y sus fotografías.
12. Preparar reapertura, escribir otro motivo y confirmar. La diferencia vuelve a pendiente y el historial conserva las dos aceptaciones y la reapertura. Siguen 3 unidades pendientes de recibir.

## Diferencia con efecto monetario cero

Con datos nuevos, confirmar otro pedido de 10 unidades a `1.0000`. Registrar una factura ficticia de una unidad a `1.0001`. Aunque esperado y facturado redondean a 1,00 EUR y la diferencia es 0,00 EUR, se muestra precio distinto. Administración puede justificarlo; la aceptación no altera sus valores.

## Conflicto y respuesta perdida

Preparar una aceptación sin enviarla. Registrar otra recepción o factura válida de esa línea desde otra operación. Al enviar la decisión antigua debe recibirse 409 sin actuación parcial. Consultar información vigente conserva las versiones y el texto del intento; preparar una nueva decisión es una acción explícita.

Una respuesta perdida conserva cuerpo y clave mientras la pantalla permanezca abierta. Reenviar ese contenido recupera el resultado original sin añadir una actuación. Después se consulta el estado actual, que puede haber cambiado por otro documento. Cambiar el contenido exige descartar conscientemente el intento o preparar otra decisión tras consultar el estado. Los borradores del navegador no sobreviven al cierre de la pantalla.

## Prueba de interfaz

Para pruebas, ejecutar `node scripts/ui-server.mjs`; sirve la compilación en http://127.0.0.1:3194 contra `compras_test`, tras verificar su identidad. Identificar primero la pestaña autorizada en Chrome. Los pasos reutilizables están en `tests/price-decisions-ui.mjs`; requieren datos ficticios nuevos y una página ya conectada al origen propio.

La comprobación real mediante extensión recorrió los doce pasos, consulta con tres perfiles, efecto cero, conflicto con borrador conservado y pérdida deliberada de una respuesta ya confirmada. Dos reintentos con la misma clave produjeron una sola actuación. Se contrastaron documentos y saldos antes y después de aceptar. Se comprobaron anchos 1440/768/375 sin desbordamiento global y navegación por teclado de los controles de consulta.

El primer ensayo de recuperación detectó un selector de motivo cuyo nombre accesible cambiaba al escribir. Se conservó su captura y se añadió una etiqueta accesible explícita; el ensayo corregido completó conflicto y reintento. Los datos del intento anterior se conservaron y se usó otra referencia documental.

Como alternativa, configurar `COMPRAS_CDP_URL` de un Chrome ya autorizado, mantener una única pestaña propia en el origen de pruebas y ejecutar `npm run test:ui`. Esta variante CDP está preparada, pero no se ejecutó. No abre un navegador nuevo ni cierra el compartido; su proceso termina para desconectar. Al concluir la comprobación mediante extensión se cerró sesión y únicamente la pestaña auxiliar propia.
