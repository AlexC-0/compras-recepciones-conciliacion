# Estado técnico

## Cierre local y estado Git

Raíz comprobada: C:/Users/kaosk/source/repos/compras-recepciones-conciliacion. Rama main. HEAD y main remoto: e06c7a8152e034574da28e945de99cc422bff13d. Origin: https://github.com/AlexC-0/compras-recepciones-conciliacion.git. Árbol limpio al iniciar la consolidación del 18 de diciembre de 2026; no había cambios posteriores que conservar. La aceptación funcional de esta base publicada está contrastada y el alcance local de V1 queda cerrado.

La corrección final de cleanEnv, sus pruebas y la documentación son cambios locales sin staging, commit ni push. Su publicación manual permanece pendiente, sin hash futuro asignado. No se crearon remotos ni se publicaron servicios; no existe despliegue externo.

La correspondencia revisada comprende los 78 archivos del inventario final, considerando ocho diferencias de salto de línea final. El recibo original conserva su candidato y estado históricos. La aceptación de la base publicada y esta corrección posterior se registran por separado en docs/evidence/local-acceptance-2026-12-18T15-25-29.698Z-230b8a56/run.json.

La aplicación mantiene el alcance funcional publicado: acceso con tres perfiles, catálogo/versiones, pedidos, acuerdos congelados, documentos parciales, conciliación, decisiones, rectificaciones, terminales y filtros. Las migraciones 001–008 y la compatibilidad acotada de sus huellas se conservan. No se cambia código de negocio ni dependencias para recuperar datos.

## Recuperación comprobada anteriormente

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
| Teclado visible completado                    | Completado mediante Windows SendInput: filtros, detalle/retorno, error/corrección, guardado/confirmación y cancelación con motivo/casilla; 133 eventos confiables, visibles y enfocados |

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

## Comandos y evidencias de la recuperación anterior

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

Los informes se enlazan mediante resumedFrom/previousEvidence y conservan sus instantes originales. Las comprobaciones ya correctas no se presentan como repetidas durante una continuación. Los resultados históricos del catálogo siguen acreditando su ejecución anterior; la regresión de 142 se ejecutó entonces en la instalación independiente. No se repitió durante esta consolidación.

## Correcciones conservadas

La primera comprobación de arranque intentaba conectarse antes de iniciar PostgreSQL; se separó la validación posterior al arranque. El comentario de base está en catálogo compartido y exige shobj_description; el control rechazó el destino antes de restaurar hasta corregir esa lectura. Después de una regresión correcta, el recopilador trataba objetos del inventario como cadenas; se corrigió a su propiedad path y se recogió la salida existente. No se borraron datos ni se ampliaron permisos.

La API auxiliar se mantiene en una terminal abierta hasta su parada explícita; ya no depende de un padre terminado. En teclado, el rechazo al perder primer plano protegió otras ventanas. La continuación solo activó la única ventana propia identificada, verificó el control realmente enfocado antes de activar y conservó el foco web sin restaurar innecesariamente la ventana en cada pulsación. Las preparaciones DOM/clic nativo y las teclas Windows quedan distinguidas en la evidencia.

## Aceptación y límites

La matriz vigente está en ACCEPTANCE.md y los procedimientos en RECOVERY.md. El alcance local de V1 queda completado y aceptado sobre la base publicada indicada. La publicación pendiente afecta solo a la corrección final y la documentación; no reabre la aceptación funcional contrastada.

El recorrido físico pendiente está resuelto para los controles solicitados en Chrome 158 visible. No equivale a una auditoría exhaustiva de accesibilidad. Los ejecutores alternativos completos mediante CDP permanecen sin ejecutar; se usaron la conexión disponible y el teclado nativo de Windows. No se acreditan otros sistemas operativos, despliegue externo, usuarios de producción ni capacidad no medida.

Las fuentes de la base aceptada se contrastaron con sus copias independientes. La aplicación y sus migraciones usadas por las 142 pruebas permanecen iguales; el cambio posterior queda limitado a herramientas, pruebas acotadas y documentación. Los informes distinguen el inventario inicial de ejecución del inventario final entregado.

