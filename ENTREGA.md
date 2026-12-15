# Entrega: StreamTwice 0.1.0

## Estado

Listo para revisión, **no publicado**. Repositorio git local con `main`, `develop`, ramas `feature/*`,
`release/0.1.0` y tag local `v0.1.0`. No se creó repositorio en GitHub ni se publicó en npm: eso espera
tu autorización.

Qué hace: banco de pruebas local y determinista para chats con streaming por SSE. Corta la conexión
donde se le pide, hace que el servidor repita eventos al reconectar y evalúa tres clientes de referencia
(con error, corregido y con un arreglo equivocado) por texto visible, cantidad de mensajes, contador de
acciones (en pantalla y en el servidor) e indicador de carga. Entrega una línea de tiempo JSON, un
reporte legible y el caso más corto comprobado que reproduce el problema. Sin APIs de modelos.

## Comandos

```bash
npm ci
npm run build
npm test
npm run demo
npm run test:mcp
npm run demo:browser                                # requiere: npx playwright install chromium
node dist/node/cli.js run --scenario reconnect --cut-after 2
node dist/node/mcp.js                               # servidor MCP por stdio
```

## Versiones usadas

Node v22.23.5, npm 10.9.9, Linux. TypeScript 5.9.3, Vitest 5.1.2, Playwright 1.66.0,
@modelcontextprotocol/sdk 1.32.2, zod 4.6.7. `npm audit`: 0 vulnerabilidades.

## Resultados (ejecutados desde una copia limpia sacada de git, el 15 dic 2026)

| Paso | Resultado |
|---|---|
| `npm ci` | 137 paquetes instalados |
| `npm run build` | sin errores (TypeScript estricto) |
| `npm test` | 13 archivos, **61 pruebas pasan**, 0 fallan |
| `npm run demo` | 6 escenarios, 14 veredictos, todos correctos; código de salida 0 |
| `npm run test:mcp` | initialize, tools/list y tools/call correctos; código de salida 0 |
| `npm run demo:browser` | **no concluyente** (código 3): Chromium no se pudo descargar en este entorno |
| `streamtwice run --scenario reconnect --cut-after 2` | buggy falla, fixed pasa; código de salida 1 |

Criterios de aceptación de la especificación (observador Node, contra el servidor HTTP local real):

| Criterio | Resultado |
|---|---|
| Corte después de «Hola»: el cliente corregido termina con un solo «Hola mundo» y el con error muestra la duplicación | Cumple: fixed «Hola mundo», buggy «HolaHola mundo» + un mensaje vacío |
| Dos eventos legítimos con texto idéntico e ids distintos se conservan | Cumple: fixed «jaja!»; el arreglo por texto queda en «ja!» y se marca como falla |
| Repetir el mismo ID de acción no incrementa dos veces el contador corregido | Cumple: fixed 1, buggy 2 (en pantalla y en el servidor) |
| Corte definitivo: el chat deja de cargar y muestra un error recuperable | Cumple: fixed deja de cargar y ofrece Reintentar; buggy sigue cargando |
| Tiempo máximo por escenario | 5000 ms por defecto, configurable con `--timeout` o `timeoutMs` |

Minimizador (ejecuciones reales): reconnect 6→2 eventos en 6 ejecuciones; terminal 6→2 en 6;
identical-chunks con text-dedupe 6→3 en 9; duplicate-action-id 6→2 en 11.

## Evidencias

En `proyectos/streamtwice/evidencia/` (carpeta local, ignorada por git y fuera del ZIP):

- `pruebas.txt`, `demo.txt`, `mcp.txt`, `demo-browser.txt`
- `cli-reconnect.txt`, `cli-terminal.txt`
- `cli-action-replay.json`, `timeline-action-replay.json`, `reporte-action-replay.md`

## Compatibilidad por cliente

