# Estado técnico

## Estado de Git contrastado

Raíz comprobada: `C:/Users/kaosk/source/repos/compras-recepciones-conciliacion`. Rama `main`, HEAD `02f75ccb90e27a57e8d741a447fb18f1635ca03e`, remoto `origin` en https://github.com/AlexC-0/compras-recepciones-conciliacion.git. La consulta de `refs/heads/main` devolvió ese mismo commit el 15 de diciembre de 2026. El árbol estaba limpio al comenzar y no había commits posteriores al candidato indicado.

Las rectificaciones y sus evidencias permanecen como cambios locales sin staging, commit ni push. Se conservan los recibos históricos que documentaban estados anteriores a la publicación y a la incorporación de justificaciones. La comprobación remota actual comprende Git; no constituye una auditoría de opciones administrativas del repositorio.

## Implementado

Acceso real, tres perfiles independientes, proveedores y referencias, borradores con versión, confirmación inmutable, recepciones y facturas parciales, conciliación por línea, documentos y actividad. Administración acepta, revisa y reabre diferencias de precio con fotografías e historial inmutable; Compras y Recepción consultan.

Recepción anula recepciones y registra sus sustitutos; Administración hace lo mismo exclusivamente con facturas ficticias. Compras consulta. La anulación íntegra conserva todas las filas originales, exige motivo recortado de 1 a 1000 caracteres y registra actor, instante y operación. No se puede deshacer ni reutilizar la referencia.

Un sustituto es otro documento del mismo pedido, proveedor y tipo, con nueva referencia y vínculo explícito. Solo puede partir de un documento anulado sin sustituto directo. PostgreSQL protege unicidad, relaciones y ausencia de ciclos. Un sustituto erróneo puede anularse y sustituirse de nuevo, formando una cadena sin bifurcaciones.

Solo los documentos de la vista active_documents contribuyen a saldos y validaciones. Los históricos siguen visibles con sus importes originales. Se conservan EUR, NUMERIC, cadenas decimales y redondeo por línea. Anular no representa una devolución física ni altera automáticamente documentos de otro tipo.

Las rectificaciones comparten cabecera y protocolo transaccional con altas y decisiones de precio. Comparan versión documental y revisión operativa del pedido; una pantalla obsoleta devuelve 409. Negocio, sustento, auditoría y resultado idempotente se confirman juntos. Las anulaciones y sustitutos actualizan una vez el sustento de sus líneas; los replays y rechazos no lo cambian. Las facturas anuladas conservan decisiones históricas sin efecto operativo ni nuevas actuaciones; los sustitutos no las heredan.

## Comprobaciones ejecutadas

| Comando o comprobación                            | Resultado                                                                                                                                              |
| ------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Herramientas y recursos                           | Windows 10 Home 10.0.19045 x64, Node 24.13.0 y npm 11.6.2; puertos propios 55473, 3193 y 3194 sin escuchas al comenzar                                 |
| npm run db:start                                  | Clúster propio y datos conservados                                                                                                                     |
| node scripts/check-migrations.mjs                 | Compatibilidad histórica conservada; SQL alterado rechazado; reejecución y conservación verificadas antes y después de la ampliación                   |
| node scripts/check-rectifications-migration.mjs   | 005 aplicada a ambas bases; filas de las 14 tablas previas conservadas salvo adición de su recibo de migración; dos reejecuciones verificadas          |
| npm run evidence                                  | Batería completa final: 85/85, incluidas las 52 anteriores y 33 de rectificaciones                                                                     |
| npm run build                                     | Tipos y compilación correctos, incluida la protección de preparación durante consulta                                                                  |
| node --check scripts/ui-test.mjs                  | Sintaxis correcta del ejecutor CDP ampliado                                                                                                            |
| node --check tests/document-rectifications-ui.mjs | Sintaxis correcta de los pasos reutilizables                                                                                                           |
| Chrome mediante extensión                         | Recepción anulada y sustituida, sustitución de sustituto, factura anulada y sustituida, saldos, historial, permisos visibles, conflicto y recuperación |
| Presentación                                      | 1440/768/375 sin desbordamiento global; navegación por teclado y navegación documental con ratón comprobadas                                           |
| Conservación final                                | Dos reejecuciones sin cambios en las 16 tablas de ambas bases                                                                                          |

No se reinstalaron dependencias ni se cambiaron versiones. Las pruebas verifican identidades de compras_dev/compras_test, compras_owner/compras_runtime, host, puerto, esquema, marcador y propósito antes de operar. No se vacían bases ni se sustituyen o reactivan cuentas. Los datos nuevos son ficticios y usan referencias independientes.

