# Compras, recepciones y conciliación

- Trabajar únicamente en esta raíz y en los recursos locales propios identificados en `.local`.
- No ejecutar staging, commit ni push; dejar los cambios preparados para revisión. No crear remotos ni publicar servicios.
- API: `apps/api/src`. Interfaz: `apps/web/src`. SQL: `db/migrations`. Pruebas: `tests`. Herramientas locales: `scripts`. Documentación: `docs`.
- Comandos: `npm ci`, `npm run db:setup`, `npm run db:start`, `npm run db:stop`, `npm run db:migrate`, `npm run seed`, `npm run typecheck`, `npm run build`, `npm run evidence`.
- En Windows, detener únicamente las APIs propias y el PostgreSQL propio antes de `npm ci`. Conservar `.local/pgdata`, configuración e identidades. No detener servicios globales ni recursos ajenos.
- PostgreSQL real. Verificar base, propietario, rol, host, puerto, marcador y propósito antes de pruebas o migraciones. Desarrollo: `compras_dev`; pruebas: `compras_test`; propietario: `compras_owner`; ejecución: `compras_runtime`; esquema: `compras`; marcador: `compras-recepciones-conciliacion`.
- No borrar bases ni datos para repetir pruebas. No modificar migraciones aplicadas: verificar sus huellas y añadir otra migración. El seed es aditivo y no sustituye ni reactiva cuentas.
- Guardar contraseñas, conexiones, sesiones y configuración operativa únicamente en recursos locales ignorados. No mostrarlos en evidencias ni documentación.
- Autorizar en servidor antes de replay. Bloquear clave por actor/operación y después cabecera de pedido. Releer sesión después de esperar y antes del commit. Recalcular acumulados bajo el bloqueo.
- Una transacción utiliza un solo cliente PostgreSQL. Documento, líneas, auditoría y resultado idempotente se confirman juntos. Conservar originales, referencias únicas y eventos inmutables. No deshabilitar restricciones.
- Validar cantidades y precios como cadenas decimales antes de escribir. No calcular importes con Number ni parseFloat. EUR, cantidad NUMERIC(12,3), precio NUMERIC(14,4), importes NUMERIC(24,2); redondeo por línea con empate alejándose de cero.
- No ampliar permisos de Administración a funciones de Compras o Recepción. No usar selección de rol como autenticación. No incorporar una ruta pública de inyección de fallos.
- En navegador compartido, identificar primero la pestaña autorizada del proyecto. No cerrar navegadores ni contextos compartidos. Cerrar solo la pestaña de prueba propia y desconectar solo el ejecutor propio.
- Registrar por separado comprobaciones ejecutadas y pendientes. Cada ejecución conserva una ruta nueva, incluidos ensayos fallidos corregidos.
- Usa nombres del dominio en archivos, pantallas y ejemplos. Documenta funcionalidades, configuración, decisiones, comprobaciones y limitaciones, sin relatos de coordinación ni firmas automáticas.

- Decisiones de precio por línea de factura: solo Administración escribe; los tres perfiles leen. Motivo recortado de 1 a 1000 caracteres. Aceptar no modifica documentos, acuerdos, precios, importes ni pendientes.
- Mantener separados versión de decisión y revisión del sustento por línea de pedido. Recepciones/facturas y futuras rectificaciones usan recordSupportChange bajo la misma cabecera y transacción; solo las líneas afectadas cambian. Los replays no cambian revisiones.
- Comparar las dos versiones esperadas después de bloquear. Decisión, fotografía del servidor, evento y resultado idempotente se confirman juntos. Distinguir resultado original de consulta vigente; ante 409 conservar intento y pedir nueva decisión explícita.
- Conservar inmutables support_changes y price_decision_actions. Reapertura y revisión añaden actuaciones, con actor, instante y motivo, sin reescribir fotografías anteriores.
- Compatibilidad de migraciones históricas limitada a las dos huellas acreditadas de 001 y de 002; conservar los valores persistidos. Rechazar cualquier otro SQL. Nuevas migraciones UTF-8 sin BOM y LF, con eol=lf en Git. No regenerar inventarios ni recibos históricos.