| Cliente | Versión | Sistema | Detecta la herramienta | Resultado de la llamada | Evidencia | Estado |
|---|---|---|---|---|---|---|
| Cliente MCP del SDK oficial (TypeScript) | SDK 1.32.2 | Linux | Sí (`list_scenarios`, `run_stream_case`) | Correcto | `evidencia/mcp.txt` | Verificado (solo protocolo) |
| Claude Code | - | - | No probado | No probado | Config `examples/clients/claude-code/.mcp.json` | Pendiente |
| OpenAI Codex | - | - | No probado | No probado | Config `examples/clients/codex/.codex/config.toml` | Pendiente |
| Cursor | - | - | No probado | No probado | Config `examples/clients/cursor/.cursor/mcp.json` | Pendiente |
| Google Antigravity | - | - | No probado | No probado | Config `examples/clients/antigravity/.agents/mcp_config.json` | Pendiente |

Los cuatro formatos se revisaron contra la documentación de cada cliente (15 dic 2026) y una prueba
comprueba que los archivos se leen bien y apuntan al servidor. Ninguno de los cuatro clientes se ejecutó.

## Limitaciones

- Evalúa los tres clientes de referencia incluidos; todavía no se puede apuntar a una página de chat propia.
- El observador de navegador y la página lado a lado de `streamtwice serve` están implementados pero no
  se ejecutaron en un navegador aquí (Chromium no se pudo descargar). La CI los ejecuta con Chromium.
- Solo SSE sobre `fetch` con `Last-Event-ID`; sin WebSockets.

## Próxima tarea pendiente

Correr `npm run demo:browser` en un equipo con Chromium (o en la CI de GitHub tras publicar) y abrir
`streamtwice serve` para confirmar la página lado a lado. Después, probar la configuración MCP en al
menos un cliente real y anotar el resultado en la tabla de compatibilidad.

## Publicación (cuando la autorices)

- Descripción corta para GitHub: *Catch duplicated text and repeated side effects when a streaming (SSE)
  chat reconnects. Local, deterministic test bench with CLI and MCP server.*
- Topics: `sse`, `server-sent-events`, `streaming`, `chat-ui`, `reconnect`, `idempotency`, `testing`,
  `playwright`, `mcp`, `typescript`.
- Licencia propuesta: MIT.
- Pasos: crear `victorbarrera1/streamtwice`, subir `main`, `develop` y el tag `v0.1.0`.

## Guion de demo (20 segundos)

Requiere Chromium (la página no se probó en un navegador en este entorno).

1. (0–4 s) Terminal: `streamtwice serve --scenario action-replay`. Abrir la dirección que imprime.
2. (4–10 s) Se ven los dos chats lado a lado escribiendo «Hola mundo» y ejecutando la acción de agregar al carro.
   El stream se corta justo después de la acción.
3. (10–16 s) Al reconectar, el chat con error muestra «Hola mundoHola mundo» y su contador en 2;
   señalar la frase repetida. El corregido muestra un solo «Hola mundo» y el contador en 1.
4. (16–20 s) Volver a la terminal: `streamtwice run --scenario action-replay` y mostrar el veredicto:
   el servidor ejecutó la acción 2 veces con el cliente con error y 1 vez con el corregido.

Versión solo con terminal (probada aquí): `streamtwice run --scenario reconnect --cut-after 2` y luego
`streamtwice run --scenario action-replay`.

## Primera tarea para quien quiera contribuir

Agregar un escenario en que el servidor reconecta con ids **nuevos** para texto ya enviado (reinicio del
servidor), decidir qué debe esperar el oráculo y probarlo en `test/engine.test.ts`.

## Hoja de ruta

Ver `docs/roadmap.md`: probar tu propio chat (`--url`), modo proxy hacia un endpoint real, más fallas
(tramas a medias, ids desordenados), clientes de referencia de Vercel AI SDK y `EventSource`, grabar
un stream real como escenario, WebSockets.
