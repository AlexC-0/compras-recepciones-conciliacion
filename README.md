# Compras, recepciones y conciliación

Aplicación local para preparar pedidos, registrar recepciones parciales y facturas ficticias, conciliar cada línea, justificar diferencias de precio, rectificar documentos mediante anulación y sustituto y completar el ciclo operativo con cancelación y cierre. React y TypeScript, API Express y PostgreSQL real. Moneda única EUR; las facturas no tienen validez fiscal.

La V1 tiene el alcance local completado y aceptado sobre e06c7a8152e034574da28e945de99cc422bff13d. La corrección final del entorno y la consolidación documental permanecen como cambios locales pendientes de publicación manual. No hay despliegue externo.

## Requisitos comprobados

Windows 10 Home x64 (10.0.19045), Node.js 24.13.0, npm 11.6.2 y Git 2.56.1. El archivo de bloqueo conserva las versiones instaladas. No se modificaron dependencias para incorporar justificaciones, rectificaciones, ciclo operativo y mantenimiento del catálogo.

La preparación incluida instala binarios PostgreSQL 18.7 para Windows x64 mediante `embedded-postgres@18.7.0-beta.19`. El sufijo beta corresponde al empaquetador; el servidor comprobado informa PostgreSQL 18.7. Docker no es necesario. Otras plataformas requieren adaptar el localizador de binarios de `scripts/local-db.mjs` y comprobarlas; no se declaran verificadas.

## Instalación y ejecución

Desde esta carpeta, en PowerShell:

```powershell
npm ci
npm run db:setup
npm run build
npm start
```

Abrir http://127.0.0.1:3193. El servidor escucha exclusivamente en loopback. `db:setup` crea un clúster independiente en `.local/pgdata`, puerto 55473, bases `compras_dev` y `compras_test`, propietario `compras_owner` y rol de ejecución `compras_runtime`. Comprueba directorio, servidor, puerto e identificador antes de gestionar el clúster. No elimina bases ni datos.

Para actualizar una instalación existente, con sus APIs propias detenidas:

```powershell
npm run db:start
npm run db:migrate
npm run build
npm start
```

Las migraciones comprueban primero identidades y huellas de ambas bases. La compatibilidad histórica admite solo las dos huellas acreditadas de cada SQL original, sin reescribir los valores guardados. Las nuevas migraciones requieren UTF-8 sin BOM y finales LF, fijados mediante `.gitattributes`; se rechazan otros contenidos. Las migraciones nuevas añaden historial y reconstruyen el sustento documental existente sin inventar aceptaciones.

Las tres cuentas ficticias y sus contraseñas aleatorias se generan en `.local/config.json`; consultar ese archivo local para acceder. No copiar su contenido a documentación, incidencias ni control de versiones. `.local/app.env` contiene la conexión de ejecución y `.env.example` solo marcadores de configuración. No hay registro público ni gestión de usuarios en pantalla. El seed es aditivo: no sustituye contraseñas, identidades ni estados de cuentas existentes.

Para detener el clúster: `npm run db:stop`. En Windows, detener las APIs propias y ejecutar ese comando antes de repetir `npm ci`: los binarios PostgreSQL en uso bloquean sus DLL. Conservar `.local/pgdata` y su configuración. Detener la API con Ctrl+C en su terminal.

Para desarrollo con recarga, ejecutar la API con `COMPRAS_ORIGIN=http://127.0.0.1:5193` en su proceso y lanzar `npm run dev` en otra terminal. El origen admitido debe coincidir con la dirección de la interfaz; no se habilita CORS general.

## Justificaciones de diferencias

En el detalle del pedido, Administración puede inspeccionar una línea de factura, consultar sus documentos, aceptar la diferencia con motivo, revisar la fotografía histórica y reabrirla con otro motivo. El servidor recorta espacios y exige entre 1 y 1000 caracteres. Compras y Recepción consultan el mismo historial sin controles de escritura.

Los estados distinguen sin diferencia, pendiente, aceptada y aceptación que requiere revisión. Una diferencia exacta entre precios de cuatro decimales sigue siendo justificable cuando su efecto redondeado es 0,00 EUR. Aceptar conserva precios, cantidades, subtotales, documentos y pendientes; no completa ni cierra el pedido.