Las 33 pruebas nuevas cubren autorización HTTP cruzada, autenticación antes de replay, sesiones ausentes/expiradas/revocadas, origen y CSRF, motivos, pertenencia, referencia reservada, restricciones SQL, cadenas, saldos activos, exactitud, conservación, idempotencia simultánea y secuencial, versiones obsoletas, fallo antes de commit, revocación durante espera e inmutabilidad frente a UPDATE/DELETE/TRUNCATE. Las carreras de anulaciones y sustitutos producen 201/409; las altas concurrentes respetan cantidades y las decisiones concurrentes quedan en conflicto o pendientes de revisión.

## Evidencias y ensayos corregidos

- `docs/evidence/migration-compatibility-2026-12-15T12-00-35.717Z-a983e281`: estado previo y huellas históricas.
- `docs/evidence/rectification-migration-2026-12-15T12-03-29.194Z-14418040`: aplicación aditiva sobre datos existentes y conservación.
- `docs/evidence/integration-2026-12-15T12-05-17.920Z-de7f56f8`: regresión inicial 52/52.
- `docs/evidence/rectification-tests-2026-12-15T12-14-49.071Z-8d028be1`: primeros 31 casos nuevos correctos.
- `docs/evidence/integration-2026-12-15T12-14-57.427Z-c70d11fd`: ejecución parcial de 83 pruebas; un argumento agrupado excluyó las dos pruebas de huellas. Se corrigió el ejecutor sin sobrescribir este resultado.
- `docs/evidence/integration-2026-12-15T12-15-32.495Z-ec32e81c`: batería completa 85/85 con los cuatro archivos separados.
- `docs/evidence/rectifications-ui-2026-12-15T12-16-14.205Z-b9e8f213`: primer recorrido y correcciones conservadas.
- `docs/evidence/rectifications-ui-2026-12-15T12-29-37.428Z-e197a5c2`: repetición con datos nuevos y compilación vigente; ambos recorridos completos.
- `docs/evidence/rectification-migration-2026-12-15T12-37-41.428Z-e9384d3c` y `docs/evidence/migration-compatibility-2026-12-15T12-37-44.602Z-814eba14`: conservación final y compatibilidad.

El primer recorrido detectó una lectura prematura del segundo intento en el comprobador y una preparación antes de terminar la consulta vigente. Se añadieron esperas explícitas; la interfaz deshabilita la preparación durante su consulta documental. El servidor rechazó la versión obsoleta sin efectos parciales. La repetición completó las recuperaciones con el mismo cuerpo y clave, una sola actuación y originales conservados.

Chrome indicó inicialmente visibilidad oculta y los clics automatizados agotaron la espera de estabilidad. Se continuó con teclado; el acceso requirió enfocar el botón después de recargar. Cuando la pestaña volvió a estar visible también se comprobó navegación con ratón. Se conservaron presentación oscura y aviso externo del gestor de contraseñas, sin modificar ajustes. La consola revisada contiene 401 anónimos y 409 de las comprobaciones; no se observaron excepciones de aplicación. Se cerró sesión y únicamente la pestaña auxiliar propia; no se cerraron ventanas o contextos compartidos.

## Revisión editorial y limitaciones

Revisadas fuentes afectadas, migración nueva, instrucciones, documentación, pruebas, herramientas y nuevas evidencias. Nombres funcionales, sin etiquetas privadas, conversaciones copiadas ni atribuciones automáticas. Se conservan créditos legítimos, autores, migraciones 001–004 y evidencias históricas. Las instantáneas con usuarios/sesiones y la configuración permanecen solo en .local ignorado; las evidencias públicas contienen recuentos y huellas.

El ejecutor completo CDP de npm run test:ui está ampliado y comprobado sintácticamente, pero no se ejecutó; los pasos de rectificación sí se ejecutaron mediante extensión. No se repitió instalación limpia ni auditoría de dependencias, ni se hizo auditoría exhaustiva de accesibilidad, rendimiento, capacidad productiva o despliegue. Windows x64 sigue siendo la plataforma comprobada. Las migraciones aditivas no tienen reversión destructiva; cualquier corrección requiere otra migración que conserve datos.

La V1 sigue abierta. Siguiente recorrido: cancelación del pedido cuando no haya documentos activos y cierre cuando cantidades y diferencias cumplan sus criterios. Permanecen mantenimiento y navegación restantes, respaldo, restauración y aceptación final. Los intentos del navegador no sobreviven al cierre de la pantalla; las operaciones y resultados confirmados persisten. El listado mantiene el límite de 200 pedidos y no hay administración de cuentas en pantalla.
