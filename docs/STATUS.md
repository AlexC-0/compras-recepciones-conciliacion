# Estado técnico

## Candidato y estado Git

Raíz comprobada: C:/Users/kaosk/source/repos/compras-recepciones-conciliacion. Rama main. HEAD inicial y main remoto: 1efbd170fa500fab4c21815f2974fee61063ae2d. Origin: https://github.com/AlexC-0/compras-recepciones-conciliacion.git. Árbol limpio al comenzar el 18 de diciembre de 2026; no había cambios posteriores que conservar. Las herramientas de recuperación y esta documentación son cambios locales sin staging, commit ni push. No se crearon remotos, publicaciones ni despliegues.

La aplicación mantiene el alcance funcional publicado: acceso con tres perfiles, catálogo/versiones, pedidos, acuerdos congelados, documentos parciales, conciliación, decisiones, rectificaciones, terminales y filtros. Las migraciones 001–008 y la compatibilidad acotada de sus huellas se conservan. No se cambia código de negocio ni dependencias para recuperar datos.

## Recuperación comprobada

| Recorrido                                     | Resultado real                                                                                                                                                                          |
| --------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Reinicio de API en el origen                  | Proceso nuevo con PID diferente; identificadores, cantidades/importes, fotografías, actividad, estados y replay conservados                                                             |
| Parada/arranque de PostgreSQL del origen      | Mismo identificador y PGDATA, instante de arranque distinto; API posterior y datos comprobados                                                                                          |
| Respaldo de compras_dev                       | Custom de 106736 bytes; 8 pedidos representativos; SHA-256 9e331f7ebfe78dcc17ca5f1ba2d71257a50aaf5bb000c6c6c7b62d695bcc4e38                                                             |
| Respaldo de compras_test                      | Custom de 2797330 bytes; 2037 pedidos; SHA-256 86abb5565d256f60cec5aba3d57f93e3cf25d725b1d02563f0c1639d58193a26                                                                         |
| Restauración real de ambas bases              | Destino nuevo y vacío, sin aplicar primero el esquema de aplicación; comparación inicial exacta antes de accesos y operaciones nuevas                                                   |
| Política de sesiones                          | Datos de sesiones excluidos, tabla conservada; cero sesiones iniciales y cookie anterior rechazada; usuarios/hashes/estados conservados                                                 |
| Acceso recuperado                             | Tres perfiles con sus identidades originales; cuenta inactiva rechazada; permisos y terminales conservados                                                                              |
| Idempotencia recuperada                       | Misma operación/cuerpo/clave devuelve el resultado original sin cambiar datos, eventos, revisiones, transiciones ni secuencias                                                          |
| Continuación tras recuperación                | Pedido nuevo con número posterior e importe exacto 26,23 EUR; sin colisiones                                                                                                            |
| Migraciones y seed en destino                 | Dos repeticiones, sin alterar datos restaurados ni reactivar catálogo o cuentas                                                                                                         |
| Reinicio del destino restaurado               | Parada/arranque real y comprobación posterior de datos, permisos, terminales y replay                                                                                                   |
| Instalación independiente                     | Fuentes candidatas con cambios sin commit, sin dependencias/compilación/datos/configuración anteriores; npm ci propio, migraciones 001–008 en orden, seed, tipos, build y API reales    |
| Regresión independiente                       | 142/142 correctas, cero fallos, omisiones o cancelaciones; testCommand deriva de los argumentos reales                                                                                  |
| Pruebas de recuperación                       | 12/12 correctas, incluidas comprobaciones reales de identidad, propósito, destino no vacío, archivo alterado/incompleto/no legible y preservación antes/después                         |
| Interfaz en restauración e instalación limpia | Acceso, documentos, históricos, filtros y retorno, terminales y operación nueva comprobados                                                                                             |
| Teclado visible pendiente                     | Completado mediante Windows SendInput: filtros, detalle/retorno, error/corrección, guardado/confirmación y cancelación con motivo/casilla; 133 eventos confiables, visibles y enfocados |

Los ocho casos ficticios representan borrador con versiones del catálogo, documentos parciales, aceptación vigente, aceptación que requiere revisión, cadena con dos sustituciones y un documento activo, cancelación desde borrador, cancelación desde confirmado y cierre. Incluyen referencia inactiva, mantenimiento auditado, una cuenta ficticia inactiva y un recibo idempotente conocido. Las referencias y fotografías completas quedan privadas.

Las huellas se calculan sobre texto JSONB canónico de todas las tablas de negocio, con zona UTC y orden C. Los decimales no se convierten a Number. Se conservan estructuras, funciones, vistas, disparadores, restricciones, propietarios, permisos de tablas/columnas, roles y secuencias. Una comparación adicional contrasta ACL de bases, esquema, relaciones, secuencias, funciones, concesiones predeterminadas y membresías de roles. Las diferencias de datos de sesión son la única excepción expresa de la comparación inicial.

## Recursos conservados

| Recurso                            | Ubicación o identidad                                                                         |
| ---------------------------------- | --------------------------------------------------------------------------------------------- |
| Origen                             | .local/pgdata; identificador 7718001749852270568                                              |
| Restauración                       | .local/recovery/2026-12-18T13-40-25.511Z-2cdf6b54/restored; identificador 7720638748845939248 |
| Instalación limpia                 | .local/recovery/2026-12-18T13-40-25.511Z-2cdf6b54/clean; identificador 7720639564315290256    |
| Respaldos utilizados               | .local/backups/2026-12-18T13-41-03.388Z-ae901681                                              |
| Referencias y fotografías privadas | .local/recovery/2026-12-18T13-40-25.511Z-2cdf6b54                                             |
| Clientes portables                 | .local/postgres-client/pgsql/bin; pg_dump/pg_restore 18.7                                     |

