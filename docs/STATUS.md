# Estado técnico

## Base publicada y cambios locales

Raíz: C:/Users/kaosk/source/repos/compras-recepciones-conciliacion. Rama main. HEAD y main remoto comprobados el 17 de diciembre de 2026: 3417ddcf50ac14bff4f00acabd5af00c92a5c263. Origin: https://github.com/AlexC-0/compras-recepciones-conciliacion.git. Árbol limpio al inicio, sin trabajo pendiente ni commits posteriores a esa base.

El mantenimiento de catálogo, las versiones de borradores y los filtros operativos son cambios locales sin staging, commit ni push. La base publicada ya incluye cancelación, cierre y paginación. No se crearon remotos, publicaciones ni despliegues. Los recibos históricos conservan su contexto original.

## Comportamiento implementado

Compras consulta, busca, modifica nombre de proveedor o descripción de referencia y desactiva/reactiva con versión esperada e historial. Los listados de mantenimiento tienen búsqueda literal, actividad, proveedor y páginas del servidor. Identidad, código y unidad de referencia son estables; los códigos inactivos siguen reservados. La disponibilidad efectiva exige ambas marcas activas y no propaga cambios a las marcas de las referencias.

Cada modificación registra anterior/posterior, actor, instante y operación, junto a evento y recibo idempotente en una transacción. Se autorizan sesión, perfil, origen y CSRF antes de ejecutar o devolver replay. Cambios obsoletos y contenidos distintos para una misma clave producen conflicto. Los formularios conservan cuerpo, destino y clave mientras permanecen abiertos; consultar y adoptar una nueva base son acciones distintas.

Los borradores detectan cambios independientes del catálogo mediante draft_catalogue. No cambia orders.version como efecto del mantenimiento. Consultar valores actuales, revisar y guardar son necesarios antes de confirmar un borrador afectado; la desactivación bloquea nuevos pedidos y confirmaciones. Los confirmados conservan acuerdo, documentos, justificaciones, sustento y fotografías de cierre. Pueden continuar con catálogo inactivo.

Confirmación y mantenimiento coordinan bloqueos PostgreSQL: clave idempotente, cabecera del pedido cuando procede, proveedor y referencias ordenadas. Los escritores de catálogo no bloquean pedidos. Si el catálogo cambia primero, confirmar rechaza; si confirma primero, el acuerdo queda congelado y el mantenimiento posterior no lo altera.

Los tres perfiles combinan proveedor, número/nombre del acuerdo, estado y situación. Cantidades y diferencias usan documentos activos y aceptaciones vigentes. order_work comparte preparación de cierre con el detalle y el trigger real. Cancelados/cerrados se excluyen del trabajo pendiente. Autorización SQL antes de opciones, recuentos y paginación; las opciones de proveedor proceden solo de acuerdos autorizados. Se conservan contexto de retorno, orden estable, ajuste de página y descarte de respuestas tardías.

## Comprobaciones ejecutadas

| Comando o recorrido                                              | Resultado observado                                                                                                                                                    |
| ---------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Git: raíz, rama, HEAD, status y ls-remote origin refs/heads/main | Base 3417ddc coincidente y árbol inicialmente limpio                                                                                                                   |
| Node/npm y recursos locales                                      | Node 24.13.0, npm 11.6.2; puertos 55473/3193/3194 libres al inicio                                                                                                     |
| npm run db:start                                                 | Clúster propio conservado en .local/pgdata                                                                                                                             |
| node scripts/check-migrations.mjs antes del cambio               | Identidades, huellas históricas y dos reejecuciones sin cambios                                                                                                        |
| node scripts/check-catalogue-migration.mjs al añadir 007         | Filas/columnas originales conservadas; activos/versión 1, sin historia inventada; dos ejecuciones posteriores correctas                                                |
| npm run db:migrate tras añadir 008                               | Función corregida en ambas bases sin reescribir 007                                                                                                                    |
| npm run evidence                                                 | 142/142: las 117 anteriores y 25 nuevas; cero fallos, omisiones o cancelaciones                                                                                        |
| npm run build                                                    | Tipos y compilación correctos, dependencias conservadas                                                                                                                |
| node scripts/check-catalogue-migration.mjs final                 | Datos actuales conservados y dos reejecuciones sin efectos adicionales                                                                                                 |
| node scripts/check-migrations.mjs final                          | Compatibilidad histórica acotada y conservación de todas las tablas de ambas bases                                                                                     |
| Interfaz en Chrome 158 sobre compras_test                        | Creación, mantenimiento, revisión de borrador, historial, actividad, respuesta perdida, filtros, retorno, página 2 y respuesta tardía correctos mediante controles DOM |
| Recepción y Administración en interfaz                           | Documentos reales del pedido 1678 con referencia inactiva; recepción 4, factura 6 y precio 13; facturado pendiente de recepción 2 y diferencia pendiente               |
| Capturas de catálogo y listado                                   | 1440/375 píxeles, sin desbordamiento global; tablas con desplazamiento horizontal en móvil                                                                             |