Una recepción o factura nueva cambia el sustento solo de las líneas que afecta. Las aceptaciones anteriores de esas líneas requieren revisión; su fotografía se conserva. La versión de decisión aumenta con cada actuación y la revisión del sustento con cada cambio documental: son controles independientes. Un replay conserva el resultado original y no añade actuaciones; la pantalla consulta después el estado actual. Ante un conflicto conserva el intento y exige preparar conscientemente una decisión con la información vigente.

## Rectificaciones documentales

Recepción anula recepciones y registra sus sustitutos; Administración hace lo mismo exclusivamente con facturas ficticias. Compras consulta documentos, cadenas, saldos e historial, sin controles de rectificación.

La anulación es íntegra, irreversible y única por documento. Exige motivo recortado de 1 a 1000 caracteres y conserva cabecera, líneas, cantidades, precios, importes y referencia. Actor autenticado, instante del servidor e identificador de operación quedan registrados en una estructura inmutable. No es una devolución física ni una compensación con cantidades negativas.

La vista active_documents define un documento activo por ausencia de anulación. Solo los activos contribuyen a recibido y facturado netos, disponibilidad, acumulados económicos, conciliación y fotografías actuales. Los anulados siguen visibles con sus importes históricos. Anular una recepción puede dejar facturas pendientes de recepción; anular una factura libera cantidad facturable sin alterar recepciones.

El sustituto es un nuevo documento del mismo proveedor, pedido y tipo, con referencia nueva y líneas válidas del pedido. Solo parte de un original ya anulado y sin sustituto directo. PostgreSQL protege relaciones, unicidad y ausencia de ciclos. Un sustituto también puede anularse y sustituirse, manteniendo una cadena sin bifurcaciones. La referencia original sigue reservada. Un fallo al registrar sustituto no reactiva el original.

Ambos pasos son explícitos y separados; no hay modalidad combinada. La interfaz muestra el estado intermedio sin sustituto y permite navegar a anterior y siguiente. La versión documental es 0 para activo, 1 para anulado sin sustituto y 2 para sustituido. La revisión operativa es el recuento creciente de cambios de sustento del pedido; ambos valores se comparan bajo cabecera bloqueada antes de actuar. Una consulta obsoleta devuelve 409 y requiere preparación consciente con datos vigentes.

Cada anulación cambia una vez el sustento de sus líneas; cada sustituto registra su propio cambio sobre sus líneas. Un documento rechazado o un replay no lo cambia. Los textos distinguen altas, anulaciones y sustituciones. Las aceptaciones activas de facturas de una línea afectada requieren revisión; otras líneas conservan su revisión.

Una factura anulada conserva todas sus diferencias y fotografías históricas sin decisiones operativas y sin nuevas aceptaciones o reaperturas. Su sustituto comienza con diferencias propias y sin aceptaciones heredadas. Se conserva el acuerdo original y la separación de cantidades, precios y decisiones.

## Ciclo operativo y listado

Compras puede cancelar un borrador o confirmado sin documentos activos, con motivo recortado de 1 a 1000 caracteres y confirmación explícita. Los confirmados con documentos históricos todos anulados también pueden cancelarse. La cancelación no borra el acuerdo ni libera referencias. Los borradores cancelados siguen siendo privados de Compras; los pedidos que llegaron a confirmarse siguen visibles a los tres perfiles.

Compras puede cerrar expresamente un confirmado cuando cada línea esté recibida y facturada exactamente y todas las diferencias de facturas activas tengan aceptación vigente. Completar cantidades solo muestra Preparado para cerrar. Una diferencia aceptada conserva el precio facturado; el total puede diferir del acuerdo. El cierre guarda actor, instante, operación, documentos, cantidades y decisiones comprobados.

Cancelado y Cerrado son terminales: permiten consulta y recuperación autorizada de resultados anteriores, pero no nuevas modificaciones, documentos, rectificaciones o decisiones. La revisión de preparación incorpora tanto sustento como actuaciones de precio; orderRevision conserva su significado documental publicado.

El listado filtra en servidor por estado y pagina con orden estable. GET /api/orders devuelve un objeto con items, total, page, pageSize, totalPages y status; admite status=all|draft|confirmed|cancelled|closed, page positivo y pageSize de 1 a 50, por defecto 20. La autorización se aplica antes de contar y paginar. La interfaz muestra páginas y recuento y conserva filtro/página al volver del detalle.

## Comprobaciones

```powershell
npm run build
npm run evidence
node scripts/check-migrations.mjs
node scripts/check-rectifications-migration.mjs
node scripts/check-order-lifecycle-migration.mjs
```

