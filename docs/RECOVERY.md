# Recuperación local

Esta guía comprueba recuperación lógica en Windows 10 x64, Node 24.13.0, npm 11.6.2 y PostgreSQL 18.7. No configura un servicio global ni un despliegue. La aplicación conserva nombres, roles y puerto de base estrictos; los clústeres se ejecutan por turnos en 127.0.0.1:55473.

## Herramientas y recorrido completo

Desde la raíz del proyecto, con sus APIs propias detenidas:

```powershell
powershell.exe -NoProfile -File scripts/install-postgres-client.ps1
npm run recovery:verify
```

La primera orden obtiene el ZIP portable de EDB 18.7, comprueba SHA-256 e incorpora únicamente pg_dump, pg_restore, psql y sus DLL en .local/postgres-client. No cambia dependencias ni el servidor principal. Si el archivo existente no coincide, se conserva y se rechaza; no se sustituye silenciosamente. La huella fijada es ead0bbc27fb678fa24dcf86b738981323042abd073c744103bf7f3aed23f9a33.

El recorrido completo crea un identificador nuevo y conserva resultados en docs/evidence/recovery-<instante>-<identificador>. Los datos privados permanecen en .local/recovery/<identificador> y .local/backups. Añade casos ficticios en compras_dev sin modificar filas previas: borrador con versiones del catálogo, documentos parciales, aceptación vigente y obsoleta, cadena de sustitución, cancelaciones, cierre, catálogo inactivo y cuenta ficticia inactiva. Guarda una referencia privada con fotografías y una operación idempotente conocida.

Reinicia la API como proceso real y, por separado, para/arranca PostgreSQL. Compara PID de API, identificador del servidor e instante de arranque de PostgreSQL, además de los datos. Después respalda ambas bases, prepara una instalación para restauración y otra desde cero, instala dependencias desde el bloqueo en cada una, restaura/compara, opera, repite migraciones/seed, reinicia y ejecuta la batería completa de regresión en la instalación independiente. No reinstala node_modules del origen.

La situación inicial de PostgreSQL se recupera al terminar; las APIs de ensayo se detienen. El origen debe tener configuradas las cuentas ficticias activas de los tres perfiles. El recorrido no reactiva ni sustituye cuentas para conseguir acceso.

## Identidad y aislamiento

Antes de administrar se verifican directorio real de PGDATA, identificador de pg_control_system, rol de control, loopback y puerto. Cada base añade nombre, propietario, rol, esquema, marcador compras-recepciones-conciliacion y propósito development/test. Las credenciales de conexión de cada destino se generan de nuevo.

Una instalación de ensayo debe estar dentro de .local del proyecto y tener su propio recovery-target.json. No se admiten rutas que salgan de esa raíz mediante enlaces. Antes de restaurar, ambos destinos deben estar vacíos, con propietario compras_owner y un comentario compartido de base que contiene el identificador y propósito del ensayo. El identificador de clúster debe diferir del origen. No basta con coincidir en el nombre de la base.

La restauración rechaza todo el conjunto si falta una base, hay propósitos incorrectos, un archivo falla su validación o algún destino no está vacío. Se ejecuta pg_restore con --exit-on-error y --single-transaction para cada base, sin --clean ni --disable-triggers. Las dos bases no constituyen una transacción global; si una restauración falla, se conservan el intento y sus recursos para diagnóstico, sin declarar el conjunto completo ni sobrescribir una base ya poblada.

## Contenido y consistencia del respaldo

```powershell
npm run db:start
node scripts/recovery.mjs inspect
npm run backup
```

backup exige libres los puertos de API 3193/3194 y ausencia de otras conexiones cliente en las bases antes de la captura. No deben ejecutarse pruebas o escrituras durante ella. Abre una transacción repetible y exporta una instantánea por base, compartida con pg_dump mediante --snapshot. El formato custom conserva esquema, funciones, vistas, datos, restricciones, disparadores, propietarios, permisos, recibos de migraciones y secuencias.