Se verificaron compras_dev/compras_test, compras_owner/compras_runtime, loopback 55473, esquema compras, marcador compras-recepciones-conciliacion y propósitos development/test antes de operar. No se reinstalaron dependencias, borraron bases/tablas ni sustituyeron cuentas. El seed se ejecutó dos veces dentro de las pruebas, sin modificar catálogo mantenido ni cuentas existentes.

Las pruebas nuevas incluyen permisos cruzados y autenticación antes de replay; campos e identidad; versiones obsoletas; cambios simultáneos; actividad y códigos reservados; revisión explícita; conservación exacta de acuerdos, documentos, aceptaciones y cierres; continuación con inactivos; ocho carreras de confirmación/catálogo; idempotencia simultánea/secuencial; fallo antes de commit; SQL/historial; filtros activos; preparación real del cierre; privacidad de opciones/recuentos/resultados; paginación y caducidad durante espera con reversión completa.

## Evidencias independientes

- docs/evidence/migration-compatibility-2026-12-17T11-19-03.488Z-84933c88: comprobación inicial.
- docs/evidence/catalogue-migration-2026-12-17T11-20-03.769Z-4576603a: migración sobre datos existentes y conservación de columnas originales.
- docs/evidence/catalogue-corrected-attempts-2026-12-17T11-27-44.537Z: ensayos fallidos corregidos.
- docs/evidence/integration-2026-12-17T11-27-45.630Z-6eae36c1: 141/141 antes de ampliar caducidad durante espera.
- docs/evidence/integration-2026-12-17T11-36-25.430Z-24254991: 142/142 completas.
- docs/evidence/catalogue-ui-2026-12-17T11-41-44.913Z: resultados, ensayos de interfaz y capturas.
- docs/evidence/catalogue-migration-2026-12-17T11-41-08.913Z-783ae94e: conservación final del catálogo.

Las evidencias generadas por las pruebas anteriores de migración se conservan también. Las instantáneas completas con usuarios/sesiones y la configuración operativa permanecen en .local ignorado; la evidencia pública contiene recuentos y SHA-256. No se reescriben evidencias históricas.

El primer ensayo descubrió una resolución de campos de products al modificar suppliers. 008 corrige la función mediante ramas anidadas; se conserva 007 aplicada. Otro ensayo no observaba wait_event_type de un rol distinto; se corrigió la observación con pg_blocking_pids sin ampliar permisos. Los localizadores accesibles de selectores y las esperas del navegador se corrigieron y se repitieron con datos nuevos; no se relajaron criterios del dominio.

## Comprobaciones pendientes y límites

El recorrido físico de teclado visible sigue pendiente: document.visibilityState informó hidden, document.hasFocus fue falso al inicio y verdadero en la consulta final, manteniéndose oculta; la enumeración Windows no identificó una ventana con el título del proyecto. No se activaron ventanas inciertas. Quedan acceso a filtros, apertura/retorno, edición/confirmación, foco/error y panel de cancelación o cierre mediante Tab/Enter. Las capturas y controles DOM no acreditan esa interacción física.

npm run test:ui y npm run test:catalogue-ui completos por CDP siguen pendientes: falta una conexión CDP del Chrome autorizado en ese formato. Los pasos de catálogo y operaciones equivalentes se ejecutaron por la conexión disponible. Los nuevos ejecutores se comprueban sintácticamente; no abren otro navegador ni cierran el compartido. No se declara una auditoría exhaustiva de accesibilidad ni capacidad productiva.

El intento del formulario se conserva durante su permanencia en pantalla, no después de cerrar la vista o el navegador. Los efectos y recibos confirmados sí se conservan en PostgreSQL. Las consultas completas del catálogo para consumidores anteriores y selectores no tienen recorte; la navegación de mantenimiento usa paginación explícita. Búsqueda de pedidos y opciones de proveedor usan fotografías del acuerdo, no nombres actuales del catálogo.

La revisión editorial abarca los archivos de texto nuevos/modificados, nombres funcionales y superficies visibles comprobadas; conserva créditos y referencias legítimas. No comprende ajustes administrativos remotos ni ventanas ajenas. Configuración privada y credenciales quedan excluidas de archivos públicos y de la entrega.

La V1 continúa abierta. El siguiente recorrido es respaldo, restauración, persistencia tras reinicios e instalación limpia, seguido de aceptación final. No se amplía esta entrega a esos trabajos.

El campo testCommand de los dos recibos de integración nuevos omitía el último archivo, aunque argv sí lo ejecutó y los resultados acreditan las pruebas de catálogo. Los recibos permanecen intactos; el generador actual deriva el comando de argv para evitar divergencias. La comprobación final registra el comando completo y las huellas de las salidas originales.

Limpieza final: sesión de pruebas cerrada, pestaña auxiliar identificada por URL/título y cerrada, API propia y clúster propio detenidos. Puertos 3193/3194/55473 sin escucha. Archivo efímero de acceso eliminado; .local/pgdata y configuración conservados. Estado vacío de filtros comprobado sobre la compilación final a 768 píxeles, sin desbordamiento global.