- Documento activo: ausencia de anulación en active_documents. Aplicar esa regla a validaciones, saldos, acumulados económicos y fotografías actuales. Mostrar históricos con sus importes originales sin sumarlos a los activos.
- Anulación íntegra, única e irreversible, motivo recortado de 1 a 1000 caracteres. Conservar originales y reserva de referencia; sin cantidades negativas ni reactivación.
- Solo Recepción rectifica recepciones y solo Administración rectifica facturas ficticias. Compras consulta. Autorizar ambas acciones antes de cualquier replay.
- Sustituto de documento ya anulado, mismo pedido/proveedor/tipo, referencia nueva, máximo un sustituto directo y cadena sin ciclos. No heredar decisiones de precio. Mantener los dos pasos separados y visible el estado intermedio.
- Comparar versión documental y revisión operativa del pedido bajo la cabecera bloqueada. Anulación/sustituto, cambios de sustento, vínculo, evento y resultado idempotente se confirman juntos. Compartir el identificador de operación.
- Factura anulada: historial consultable sin efecto operativo ni nuevas aceptaciones/reaperturas. Registrar anulación y sustituto en recordSupportChange solo para sus líneas; replays y rechazos no incrementan revisiones.
- Conservar inmutables document_annulments y document_substitutions. No modificar migraciones 001–005 aplicadas. Verificar conservación con node scripts/check-rectifications-migration.mjs y compatibilidad con node scripts/check-migrations.mjs.
- Cancelación y cierre son transiciones terminales. Distinguir las transiciones terminales del cierre de versión; el alcance local de V1 está completado y aceptado.

- Estados funcionales desde order_states: borrador, confirmado, cancelado y cerrado. orders conserva el acuerdo original; no permitir UPDATE de confirmados para cambiar estados. order_transitions es inmutable y único por pedido.
- Solo Compras cancela y cierra. Cancelar exige motivo recortado de 1 a 1000 caracteres y ausencia de documentos activos; cerrar exige confirmación explícita, cantidades exactas y precios coincidentes o aceptaciones vigentes por cada factura activa.
- Cancelado y Cerrado son terminales. Rechazar nuevas ediciones, confirmaciones, altas, anulaciones, sustituciones, aceptaciones, reaperturas y transiciones. Autorizar y resolver replay antes de rechazar una nueva operación terminal.
- Comparar la revisión de ciclo bajo cabecera; incluye estado/versión, sustento, decisiones y transición. Mantener orderRevision con su significado documental. Actuación, fotografía, auditoría y resultado idempotente se confirman juntos.
- Conservar privados borradores y cancelaciones desde borrador. Pedidos que llegaron a confirmarse siguen visibles a los tres perfiles. Autorizar en SQL antes de recuentos, filtros y paginación.
- Listado paginado de servidor con orden estable; conservar filtro/página al volver y descartar respuestas tardías de filtros o cuentas anteriores. No volver al recorte silencioso en 200 ni filtrar solo los registros cargados.
- Mantener la instancia del panel de ciclo y el intento al consultar un estado terminal para recuperar respuestas perdidas sin reactivar pedidos. Documentos anulados terminales son históricos, sin sustitución ejecutable.
- Conservar migraciones 001–006 aplicadas. Verificar conservación con node scripts/check-order-lifecycle-migration.mjs y compatibilidad histórica sin ampliar excepciones.
- V1 cerrada en su alcance local, con aceptación funcional contrastada sobre e06c7a8152e034574da28e945de99cc422bff13d. Conservar matriz y evidencias; distinguir los cambios locales posteriores, su publicación manual y cualquier despliegue externo.

