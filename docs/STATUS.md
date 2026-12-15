# Estado técnico

## Base publicada y cambios locales

Raíz comprobada: `C:/Users/kaosk/source/repos/compras-recepciones-conciliacion`. Rama `main`, HEAD `43e92922fccb1aa46a1cfb63fa4a9b824921d7b7`, remoto `origin` en https://github.com/AlexC-0/compras-recepciones-conciliacion.git. La consulta de main remoto devolvió ese mismo commit el 15 de diciembre de 2026. El árbol estaba limpio al comenzar, sin commits posteriores al candidato indicado.

Cancelación, cierre y paginación permanecen como cambios locales sin staging, commit ni push. Los recibos históricos de estados anteriores a la publicación y de las ampliaciones previas se conservan. La comprobación remota actual comprende Git; no es una auditoría de opciones administrativas.

## Implementado

Se conservan acceso real, tres perfiles, catálogo, borradores, confirmación inmutable, documentos parciales, conciliación, decisiones justificadas, anulaciones y sustitutos. Compras añade cancelación justificada de borradores y confirmados sin documentos activos, y cierre explícito de confirmados con cantidades exactas y precios coincidentes o aceptados con sustento vigente.

Cancelado y Cerrado son terminales. Las nuevas operaciones de edición, confirmación, documentación, rectificación y decisión quedan rechazadas bajo la misma cabecera bloqueada. Los replays autorizados recuperan su resultado original sin repetir efectos. Los documentos e historiales permanecen consultables; un documento anulado de un pedido terminal ya no se presenta como sustitución pendiente ejecutable.

El acuerdo original no cambia: order_transitions añade una actuación terminal inmutable y order_states proyecta el estado funcional. orders conserva estado de acuerdo, versión, proveedor, moneda, líneas e importe. La confirmación previa determina la visibilidad: borradores cancelados privados de Compras; pedidos confirmados alguna vez visibles a los tres perfiles.

El servidor calcula criterios y fotografía. La revisión de ciclo incorpora versión/estado, cambios de sustento, actuaciones de precio y transición terminal. Un cambio exclusivamente en decisiones invalida una preparación anterior sin alterar orderRevision. El cierre conserva documentos activos, cantidades por línea, revisiones y decisiones vigentes. No exige igualar el total facturado al acordado si hay diferencias aceptadas, ni inventar un motivo cuando los precios coinciden.

El listado usa filtro de estado y paginación explícita de servidor, con orden estable por número e identificador descendentes. La autorización precede a recuentos y páginas. Volver desde detalle conserva filtro y página; si deja de existir la página, se ajusta al último resultado disponible. Las respuestas tardías de filtros o cuentas anteriores se descartan.

## Comprobaciones ejecutadas

| Comando o comprobación                                    | Resultado                                                                                                                                                                    |
| --------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Herramientas y recursos                                   | Node 24.13.0, npm 11.6.2; puertos propios 55473/3193/3194 sin escuchas al comenzar                                                                                           |
| npm run db:start                                          | Clúster propio, identidades y datos conservados                                                                                                                              |
| node scripts/check-migrations.mjs                         | Compatibilidad histórica conservada, rechazo de SQL alterado y reejecución sin pérdida                                                                                       |
| node scripts/check-order-lifecycle-migration.mjs          | 006 aditiva aplicada sobre ambas bases; conservación de las 16 tablas previas salvo nuevo recibo de migración; dos reejecuciones                                             |
| npm run evidence                                          | Regresión inicial 85/85; batería completa posterior 117/117                                                                                                                  |
| node --test --test-concurrency=1 tests/order-lifecycle.ts | 32/32 tras corregir el generador de borradores                                                                                                                               |
| npm run build                                             | Tipos y compilación correctos, incluida la conservación del panel durante el cambio terminal                                                                                 |
| node --check scripts/ui-test.mjs                          | Ejecutor CDP ampliado, sintaxis correcta; ejecución completa pendiente                                                                                                       |
| node --check tests/order-lifecycle-ui.mjs                 | Pasos reutilizables correctos sintácticamente y ejecutados mediante extensión                                                                                                |
| Navegador real                                            | Cancelar borrador y confirmado, rechazar activos, cancelar con historia anulada, cerrar con aceptación vigente, conflicto por decisiones y recuperación de respuesta perdida |
| Listado y presentación                                    | Página 2, vuelta con filtro/página conservados y localización mediante Cerrado; detalle a 1440/768/375 sin desbordamiento global                                             |
| Conservación final                                        | Dos reejecuciones sin cambios en las 17 tablas de ambas bases                                                                                                                |

