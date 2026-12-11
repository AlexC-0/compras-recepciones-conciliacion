# Compras, recepciones y conciliación

Aplicación local para preparar pedidos, registrar recepciones parciales y facturas ficticias y consultar su conciliación por línea. React y TypeScript, API Express y PostgreSQL real. Moneda única EUR; las facturas no tienen validez fiscal.

## Requisitos comprobados

Windows 10 Home x64 (10.0.19045), Node.js 24.13.0, npm 11.6.2 y Git 2.56.1. El archivo de bloqueo conserva las versiones instaladas. Node.js 24 pertenece a una línea LTS: https://nodejs.org/en/about/previous-releases.

La preparación incluida instala binarios PostgreSQL 18.7 para Windows x64 mediante `embedded-postgres@18.7.0-beta.19`. El sufijo beta corresponde al empaquetador; el servidor comprobado informa PostgreSQL 18.7. Docker no es necesario. El motor Docker no estaba disponible en la comprobación inicial. Otras plataformas requieren adaptar el localizador de binarios de `scripts/local-db.mjs` y comprobarlas; no se declaran verificadas.

## Instalación y ejecución

Desde esta carpeta, en PowerShell:

```powershell
npm ci
npm run db:setup
npm run build
npm start
```

Abrir http://127.0.0.1:3193. El servidor escucha exclusivamente en loopback. `db:setup` crea un clúster independiente en `.local/pgdata`, puerto 55473, bases `compras_dev` y `compras_test`, propietario `compras_owner` y rol de ejecución `compras_runtime`. Comprueba directorio, servidor, puerto e identificador antes de gestionar el clúster. No elimina bases ni datos. Las migraciones posteriores verifican identidad y huellas antes de aplicarse.

Las tres cuentas ficticias y sus contraseñas aleatorias se generan en `.local/config.json`; consultar ese archivo local para acceder. No copiar su contenido a documentación, incidencias ni control de versiones. `.local/app.env` contiene la conexión de ejecución y `.env.example` solo marcadores de configuración. No hay registro público ni gestión de usuarios en pantalla. El seed es aditivo: no sustituye contraseñas, identidades ni estados de cuentas existentes.

Para reiniciar el clúster ya configurado: `npm run db:start`. Para detenerlo: `npm run db:stop`. En Windows, detener las APIs propias y ejecutar `npm run db:stop` antes de repetir `npm ci`: los binarios PostgreSQL en uso bloquean sus DLL. Conservar `.local/pgdata` y su configuración. Detener la API con Ctrl+C en su terminal.

Para desarrollo con recarga, ejecutar la API con `COMPRAS_ORIGIN=http://127.0.0.1:5193` en su proceso y lanzar `npm run dev` en otra terminal. El origen admitido debe coincidir con la dirección de la interfaz; no se habilita CORS general.

## Comprobaciones

```powershell
npm run typecheck
npm run build
npm run evidence
npm run db:migrate
npm run seed
```

`evidence` ejecuta las pruebas HTTP e integración con PostgreSQL real y crea una ruta nueva en `docs/evidence`. `npm run test:integration` ejecuta la misma batería sin guardar su salida. Antes de probar se verifican nombre de base, propietario, rol, servidor, puerto, marcador y propósito. Solo se utiliza `compras_test`; no se vacía la base entre ejecuciones. Los datos se distinguen mediante referencias ficticias únicas.

La interfaz se comprobó en Chrome 158 conectado mediante extensión, con los tres perfiles y anchos 1440, 768 y 375. `docs/DEMO.md` describe el recorrido. Existe además `npm run test:ui`, que exige `COMPRAS_CDP_URL` de un Chrome ya autorizado y una única pestaña en http://127.0.0.1:3194, con `node scripts/ui-server.mjs` ejecutándose. No abre un navegador alternativo ni cierra el compartido. Esta variante CDP no se ejecutó en la comprobación inicial; se utilizó la conexión mediante extensión.

## Acceso y límites

Compras mantiene proveedores, referencias y borradores y confirma pedidos. Recepción registra únicamente recepciones. Administración registra únicamente facturas ficticias. Los tres consultan pedidos confirmados, documentos, actividad y conciliación. Los borradores solo son visibles a Compras. La API verifica permisos en cada operación y antes de un replay idempotente.

Sesiones persistidas en PostgreSQL, cookies HttpOnly y SameSite=Strict, vencimiento de ocho horas, hash scrypt de contraseñas, límite de intentos y comprobación de origen/cabecera y token CSRF. En HTTP local se utiliza `COMPRAS_SECURE_COOKIE=false`. HTTPS o `NODE_ENV=production` exigen cookie Secure. El despliegue externo y su infraestructura no forman parte de esta entrega.

La implementación no cierra la V1. Siguen pendientes resoluciones justificadas, anulaciones, sustituciones, cancelación y cierre de pedidos, mantenimiento adicional, respaldo, restauración y aceptación desde instalación limpia. Véanse `docs/PROJECT_BRIEF.md`, `docs/DECISIONS.md` y `docs/STATUS.md`.
