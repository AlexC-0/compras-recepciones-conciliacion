# Compras, recepciones y conciliación

Aplicación local para preparar pedidos, registrar recepciones parciales y facturas ficticias, conciliar cada línea y justificar diferencias de precio. React y TypeScript, API Express y PostgreSQL real. Moneda única EUR; las facturas no tienen validez fiscal.

## Requisitos comprobados

Windows 10 Home x64 (10.0.19045), Node.js 24.13.0, npm 11.6.2 y Git 2.56.1. El archivo de bloqueo conserva las versiones instaladas. No se modificaron dependencias para incorporar las justificaciones.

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

## Comprobaciones

```powershell
npm run build
npm run evidence
node scripts/check-migrations.mjs
```

`build` incluye tipos. `evidence` ejecuta 52 pruebas con PostgreSQL real, incluidas las 27 anteriores, y crea una ruta nueva en `docs/evidence`. `npm run test:integration` ejecuta la misma batería sin guardar su salida. Antes de probar se verifican nombre de base, propietario, rol, servidor, puerto, marcador y propósito. No se vacían bases; los ejemplos usan referencias ficticias únicas. `check-migrations` contrasta las representaciones históricas, reejecuta migraciones dos veces y conserva recuentos y SHA-256 públicos; las instantáneas con datos permanecen solo en `.local` ignorado.

La interfaz se comprobó en Chrome 158 conectado mediante extensión, con los tres perfiles y anchos 1440, 768 y 375. `docs/DEMO.md` describe el recorrido. Existe además `npm run test:ui`, que exige `COMPRAS_CDP_URL` de un Chrome ya autorizado y una única pestaña en http://127.0.0.1:3194, con `node scripts/ui-server.mjs` ejecutándose. Reutiliza los pasos de justificaciones de `tests/price-decisions-ui.mjs`; no abre otro navegador ni cierra el compartido. Esta variante CDP no se ejecutó: el recorrido real utilizó la conexión mediante extensión.

## Acceso y límites

Compras mantiene proveedores, referencias y borradores y confirma pedidos. Recepción registra recepciones. Administración registra facturas ficticias y decisiones de precio. Los tres consultan pedidos confirmados, documentos, actividad y conciliación. Los borradores solo son visibles a Compras. La API verifica permisos en cada operación y antes del replay idempotente.

Sesiones persistidas en PostgreSQL, cookies HttpOnly y SameSite=Strict, vencimiento de ocho horas, hash scrypt, límite de intentos y comprobación de origen/cabecera y token CSRF. En HTTP local se utiliza `COMPRAS_SECURE_COOKIE=false`. HTTPS o `NODE_ENV=production` exigen cookie Secure. El despliegue externo queda fuera del alcance local.

La V1 sigue abierta: quedan anulaciones y sustitutos trazables, cancelación y cierre de pedidos, mantenimiento adicional, respaldo, restauración y aceptación desde instalación limpia. Véanse `docs/PROJECT_BRIEF.md`, `docs/DECISIONS.md` y `docs/STATUS.md`.