Evidencia adicional de permisos: docs/evidence/recovery-permissions-2026-12-18T14-23-04.210Z. Las ACL normalizadas coinciden en ambas bases de los tres clústeres y el origen conserva su estado preparado. Pruebas de rechazo y conservación: docs/evidence/recovery-safety-2026-12-18T14-27-42.852Z (12/12).

Continuidad de sesión contrastada por HTTP: la cookie del origen sigue válida después de sus reinicios (200) y no autentica en la restauración (401), sin crear otra sesión para comprobarlo. Evidencia: docs/evidence/session-recovery-2026-12-18T14-29-18.471Z.

## Corrección final y comprobaciones de esta consolidación

cleanEnv sustituye un filtro por prefijos por una lista explícita de variables básicas del sistema permitidas. Se comparan los nombres sin distinguir mayúsculas; se conservan nombres y valores originales. Cualquier otra variable se descarta, incluidas opciones Node y configuración de otras aplicaciones. privateCommand usa esta política por defecto; pgEnvironment añade expresamente su archivo privado de acceso y su tiempo de conexión, y startApi incorpora su configuración local explícita.

Comprobaciones ejecutadas:

| Comando                                                                               | Resultado                                             |
| ------------------------------------------------------------------------------------- | ----------------------------------------------------- |
| npx --no-install prettier --write scripts/recovery-tools.mjs tests/recovery-tools.mjs | Dos archivos formateados                              |
| node --check scripts/recovery-tools.mjs                                               | Salida 0                                              |
| node --test tests/recovery-tools.mjs                                                  | 8/8 correctas, cero fallos, omisiones o cancelaciones |

Las ocho unidades comprueban conservación de variables del sistema, rechazo por defecto de configuración privada/ajena, ausencia de mutación del mapa recibido y las protecciones existentes de rutas, archivos, fallo de herramienta y comparación. Una unidad ejecuta un hijo real mediante privateCommand: confirma ausencia de variables ficticias inyectadas, disponibilidad del entorno básico y ejecución correcta de Node, npm y PowerShell. No se imprimieron valores del entorno.

Evidencia acotada: docs/evidence/local-acceptance-2026-12-18T15-25-29.698Z-230b8a56/run.json. Registra resultados observados, huellas del módulo/pruebas y referencias históricas. Las 142 pruebas de regresión, las doce de recuperación con destino, los reinicios, restauraciones e interfaz no se repitieron. No hubo cambios de dependencias, migraciones o negocio que exigieran ampliarlas. No se arrancaron PostgreSQL, API o navegador; bases, respaldos, configuración e instalaciones de ensayo se conservan.

## Límites vigentes

Aplicación y validación locales en Windows x64. Facturas ficticias sin validez fiscal; solo EUR. Cantidades NUMERIC(12,3), precios NUMERIC(14,4), importes NUMERIC(24,2), cadenas decimales y redondeo por línea con empate alejándose de cero. Sin pagos, contabilidad completa ni ERP externo. No se acreditan usuarios de producción, capacidad no medida, auditoría exhaustiva de accesibilidad o rendimiento. Los ejecutores alternativos completos mediante CDP no se ejecutaron; los recorridos reales mediante la conexión disponible y teclado Windows sí constan en las evidencias anteriores.

La ficha breve reutilizable está en EVIDENCE_SHEET.md. El cierre local no autoriza eliminar los recursos conservados. No quedan bloqueos técnicos dentro del alcance aceptado; queda la publicación manual de estos cambios y su comprobación posterior, sin despliegue.

Revisión final: node --check tests/recovery-tools.mjs y git diff --check terminaron con salida 0. Se aplicó Prettier a los ocho documentos afectados. La revisión editorial de nombres, contenidos y textos para GitHub Desktop no encontró referencias privadas ni firmas ajenas al dominio. HEAD y main remoto se mantuvieron en la base aceptada; el índice continúa vacío.