No se reinstalaron dependencias ni se cambiaron versiones. Las pruebas verifican compras_dev/compras_test, compras_owner/compras_runtime, host, puerto, esquema, marcador y propósito. No se vacían bases ni se sustituyen o reactivan cuentas. Los datos añadidos son ficticios.

Las pruebas nuevas cubren estados, motivos, permisos HTTP, privacidad por origen, sesión ausente/expirada/revocada, origen y CSRF, cantidades exactas, precios aceptados y efecto monetario cero, aceptación reabierta/obsoleta, exclusión de facturas anuladas, fotografía, conservación, todas las escrituras terminales, replay, precondiciones y cambios solo de decisiones. Incluyen carreras, fallo antes de commit, revocación durante espera, restricciones SQL, historial inmutable, filtros y conservación.

Las carreras de cancelación y cierre duplicados producen 201/409. Cancelación frente a documento no deja cancelado con activos; cierre frente a anulación o reapertura termina coherente o en conflicto. La prueba de paginación crea 205 pedidos ficticios confirmados y comprueba acceso en la página 11, sin depender del volumen anterior. Esto acredita navegación, no capacidad productiva.

## Evidencias y correcciones

- `docs/evidence/migration-compatibility-2026-12-15T12-54-10.632Z-afb775ed`: comprobación previa.
- `docs/evidence/order-lifecycle-migration-2026-12-15T12-56-30.289Z-22457013`: aplicación conservadora sobre datos existentes.
- `docs/evidence/integration-2026-12-15T13-00-24.620Z-53e61910`: regresión 85/85.
- `docs/evidence/order-lifecycle-attempt-2026-12-15T13-07-17.970Z-1ff4877d`: ensayo fallido conservado.
- `docs/evidence/order-lifecycle-tests-2026-12-15T13-09-03.232Z-2cd190b2`: 32/32 nuevas.
- `docs/evidence/integration-2026-12-15T13-09-04.421Z-6380e097`: 117/117 completas.
- `docs/evidence/order-lifecycle-ui-2026-12-15T13-13-04.371Z-6c8f3a90`: recorridos, fotografías, capturas y ensayos corregidos.
- `docs/evidence/order-lifecycle-migration-2026-12-15T13-40-52.372Z-fcfa1d20` y `docs/evidence/migration-compatibility-2026-12-15T13-40-57.847Z-925fe05b`: conservación final.

El generador nuevo intentaba consultar borradores con Administración y recibió correctamente 404. Se ajustó a Compras; no se relajó la privacidad. Antes de ejecutar se corrigieron anotaciones de tipos en las pruebas.

La primera cancelación de borrador se confirmó, pero su panel cambiaba de ubicación. Se mantuvo una instancia estable, incluida la recuperación de intentos al consultar un estado terminal. También se corrigieron esperas por pedido, respuesta del listado y fin del registro. Los borradores ficticios ya cancelados se conservaron y se usaron datos nuevos.

Chrome 158 informó pestaña oculta: algunas activaciones físicas y esperas de animación no progresaban. El recorrido final activó controles DOM nativos, manteniendo validación de formularios, permisos, CSRF y CSP, y utilizó sondeo temporal para las esperas. No se declara completado el recorrido físico de teclado: Tab no avanzó en esa sesión oculta. La comprobación responsive sí se ejecutó sobre el detalle real.

La autenticación de pruebas utilizó configuración local ignorada, sin contraseñas en salidas. Solo se actuó sobre la pestaña auxiliar del origen de pruebas; se cerró sesión y esa pestaña. No se cerraron ventanas o contextos compartidos. La consola conserva 401 anónimos, 404 de privacidad y 409 previstos, sin excepciones de aplicación.

## Revisión editorial y límites

Revisadas fuentes afectadas, migración, instrucciones, documentación, pruebas, herramientas y nuevas evidencias. Nombres funcionales, sin etiquetas privadas, conversaciones copiadas ni atribuciones automáticas. Créditos, autores, migraciones 001–005 y recibos históricos conservados. Configuración, credenciales e instantáneas con usuarios/sesiones permanecen solo en .local ignorado.

El ejecutor completo CDP está ampliado y comprobado sintácticamente, pero no se ejecutó. No se repitió instalación limpia ni auditoría de dependencias, ni se hizo auditoría exhaustiva de accesibilidad, interacción física de teclado, rendimiento, capacidad productiva o despliegue. Los intentos del navegador no sobreviven al cierre de la pantalla; las operaciones y resultados confirmados persisten en PostgreSQL. Las migraciones nuevas son aditivas y no tienen reversión destructiva.

Cerrar un pedido no cierra la V1 del proyecto. Permanecen mantenimiento operativo, navegación restante y comprobaciones de respaldo, restauración, persistencia e instalación limpia. No hay administración de cuentas en pantalla, informes, pagos ni contabilidad.