`build` incluye tipos. `evidence` ejecuta 142 pruebas con PostgreSQL real, incluidas las 117 anteriores, y crea una ruta nueva en `docs/evidence`. `npm run test:integration` ejecuta la misma batería sin guardar su salida. Antes de probar se verifican nombre de base, propietario, rol, servidor, puerto, marcador y propósito. No se vacían bases; los ejemplos usan referencias ficticias únicas. `check-migrations` contrasta las representaciones históricas, reejecuta migraciones dos veces y conserva recuentos y SHA-256 públicos; las instantáneas con datos permanecen solo en `.local` ignorado.

La interfaz se comprobó en Chrome 158 conectado mediante extensión, con los tres perfiles y anchos 1440, 768 y 375. `docs/DEMO.md` describe el recorrido. Existe además `npm run test:ui`, que exige `COMPRAS_CDP_URL` de un Chrome ya autorizado y una única pestaña en http://127.0.0.1:3194, con `node scripts/ui-server.mjs` ejecutándose. Reutiliza los pasos de justificaciones y de rectificaciones de `tests/price-decisions-ui.mjs` y `tests/document-rectifications-ui.mjs`; no abre otro navegador ni cierra el compartido. Esta variante CDP no se ejecutó: el recorrido real utilizó la conexión mediante extensión.

## Acceso y límites

Compras mantiene proveedores, referencias y borradores y confirma, cancela o cierra pedidos según sus requisitos. Recepción registra y rectifica recepciones. Administración registra y rectifica facturas ficticias y gestiona decisiones de precio. Los tres consultan pedidos confirmados, documentos, actividad y conciliación. Los borradores solo son visibles a Compras. La API verifica permisos en cada operación y antes del replay idempotente.

Sesiones persistidas en PostgreSQL, cookies HttpOnly y SameSite=Strict, vencimiento de ocho horas, hash scrypt, límite de intentos y comprobación de origen/cabecera y token CSRF. En HTTP local se utiliza `COMPRAS_SECURE_COOKIE=false`. HTTPS o `NODE_ENV=production` exigen cookie Secure. El despliegue externo queda fuera del alcance local.

La V1 queda cerrada en su alcance local. La publicación y revisión funcional de la base e06c7a8152e034574da28e945de99cc422bff13d están contrastadas; el cambio final de mantenimiento/documentación sigue sin commit. Véanse `docs/PROJECT_BRIEF.md`, `docs/DECISIONS.md` y `docs/STATUS.md`.

## Catálogo y consulta operativa

Compras busca y mantiene proveedores y referencias desde Proveedores y referencias. Puede modificar el nombre del proveedor o la descripción y desactivar o reactivar cada identidad. Proveedor de pertenencia, código y unidad permanecen estables; una corrección identificativa requiere otra referencia. No hay eliminación ni precios de catálogo. Los códigos de referencias inactivas siguen reservados.

La actividad propia de cada referencia se conserva al desactivar o reactivar su proveedor. Su disponibilidad efectiva exige ambas marcas activas. La API y los selectores de nuevos pedidos comprueban esa condición. Un pedido confirmado continúa con sus fotografías originales aunque el catálogo esté inactivo; el mantenimiento no altera cantidades, precios, moneda, documentos, sustento, aceptaciones ni cierres.

Cada elemento tiene su versión. Los cambios comparan la versión esperada, incrementan una vez y registran valores anteriores/posteriores, actor, instante del servidor y operación en catalogue_changes inmutable, junto al evento y recibo idempotente. El formulario mantiene cuerpo, destino y clave tras errores o respuesta perdida. Consultar no sustituye el intento: Preparar nueva decisión adopta los valores consultados, y el descarte de un intento pendiente es explícito.

Los borradores conservan las versiones del catálogo en draft_catalogue, independientes de orders.version. Si cambia un nombre, descripción o actividad, la confirmación exige consultar, revisar y guardar expresamente. La pantalla muestra la fotografía guardada y los valores actuales de los selectores. La interfaz envía catalogue con versiones de proveedor y referencias; se conserva como campo opcional para consumidores anteriores. La comprobación de versiones guardadas al confirmar es obligatoria para todos los consumidores.

El listado combina proveedor, búsqueda literal por número/nombre del acuerdo, estado y situación. Las situaciones pendientes usan documentos activos: pendiente de recibir, pendiente de facturar, facturado pendiente de recepción, diferencias sin aceptación vigente y preparado para cerrar. Solo se aplican a confirmados operativos. order_work comparte la preparación del cierre con la validación real y el detalle; se conservan closing_quantities y closing_prices como fuentes de cantidades y precios.