Las cuentas de aplicación, hashes y estados se conservan. Se excluyen únicamente las filas de compras.sessions mediante --exclude-table-data=compras.sessions; su tabla y permisos permanecen. La comprobación inicial del destino exige cero sesiones y prueba que una cookie anterior no autentica. Un acceso nuevo crea una sesión nueva; las sesiones nuevas pueden persistir en reinicios normales.

El manifiesto identifica fuente y propósito, versiones de clientes, candidato de fuentes, migraciones, archivos, tamaños, SHA-256, recuentos, huellas canónicas de todas las tablas de negocio y estado de secuencias. Las filas se serializan como texto JSONB de PostgreSQL, con zona UTC y orden C; los decimales no pasan por Number. Se comparan también estructura, propietarios, permisos y funciones/disparadores. Los datos completos se guardan solo en instantáneas privadas.

Un respaldo solo recibe manifest.json con complete=true cuando ambos pg_dump terminaron correctamente y cada archivo pasó tamaño, SHA-256, cabecera y lectura de índice por pg_restore. Un fallo conserva attempt.json/failure.json privados y no produce un recibo satisfactorio. Los volcados están fuera de PGDATA y de las instalaciones de destino.

PGPASSFILE se genera localmente, sin contraseñas en argumentos. No se exportan roles globales suponiendo que forman parte del volcado: compras_admin se utiliza para control local; compras_owner y compras_runtime se aprovisionan expresamente, sin superusuario, creación de bases/roles, replicación ni bypassrls para ejecución.

## Restauración independiente

El recorrido completo ya la ejecuta. Para preparar otro destino nuevo con un respaldo conservado, sustituir los marcadores por rutas propias reales:

```powershell
node scripts/recovery.mjs init-restore .local/recovery/RECURSO_NUEVO/restored .local/backups/RESPALDO_EXISTENTE
node scripts/recovery.mjs restore .local/recovery/RECURSO_NUEVO/restored .local/backups/RESPALDO_EXISTENTE
node scripts/recovery-serve.mjs --installation .local/recovery/RECURSO_NUEVO/restored
```

El origen y otros clústeres deben estar detenidos antes de init-restore. Esta orden copia fuentes candidatas públicas por bytes, instala dependencias, crea un PGDATA nuevo y bases vacías con marcador; no aplica el esquema de aplicación antes de pg_restore. restore valida archivos y destinos antes de escribir, restaura propietarios/permisos y compara los datos antes de crear sesiones u operaciones nuevas.

Mantener abierta la terminal de recovery-serve. En otra terminal de la raíz, para detener únicamente esa API y clúster:

```powershell
node scripts/recovery-serve.mjs stop
```

La parada comprueba PID, ejecutable, línea de comando, instante de creación, puerto y la identidad del clúster. No mata procesos por nombre ni servicios globales. Si la identidad ha cambiado, rechaza la parada.

No se copian ciegamente conexiones del origen. Cada destino conserva su config.json y app.env propios; los tres perfiles restaurados usan sus hashes originales y las credenciales de aplicación conservadas en application-accounts.json privado. Los casos con cuentas adicionales conservan su material de ensayo en cases.json privado. No se alteran usuarios o hashes para ocultar fallos.

## Instalación limpia y correspondencia

La copia limpia se prepara sin node_modules, dist, .local, .env, bases ni configuración heredadas. Incluye los archivos públicos sin commit, no solo HEAD. Los procesos hijos heredan solo una lista explícita de ubicaciones y opciones básicas del sistema; el resto de variables se descarta por defecto. Los nombres se comparan sin distinguir mayúsculas y se conservan los nombres/valores originales permitidos. La configuración de cada herramienta se añade expresamente después. npm ci instala desde package-lock.json; local-db setup crea credenciales, clúster, bases y usuarios propios; las migraciones 001–008 se aplican en orden y 007/008 se comprueban consecutivas.

Para las pruebas históricas se conservan solo objetos/referencias Git publicados y una configuración mínima sin remotos, hooks ni índice. No se ejecutan staging, commits ni push. La correspondencia registra cada ruta, tamaño y SHA-256. Los respaldos y configuraciones anteriores no se copian a la instalación limpia.

