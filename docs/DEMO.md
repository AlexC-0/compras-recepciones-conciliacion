# Demostración funcional

Arrancar con `npm run db:start`, `npm run build` y `npm start`; abrir http://127.0.0.1:3193. Consultar las credenciales generadas en `.local/config.json` sin copiarlas a archivos versionados.

1. Acceder con Compras. En Proveedores y referencias, crear un proveedor ficticio y una referencia con unidad `unidad`. Usar nombres nuevos si se repite la demostración.
2. En Pedidos, crear un borrador del proveedor con 10 unidades a `12.5000`. Revisar el total de 125,00 EUR. Se puede guardar una edición del borrador; cada guardado incrementa la versión.
3. Confirmar expresamente. Desde ese momento no se muestran controles de edición ordinaria y la API rechaza cambios.
4. Cerrar sesión y entrar con Recepción. Abrir el pedido confirmado, registrar 6 unidades con una referencia como `Albarán ficticio de montaje` y fecha del documento. Consultar las cantidades.
5. Cerrar sesión y entrar con Administración. Registrar una factura ficticia por 4 unidades a `12.5000`, con referencia nueva y fecha. Consultar total 50,00 EUR, 4 pendientes de recibir y 2 recibidas pendientes de facturar.
6. Registrar otra factura ficticia por 2 unidades a `13.0000`. Consultar subtotal 26,00 EUR, esperado 25,00 EUR y diferencia 1,00 EUR. El precio distinto se señala por factura y línea. Siguen 4 unidades pendientes de recibir.
7. Entrar con Recepción e intentar recibir 5 adicionales. Debe aparecer un conflicto sin añadir documentos ni alterar cantidades. Consultar expresamente el estado antes de decidir otra operación.
8. Consultar Documentos y Actividad. Las dos facturas muestran que carecen de validez fiscal. No existe un botón de resolución de diferencias ni de cierre del pedido.

Los formularios usan punto decimal para introducir datos; muestran coma y la escala almacenada para consultar cantidades, precios e importes. Una respuesta perdida conserva la clave y el contenido del intento mientras la pantalla permanezca abierta. Reenviar ese contenido recupera el resultado; cambiarlo exige descartar conscientemente el intento previo después de consultar el estado. No se recuperan borradores del navegador tras cerrar la pestaña.

## Prueba de interfaz

Para pruebas, ejecutar `node scripts/ui-server.mjs`; sirve la compilación en http://127.0.0.1:3194 contra `compras_test`, tras verificar su identidad. Identificar la pestaña autorizada en Chrome y ejecutar el mismo recorrido mediante la conexión de navegador disponible. No utilizar otras ventanas ni cerrar el navegador compartido.

La comprobación conservada usó el navegador conectado mediante extensión. Incluye edición del borrador, tres perfiles, saldos intermedios, diferencias, errores, documentos, actividad, anchos 1440/768/375 y un reintento tras perder deliberadamente la respuesta después de recibirla del servidor. Se verificó que el reintento mantuvo la clave y mostró un solo proveedor.

Como alternativa para un Chrome ya disponible mediante CDP, establecer `COMPRAS_CDP_URL` únicamente con su endpoint autorizado, mantener una sola pestaña en la dirección de pruebas y ejecutar `npm run test:ui`. El ejecutor no abre otro navegador ni envía órdenes para cerrar el compartido; al terminar se desconecta su propio proceso. Esa variante no se ejecutó en la comprobación inicial porque se utilizó la conexión mediante extensión. No habilitar depuración en un navegador ajeno ni cerrar recursos para obtenerla.
