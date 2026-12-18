# Ficha de evidencia — Compras, recepciones y conciliación

## Problema y usuarios

Seguir lo pedido, recibido y facturado parcialmente, explicar diferencias de precio y conservar los originales de cada rectificación. Tres perfiles autenticados separan funciones: Compras prepara y completa pedidos, Recepción registra recepciones y Administración registra facturas ficticias y justifica diferencias.

## Implementación y alcance

Aplicación local con catálogo versionado, acuerdos congelados, documentos parciales, conciliación por línea, decisiones con fotografía histórica, anulación/sustitución, cancelación/cierre, filtros y auditoría. V1 aceptada localmente sobre e06c7a8152e034574da28e945de99cc422bff13d; la corrección final del entorno y documentación permanece pendiente de publicación manual.

## Tecnologías y decisiones

React, TypeScript y Vite; Node.js y Express; PostgreSQL real con pg; decimal.js, Zod y pruebas con node:test. Herramientas locales de respaldo/restauración y teclado Windows.

- NUMERIC y cadenas decimales: cantidades con tres decimales, precios con cuatro e importes con dos; redondeo por línea con empate alejándose de cero.
- Autorización en servidor antes del replay; bloqueos de clave/cabecera y una transacción para documento, auditoría y resultado idempotente.
- Originales e históricos inmutables; anulación y sustituto explícitos; consulta vigente separada del resultado original.
- Respaldo custom y comparación de datos/ACL/secuencias antes de continuar en un destino nuevo. Las sesiones no se reactivan al restaurar.
- Entorno de herramientas con lista explícita de variables del sistema permitidas y configuración añadida expresamente.

## Pruebas y referencias

- Regresión independiente: 142/142; [recibo](evidence/recovery-2026-12-18T13-47-36.316Z-14d14730/independent-regression/run.json).
- Recuperación y rechazos: 12/12; [recibo](evidence/recovery-safety-2026-12-18T14-27-42.852Z/run.json).
- Reinicios reales, respaldo/restauración de ambas bases, permisos, sesiones, secuencias, replay e instalación limpia: [matriz consolidada](ACCEPTANCE.md).
- Interfaz y teclado visible en ambas instalaciones: [registro](evidence/recovery-interface-2026-12-18T14-14-36.191Z/run.json).
- Corrección final: sintaxis y 8/8 unidades, incluido hijo real con Node, npm y PowerShell; [recibo](evidence/local-acceptance-2026-12-18T15-25-29.698Z-230b8a56/run.json). Las baterías anteriores no se repitieron para este cambio.

## Límites

Windows x64 local; EUR; facturas ficticias sin validez fiscal. Sin pagos, contabilidad completa o ERP externo, usuarios de producción ni capacidad no medida. Sin despliegue externo ni auditoría exhaustiva de accesibilidad/rendimiento. Ejecutores alternativos completos CDP no ejecutados; recorridos reales por la conexión disponible y teclado Windows documentados.

## Repositorio

https://github.com/AlexC-0/compras-recepciones-conciliacion

## Texto para portfolio

Aplicación local de compras, recepciones y conciliación con tres perfiles, documentos parciales y rectificaciones trazables. PostgreSQL mantiene acuerdos, auditoría e idempotencia transaccional; los importes usan decimales exactos. La aceptación documenta 142 pruebas de regresión, recuperación real de ambas bases e instalación independiente. Alcance local sin integración fiscal ni despliegue productivo.

## Posibles puntos para CV

- Proyecto de aplicación web con React, TypeScript, Express y PostgreSQL: pedidos, recepciones y conciliación por línea.
- Evidencia técnica de autorización por perfiles, concurrencia, idempotencia, decimales exactos y auditoría inmutable.
- Validación local documentada: 142 pruebas de regresión, respaldo/restauración e instalación independiente.

Estos puntos describen el proyecto y sus evidencias; no acreditan experiencia profesional ni dominio personal de las tecnologías.

## Pregunta de entrevista e idea de publicación

Pregunta: ¿Cómo impedir que un reintento tras una respuesta perdida duplique una recepción mientras otra operación cambia el pedido, conservando autorización y resultado original?

Idea: explicar un caso ficticio de respuesta perdida y recuperación idempotente, con diagrama de bloqueos/transacción y sus pruebas, distinguiendo resultado histórico y consulta vigente. Propuesta de contenido; sin publicación realizada.