La autorización SQL precede a opciones, recuentos y páginas. Los proveedores del filtro proceden exclusivamente de pedidos autorizados y muestran su nombre acordado más reciente; Recepción y Administración no reciben el catálogo completo. Orden estable por número/identificador descendentes, página ajustada al último resultado disponible, retorno con contexto y descarte de respuestas tardías.

GET /api/orders añade supplierId opcional, q hasta 160 caracteres y situation=all|pending_receipt|pending_invoice|invoiced_unreceived|pending_price|ready_to_close. Conserva status, page y pageSize y añade suppliers al resultado. GET /api/suppliers y /api/products conservan los arrays completos para consumidores existentes; con paged=1 devuelven items/total/page/totalPages/pageSize, admiten q y activity=all|active|inactive|available, y products también supplierId. No existe un corte silencioso. PUT /api/suppliers/:id admite version y name/active; PUT /api/products/:id, version y description/active. GET de cada identidad seguido de /history consulta todo su historial de mantenimiento, solo para Compras.

Migraciones nuevas 007 y 008: actividad/versiones, historial, versiones de borradores y criterio operativo compartido; corrección posterior de la protección de identidad con ramas SQL separadas por tipo. Las migraciones ya aplicadas, incluidas 007 y sus huellas, permanecen intactas. No se modifican 001–006 ni la compatibilidad acotada de 001/002.

Comprobación del 17 de diciembre de 2026: 142/142 pruebas de integración, tipos y compilación correctos. Conservación y reejecución del catálogo: node scripts/check-catalogue-migration.mjs. En ese corte quedaron pendientes el teclado visible y la aceptación. Las verificaciones posteriores y el cierre local vigente constan en docs/STATUS.md.

## Persistencia y recuperación local

El recorrido del 18 de diciembre de 2026 comprobó reinicios reales de API/PostgreSQL, respaldo custom de ambas bases, restauración en un clúster nuevo e instalación independiente de las fuentes candidatas. Conserva cuentas, estados, acuerdos, históricos, permisos, secuencias y recibos idempotentes. Se excluyen únicamente los datos efímeros de sesiones al restaurar; las cuentas no se sustituyen ni reactivan.

Desde esta raíz, con las APIs propias detenidas:

```powershell
powershell.exe -NoProfile -File scripts/install-postgres-client.ps1
npm run recovery:verify
```

La instalación principal conserva dependencias y PGDATA. Los ensayos crean recursos privados en .local/recovery y respaldos fuera de PGDATA en .local/backups. Cada destino tiene configuración y credenciales de conexión nuevas. Se verifican directorio, servidor, puerto, identificador, marcador y propósito, y se rechaza una base poblada o ajena antes de restaurar. No se crean servicios globales ni rutas públicas de respaldo.

La regresión se ejecutó sobre la copia independiente: 142/142 correctas. Doce comprobaciones de recuperación validaron destinos/archivos inválidos y preservación del destino. La comparación inicial de restauración precede a sesiones y operaciones nuevas; una auditoría adicional de ACL comprueba también funciones, secuencias, esquema, bases y membresías.

El pendiente de teclado del 17 de diciembre quedó resuelto con Chrome visible y Windows SendInput: filtros, detalle/retorno, error y foco, edición/confirmación y cancelación con motivo/casilla. Las evidencias distinguen preparación DOM, capturas y teclas reales. Los ejecutores alternativos completos mediante CDP siguen sin ejecutarse.

[Guía de recuperación](docs/RECOVERY.md), [matriz de aceptación](docs/ACCEPTANCE.md) y [estado/evidencias](docs/STATUS.md) contienen comandos, recursos y límites. El alcance local de V1 está aceptado; queda publicar manualmente esta corrección final y su documentación. Esa publicación no representa un despliegue.

La limpieza del entorno de recuperación hereda únicamente una lista explícita de variables del sistema, conservando nombres y valores. Descarta por defecto configuración privada o ajena; cada herramienta añade después su configuración local explícita. La corrección final pasó sintaxis y 8/8 unidades, incluido un hijo real que ejecutó Node, npm y PowerShell con ese entorno. Las 142 pruebas de regresión, las 12 de recuperación y los recorridos de navegador son evidencias anteriores contrastadas, no repetidas en este cierre.

[Ficha de evidencia](docs/EVIDENCE_SHEET.md): alcance, tecnologías, decisiones y referencias de pruebas para consulta y reutilización.