Cada clúster conserva compras_dev/compras_test, compras_owner/compras_runtime, marcador y propósitos originales, pero PGDATA, identificador y credenciales de conexión propios. Solo escucha en loopback y se ejecuta uno por vez en 55473. Las APIs usan 3193 y runtime, con variables privadas heredadas eliminadas. Configuración de cuentas y contraseñas no se imprime ni se incorpora al repositorio.

Al inicio no había API ni PostgreSQL propios escuchando. Al finalizar quedan detenidos APIs y clústeres de ensayo y el origen vuelve a estar detenido. Se conservan PGDATA, configuración, respaldos y sus materiales de acceso. Las dos auxiliares de navegador se identificaron por URL/título, se cerraron después de cerrar sesión y no se cerraron otras pestañas, ventanas o contextos. Los archivos efímeros de autenticación fueron eliminados.

## Comandos ejecutados y evidencias

- powershell.exe -NoProfile -File scripts/install-postgres-client.ps1: clientes 18.7 comprobados; ZIP de EDB con SHA-256 fijado, sin instalación global.
- node scripts/verify-recovery.mjs: preparación, reinicios, respaldo y destino vacío; ensayo corregido conservado.
- node scripts/verify-recovery.mjs --resume-empty 2026-12-18T13-40-25.511Z-2cdf6b54: restauración, operaciones recuperadas, reinicio e instalación limpia. La regresión terminó 142/142; falló después su recopilador.
- node scripts/verify-recovery.mjs --resume-checked 2026-12-18T13-43-36.940Z-66bf6690: recopilación corregida, seis comprobaciones locales y preservación final del origen, sin repetir la regresión correcta.
- node --test tests/recovery-tools.mjs tests/recovery-destination.mjs y npm run test:recovery: doce pruebas correctas sobre herramientas y destino restaurado.
- node scripts/recovery-serve.mjs restored, clean y --installation con la ruta propia; stop en otra terminal: servidores reales de ensayo y paradas verificadas.
- npm ci, npm run build, local-db setup/migrate/seed/start/stop y npm run evidence se ejecutaron en las instalaciones propias registradas. El origen solo se compiló; no se reinstalaron sus dependencias.
- node scripts/recovery-permissions.mjs: comprobación adicional de ACL y preservación del origen con clústeres secuenciales.

Evidencias principales:

- docs/evidence/recovery-2026-12-18T13-39-52.956Z-290374a0: primer intento corregido.
- docs/evidence/recovery-2026-12-18T13-40-25.511Z-2cdf6b54: reinicios y manifiesto de respaldo.
- docs/evidence/recovery-2026-12-18T13-43-36.940Z-66bf6690: restauración y correspondencia inicial de fuentes.
- docs/evidence/recovery-2026-12-18T13-47-36.316Z-14d14730: conclusión automática, salida de regresión independiente y pruebas locales.
- docs/evidence/recovery-interface-2026-12-18T14-14-36.191Z: interfaz de ambas instalaciones, registro de teclado y capturas.

Los informes se enlazan mediante resumedFrom/previousEvidence y conservan sus instantes originales. Las comprobaciones ya correctas no se presentan como repetidas durante una continuación. Los resultados históricos del catálogo siguen acreditando su ejecución anterior; la regresión de 142 sí se repitió ahora en la instalación independiente.

## Correcciones conservadas

La primera comprobación de arranque intentaba conectarse antes de iniciar PostgreSQL; se separó la validación posterior al arranque. El comentario de base está en catálogo compartido y exige shobj_description; el control rechazó el destino antes de restaurar hasta corregir esa lectura. Después de una regresión correcta, el recopilador trataba objetos del inventario como cadenas; se corrigió a su propiedad path y se recogió la salida existente. No se borraron datos ni se ampliaron permisos.

La API auxiliar se mantiene en una terminal abierta hasta su parada explícita; ya no depende de un padre terminado. En teclado, el rechazo al perder primer plano protegió otras ventanas. La continuación solo activó la única ventana propia identificada, verificó el control realmente enfocado antes de activar y conservó el foco web sin restaurar innecesariamente la ventana en cada pulsación. Las preparaciones DOM/clic nativo y las teclas Windows quedan distinguidas en la evidencia.

## Aceptación y límites

La matriz vigente está en ACCEPTANCE.md y los procedimientos en RECOVERY.md. El candidato queda preparado para revisión posterior al commit/push manual. La V1 no se declara cerrada.

El recorrido físico pendiente está resuelto para los controles solicitados en Chrome 158 visible. No equivale a una auditoría exhaustiva de accesibilidad. Los ejecutores alternativos completos mediante CDP permanecen sin ejecutar; se usaron la conexión disponible y el teclado nativo de Windows. No se acreditan otros sistemas operativos, despliegue externo, usuarios de producción ni capacidad no medida.

Las fuentes finales se contrastan con sus copias independientes. La aplicación y sus migraciones usadas por las 142 pruebas permanecen iguales; las adiciones posteriores son herramientas de comprobación, recopilación y documentación, verificadas de forma acotada. Los informes distinguen el inventario inicial de ejecución del inventario final entregado.

Evidencia adicional de permisos: docs/evidence/recovery-permissions-2026-12-18T14-23-04.210Z. Las ACL normalizadas coinciden en ambas bases de los tres clústeres y el origen conserva su estado preparado. Pruebas de rechazo y conservación: docs/evidence/recovery-safety-2026-12-18T14-27-42.852Z (12/12).

Continuidad de sesión contrastada por HTTP: la cookie del origen sigue válida después de sus reinicios (200) y no autentica en la restauración (401), sin crear otra sesión para comprobarlo. Evidencia: docs/evidence/session-recovery-2026-12-18T14-29-18.471Z.
