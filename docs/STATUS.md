# Estado técnico

## Estado de Git contrastado

Raíz comprobada: `C:/Users/kaosk/source/repos/compras-recepciones-conciliacion`. Rama `main`, HEAD `dceb08d096e78028a2b7ac3262bc6090f9d5fe59`, remoto `origin` en https://github.com/AlexC-0/compras-recepciones-conciliacion.git. La consulta de `refs/heads/main` al remoto devolvió ese mismo commit el 11 de diciembre de 2026. Los metadatos consultados identifican el repositorio como público. No se cambió su configuración.

Al comenzar, el árbol estaba limpio y no había commits posteriores al candidato indicado. Las fuentes y evidencias nuevas permanecen como cambios locales sin staging, commit ni push. Los recibos históricos que acreditaban cero commits y ausencia de remoto corresponden al estado previo a la publicación: se conservan sin reescribirlos.

## Implementado

Acceso real, tres perfiles independientes, proveedores y referencias, borradores con versión, confirmación inmutable, recepciones y facturas parciales, consulta de documentos y actividad y conciliación por línea. Se conservan exactitud decimal, referencias únicas, idempotencia persistente, bloqueos de cabecera y rollback atómico.

Administración acepta y reabre diferencias por línea concreta de factura con motivo obligatorio de 1 a 1000 caracteres recortados. Los tres perfiles consultan estados, origen, actor, instante, motivo e historial inmutable. Una diferencia de precio sigue siendo justificable si su efecto monetario es cero. Aceptar no cambia documentos, acuerdo, importes ni pendientes.

La fotografía histórica se calcula en servidor. La versión de decisión y la revisión del sustento se comparan por separado. Recepciones y facturas cambian solo el sustento de sus líneas; la aceptación anterior pasa a requerir revisión. Un replay no incrementa revisiones y devuelve el resultado original, separado de la consulta del estado actual. La actividad incorpora las nuevas actuaciones sin perder eventos anteriores.

## Comprobaciones ejecutadas

| Comando o comprobación               | Resultado                                                                                                                         |
| ------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------- |
| Herramientas y recursos              | Windows 10 Home x64 10.0.19045; Node 24.13.0; npm 11.6.2; Git 2.56.1; recursos propios en loopback                                |
| db:start y db:migrate                | Identidades de compras_dev/compras_test, compras_owner, compras_runtime y marcador verificadas; migraciones aditivas aplicadas    |
| node scripts/check-migrations.mjs    | Variantes históricas acreditadas aceptadas, SQL alterado rechazado; dos reejecuciones sin cambios en las 14 tablas de ambas bases |
| npm run evidence                     | 52/52: 27 anteriores, 23 de decisiones y 2 de huellas; batería final repetida correctamente                                       |
| npm run build                        | Tipos y compilación correctos tras los últimos cambios funcionales                                                                |
| node --check scripts/ui-test.mjs     | Sintaxis del ejecutor CDP correcta; ejecución CDP pendiente                                                                       |
| Chrome conectado por extensión       | Aceptar, consultar con tres perfiles, invalidar por nueva recepción, revisar, reabrir y justificar efecto cero                    |
| Conflicto y recuperación en interfaz | 409 conservó borrador; preparación explícita posterior; dos reintentos con la misma clave añadieron una sola actuación            |
| Presentación                         | 1440, 768 y 375 sin desbordamiento global; pendientes e historial visibles; controles de consulta recorridos por teclado          |

No fue necesario reinstalar dependencias ni cambiar versiones. Las comprobaciones anteriores de instalación, auditoría de paquetes y arranque local se conservan como históricas; no se presentan como repetidas ahora.

Las pruebas reales cubren permisos HTTP, sesión ausente/expirada/revocada, CSRF, motivos y pertenencia, fotografías exactas, original inalterado, reapertura, aislamiento entre líneas, documentos rechazados y replays, versiones obsoletas, claves reutilizadas con otro cuerpo, operaciones simultáneas, decisión frente a recepción/factura, fallo antes de commit, revocación durante espera e inmutabilidad por el rol de ejecución. Las decisiones simultáneas sobre la misma base producen 201/409; si el documento se confirma después de la aceptación, esta requiere revisión.