La instalación limpia acredita arranque con datos nuevos y herramientas candidatas. La restaurada acredita recuperación de datos anteriores. Sus evidencias se mantienen separadas. La regresión completa se ejecutó en la instalación limpia; las correcciones posteriores del recopilador se comprobaron de forma acotada sin repetir una batería ya correcta.

## Pruebas y navegador

```powershell
node --test tests/recovery-tools.mjs
node scripts/recovery-serve.mjs restored
```

Con la API de ensayo abierta en esa terminal y sin nuevas escrituras de navegador, desde otra terminal:

```powershell
npm run test:recovery
node scripts/recovery-serve.mjs stop
```

La ejecución registrada de doce pruebas reunió validaciones de rutas/variables/archivos y comprobaciones reales contra el destino restaurado: identidad/propósito, destino poblado, archivo alterado/incompleto/no legible, fallo de herramienta y conservación exacta antes/después. El recorrido automatizado aporta además recuperación completa, sesiones, propietarios/permisos, secuencias, replay y preservación del origen. La batería funcional de 142 pruebas mantiene una única lista de argv para generar testCommand. En la corrección final de entorno se ejecutaron solo las ocho unidades actuales de herramientas, incluido un hijo real; las pruebas de destino y las baterías amplias conservan su evidencia anterior sin repetirse.

Los accesos rápidos clean/restored de recovery-serve usan .local/recovery-latest.json. Arrancarlos de forma secuencial y detener el anterior antes de cambiar. Las instalaciones usadas permanecen en .local/recovery/2026-12-18T13-40-25.511Z-2cdf6b54/clean y /restored, cada una con configuración y PGDATA independientes. Los respaldos comprobados permanecen en .local/backups/2026-12-18T13-41-03.388Z-ae901681.

El navegador del 18 de diciembre comprobó ambas instalaciones: acceso, documentos, históricos, filtros/retorno, terminales y operación nueva. La preparación y consulta usaron controles DOM; el recorrido de teclado utilizó Windows SendInput sobre una ventana Chrome identificada por título, proceso y pestaña propia. Comprendió filtro, detalle/retorno, error visible, corrección, guardado, confirmación y cancelación con motivo/casilla. Se registraron 133 eventos confiables con visibilidad y foco reales. Un clic nativo de preparación recuperó el foco web; no se atribuye ese clic al teclado. Los ejecutores alternativos completos mediante CDP no se ejecutaron.

## Resultados y límites

Véanse STATUS.md y ACCEPTANCE.md para resultados y evidencias del candidato actual. Las comparaciones iniciales de restauración incluyen todas las tablas de negocio; solo se exceptúan sesiones según la política expresa. Las operaciones y pruebas nuevas se ejecutan después de esa comparación, y sus cambios no se presentan como pérdida de recuperación.

Los ensayos corregidos se conservan en rutas distintas: arranque comprobado antes de estar disponible, lectura de comentario compartido de base, recopilación de rutas del inventario y vida del proceso auxiliar. No hubo borrados, reinicializaciones ni ampliación de permisos para corregirlos.

Solo se acredita el volumen y equipo observados. El alcance local de V1 está cerrado y su aceptación funcional sobre e06c7a8152e034574da28e945de99cc422bff13d está contrastada. No se declaran capacidad productiva, otros sistemas operativos ni despliegue externo. La corrección final y su documentación siguen pendientes de publicación manual.

Referencias técnicas: [pg_dump de PostgreSQL 18](https://www.postgresql.org/docs/18/app-pgdump.html), [pg_restore de PostgreSQL 18](https://www.postgresql.org/docs/18/app-pgrestore.html) y [binarios oficiales de EDB](https://www.enterprisedb.com/download-postgresql-binaries).

Para el contraste adicional del candidato con los tres clústeres conservados, estando todos detenidos y sin APIs: node scripts/recovery-permissions.mjs. Comprueba permisos efectivos normalizados de bases, esquema, relaciones, secuencias, funciones y membresías, además de conservar el estado preparado del origen.