- Catálogo: solo Compras cambia nombre de proveedor, descripción o actividad. Pertenencia/código/unidad son estables; no eliminar ni liberar códigos inactivos. Disponibilidad exige proveedor y referencia activos sin propagar marcas propias.
- Mantenimiento con versión esperada, catálogo/historial/evento/recibo en un cliente y transacción; autorizar antes de replay. Historial inmutable y permisos UPDATE por columnas, sin DELETE/TRUNCATE.
- Borradores guardan versiones en draft_catalogue independientemente de orders.version. Confirmar exige comparar actividad y versiones actuales bajo bloqueos. Consulta y nueva decisión son explícitas; no modificar acuerdos confirmados ni invalidar su sustento por mantenimiento del catálogo.
- Bloqueos: clave, cabecera de pedido si procede, proveedor, referencias ordenadas. Mantenimiento no espera cabeceras; referencia toma proveedor antes de su fila. No sustituir PostgreSQL por bloqueos en memoria.
- order_work comparte preparación del cierre con listado, detalle y trigger. Filtros y opciones parten de pedidos autorizados antes de recuentos y páginas; solo documentos activos y confirmados operativos para trabajo pendiente.
- Conservar migraciones 001–008 aplicadas. Verificar node scripts/check-catalogue-migration.mjs y compatibilidad histórica. La corrección de 008 no reescribe 007. Seed aditivo sin tocar catálogo mantenido.
- Mantener las 142 pruebas y evidencias independientes. El recorrido de teclado visible quedó comprobado; en comprobaciones futuras distinguir DOM, capturas y teclas, y registrar cualquier punto que no pueda verificarse.

- Recuperación local: scripts/recovery*.mjs y verify-recovery.mjs. Respaldos, configuraciones, credenciales e instantáneas completas solo en .local ignorado. No añadir endpoints públicos ni mostrar conexiones/contraseñas/cookies.
- Conservar el origen. Destinos nuevos y vacíos, PGDATA/identificador propios, marcador de ensayo y propósito verificados. Clústeres secuenciales en loopback 55473; sin --clean, borrados, reinicializaciones o disparadores deshabilitados.
- Respaldar ambas bases con pg_dump custom y snapshot exportado por base, sin escrituras/pruebas durante la captura. Marcar completo solo tras éxito de herramientas, tamaño/SHA-256 y lectura del índice. No borrar archivos parciales ni evidencias de intentos corregidos.
- Excluir solo filas de sessions; preservar su esquema, cuentas/hashes/estados y rechazar cookies antiguas tras restaurar. Nuevas credenciales de roles de destino, sin copiar ciegamente conexiones del origen.
- Comparar todas las tablas de negocio, secuencias, estructura y permisos antes de nuevas operaciones. Repetir migraciones/seed sin reactivar catálogo o cuentas; comprobar replay y reinicio del destino. Mantener separado el ensayo de instalación limpia.
- Copiar fuentes candidatas por bytes, incluidos cambios sin commit; sin node_modules, dist, .local ni configuración previa. Limpiar variables privadas heredadas en hijos. Metadata Git de prueba sin índice/remotos/hooks, sin staging ni commits.
- Mantener las 142 pruebas de regresión; ejecutar la batería sobre instalación independiente y conservar pruebas de recuperación separadas. Un argv real alimenta testCommand. No repetir baterías correctas por cambios exclusivamente documentales o de recopilación.
- recovery-serve conserva un registro de PID/ejecutable/comando/creación y verifica identidad de clúster antes de parar. Cerrar solo auxiliares propias identificadas por URL/título y eliminar únicamente archivos efímeros propios de acceso.
- Windows SendInput solo sobre la única ventana Chrome propia acreditada. No confundir preparación DOM/clics/capturas con teclas nativas. Conservar evidencia de foco, visibilidad, validación y cancelación; si la identidad/foco no puede comprobarse, registrar el punto pendiente.

- cleanEnv usa una lista explícita de variables del sistema permitidas, sin dependencias de nombres de otras aplicaciones. No heredar configuración privada o ajena; añadir solo la configuración explícita de cada herramienta. Conservar las comprobaciones unitarias y de proceso hijo.
- El cierre local no autoriza eliminar bases, respaldos, configuraciones ni instalaciones de ensayo. No repetir baterías correctas por cambios editoriales; aplicar comprobaciones acotadas al riesgo de cada mantenimiento.