## Migraciones y conservación

Se acreditó una incompatibilidad entre la representación local original y la publicada por Git: únicamente CRLF/LF en el salto final de 001 y 002, con BOM eliminado para su huella. La lista de compatibilidad está limitada a sus cuatro SHA-256 conocidos. Comprueba tanto el texto de entrada como la huella guardada, sin actualizar las huellas históricas ni aceptar SQL modificado. Las nuevas migraciones exigen LF y ausencia de BOM.

003 añade registros inmutables de sustento y decisiones. 004 reconstruye revisiones documentales existentes, ordenadas por fecha e identificador, sin aceptaciones retroactivas. Antes de migrar se conservaron recuentos y huellas de las doce tablas anteriores; las comprobaciones posteriores incluyen las catorce. Las instantáneas privadas permanecen en .local ignorado; las evidencias públicas contienen recuentos y SHA-256.

## Evidencias

- `docs/evidence/integration-2026-12-11T12-32-50.231Z-d8d05918`: batería final 52/52.
- `docs/evidence/integration-2026-12-11T12-14-28.553Z-8c0e4952`: primera batería completa 52/52.
- `docs/evidence/migration-compatibility-2026-12-11T12-05-24.687Z-1d503399`: compatibilidad comprobada antes de añadir las migraciones.
- `docs/evidence/migration-compatibility-2026-12-11T12-36-32.527Z-368be246`: conservación de las catorce tablas tras dos reejecuciones y comprobador portable.
- `docs/evidence/price-decisions-ui-2026-12-11T12-17-18-d0a636d0`: recorrido real, ensayo corregido y capturas.
- Evidencias anteriores de integración, interfaz, ejecución local, inventario y `ATTEMPTS.md`: conservadas.

El ensayo inicial de recuperación en navegador falló por el nombre accesible cambiante del motivo. Se añadió aria-label explícito y se repitió correctamente con una referencia nueva; se conservó el intento. Chrome 158 reflejó su presentación oscura y un aviso externo del gestor de contraseñas. La consola mostró un 401 anónimo, conflictos 409 deliberados y un script externo bloqueado por CSP; no hubo excepciones de aplicación. No se relajó CSP. Se cerró sesión y solo la pestaña auxiliar propia; no se cerraron ventanas ni contextos compartidos.

## Revisión editorial

Revisadas las fuentes afectadas de API/interfaz, nuevas migraciones, pruebas, herramientas, instrucciones, documentación y nuevas evidencias. Nombres funcionales, sin etiquetas privadas ni atribuciones automáticas en las superficies propias revisadas. Se conservaron licencias, referencias técnicas, autores y recibos históricos. El remoto se consultó mediante Git y metadatos disponibles; no se modificaron ni se auditaron exhaustivamente sus opciones administrativas.

## Pendiente y limitaciones

No se declara cerrada la V1. Siguiente recorrido: rectificación trazable mediante anulaciones y documentos sustitutos, conservando originales y utilizando el punto compartido de actualización del sustento. Después quedan cancelación sin documentos activos, cierre con cantidades completas y diferencias justificadas, mantenimiento adicional, filtros, respaldo, restauración y aceptación desde instalación limpia.

La variante CDP completa de `npm run test:ui` no se ejecutó; los pasos de decisiones sí se ejecutaron mediante extensión. No se repitió instalación limpia ni auditoría de dependencias, ni se hizo auditoría exhaustiva de accesibilidad, rendimiento, capacidad productiva o despliegue externo. Windows x64 es la única plataforma comprobada. Las migraciones aditivas no tienen reversión destructiva; cualquier corrección requiere otra migración que conserve el historial.

Los intentos del navegador no sobreviven al cierre de la pantalla; las operaciones y resultados confirmados persisten en PostgreSQL. El listado mantiene el límite de 200 pedidos y no hay administración de cuentas en pantalla.
