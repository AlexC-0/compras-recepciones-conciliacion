# Estado técnico

## Implementado

Recorrido React → Express → PostgreSQL con acceso real, sesiones persistidas, tres perfiles independientes, proveedores y referencias, borradores editables con versión, confirmación inmutable, recepciones y facturas parciales, consulta de documentos y actividad y conciliación por línea.

Incluye exactitud decimal, precio distinto sin compensación entre líneas, facturación anterior a recepción, control de pertenencia de referencias y líneas, referencias únicas normalizadas por proveedor/tipo, idempotencia persistente, bloqueo de cabeceras, relectura de sesión, auditoría y rollback atómico. La interfaz conserva contenido y clave del intento tras una respuesta perdida mientras la pantalla permanezca abierta y exige una decisión explícita para cambiarlo.

## Comprobaciones ejecutadas

| Comando o comprobación                     | Resultado                                                                                                                                      |
| ------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| Node, npm, Git y recursos de red           | Node 24.13.0; npm 11.6.2; Git 2.56.1; Windows 10 Home x64 10.0.19045; puertos propios 55473, 3193 y 3194 comprobados                           |
| npm install y npm ci                       | Dependencias instaladas; reinstalación desde archivo de bloqueo correcta, con PostgreSQL propio detenido                                       |
| npm run db:setup                           | Clúster propio, bases compras_dev/compras_test, roles, marcadores, migraciones y cuentas ficticias preparados                                  |
| npm run db:stop / db:start / db:migrate    | Parada y arranque propios comprobados; datos conservados e identidades verificadas                                                             |
| npm run evidence                           | 27/27 pruebas correctas contra compras_test                                                                                                    |
| npm run build                              | Tipos y compilación correctos después de reinstalar dependencias                                                                               |
| npm audit --json                           | Cero vulnerabilidades notificadas, incluidas dependencias de desarrollo, en la consulta realizada                                              |
| node scripts/check-local.mjs               | Arranque real contra compras_dev: HTML e icono 200, sesión anónima 401, acceso, consulta y salida 200; API hija detenida                       |
| Chrome conectado mediante extensión        | Recorrido de tres perfiles automatizado, borrador editado, recepción de 6, facturas de 50,00 y 26,00 EUR, esperado 25,00 y diferencia 1,00 EUR |
| Interfaz: reintento tras respuesta perdida | Dos intentos con la misma clave; un solo proveedor visible                                                                                     |
| Interfaz: permisos y errores               | Recepción excedida rechazada; escritura directa de Administración sobre proveedores 403; controles acordes con perfil                          |
| Interfaz: presentación                     | Anchos 1440, 768 y 375 sin desbordamiento global; tablas con desplazamiento horizontal; documentos ficticios y actividad consultados           |

Las pruebas de integración cubren concurrencia de recepciones 7/6 contra 10 y facturas 6/6 contra 10, idempotencia secuencial/simultánea, duplicados entre pedidos, atomicidad multilínea, fallo después de escribir y antes del commit, invalidación de sesión mientras espera, sesión expirada, CSRF, permisos de cada perfil, exactitud y límites, redondeo por línea, versión obsoleta, inmutabilidad y preparación repetible.

Evidencias principales:

- `docs/evidence/integration-2026-12-11T11-32-58.090Z-a685247f`: batería final 27/27.
- `docs/evidence/ui-2026-12-11T11-29-26-105383fc`: resultados de navegador, contraste con PostgreSQL, capturas y sus huellas.
- `docs/evidence/local-check-2026-12-11T11-39-10.671Z-d809652b`: comprobación de ejecución local real.
- `docs/evidence/ATTEMPTS.md` y directorios anteriores: ensayos corregidos conservados.

Las capturas reflejan el Chrome real, incluida su presentación oscura y un aviso externo de gestor de contraseñas. No se modificaron ajustes del navegador. Las capturas con estilo temporal produjeron rechazos CSP; se conservaron y no se relajó la política. Los errores HTTP 401/409/403 intencionados no se presentan como fallos inesperados de aplicación. Se corrigió el icono que inicialmente respondía 404.

## Revisión editorial

Revisadas las fuentes propias de API e interfaz, migraciones, herramientas, configuraciones, nombres de paquetes y recursos, cuentas y datos ficticios, textos visibles, documentación y salidas conservadas. Se usan nombres del dominio, sin códigos privados, relatos de coordinación ni firmas automáticas. Dependencias y licencias ajenas se conservan. No se revisó ninguna superficie remota porque el repositorio local no tiene remoto configurado ni commits.

## Pendiente y limitaciones

No se declara cerrada la V1. Pendientes: resolución justificada de diferencias; anulaciones y sustitutos enlazados; recálculo de resoluciones; cancelación sin documentos activos; cierre con cantidades completas y diferencias justificadas; mantenimiento adicional, filtros y navegación de pendientes; respaldo, restauración y aceptación final desde instalación limpia.

El instalador local se comprobó únicamente en Windows x64. `npm run test:ui` por CDP requiere un endpoint autorizado y no se ejecutó en esta comprobación: el recorrido real se automatizó mediante la conexión del navegador por extensión. No se ejecutó una auditoría exhaustiva de accesibilidad ni de rendimiento. No se realizaron pruebas de capacidad productiva ni despliegue externo.

Los borradores del navegador y sus claves de intento no sobreviven al cierre de la pantalla; las operaciones confirmadas y sus resultados idempotentes permanecen en PostgreSQL. El listado muestra los últimos 200 pedidos; catálogo sin mantenimiento adicional. Las cuentas se provisionan localmente y no hay interfaz administrativa.

Siguiente recorrido recomendado: resolución justificada de diferencias de precio, conservando el documento original, actor, motivo y sustento de la decisión y detectando cuándo deba revisarse por cambios posteriores.
