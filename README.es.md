# StreamTwice

**Detecta el error de los chats con streaming en que una reconexión muestra «HolaHola mundo» y ejecuta dos veces la misma acción.**

[English](README.md)

![demo de streamtwice en la terminal](docs/demo.gif)

StreamTwice es un banco de pruebas local y determinista para interfaces de chat que reciben la
respuesta por Server-Sent Events (SSE). Reproduce una conversación guionada con eventos numerados,
corta la conexión justo donde le pidas, hace que el servidor repita eventos al reconectar (como hacen
muchos servidores reales) y evalúa cada cliente según lo que vería la persona:

- el texto visible final,
- la cantidad de mensajes,
- el contador de acciones en la interfaz **y** los efectos que el servidor ejecutó de verdad,
- si el indicador de carga se detuvo, y si un corte definitivo termina en un error recuperable.

Cuando un cliente falla, StreamTwice puede reducir el guion al caso más corto que sigue fallando,
ejecutando de verdad cada candidato. Sin APIs de modelos, sin red fuera de `127.0.0.1`, sin cuentas.

```text
$ streamtwice run --scenario reconnect --cut-after 2
StreamTwice 0.1.0 · scenario "reconnect" (cut after event 2, server repeats everything) · observer node
Expected: "Hola mundo" · 1 message(s) · 1 action(s) · status done

✗ FAIL  buggy: "HolaHola mundo\n" · 2 message(s) · counter 1 (server 1) · loading false · 2 connection(s)
        Visible text: expected "Hola mundo", got "HolaHola mundo\n"
        Number of messages: expected 1, got 2
✓ PASS  fixed: "Hola mundo" · 1 message(s) · counter 1 (server 1) · loading false · 2 connection(s)

Result: FAIL (1 of 2 client(s) failed)
```

(Salida real de este repositorio. Código de salida 1, porque un cliente falló. La herramienta escribe en inglés.)

## Por qué existe

Retomar un stream SSE parece fácil: se envía `Last-Event-ID` y se sigue. En la práctica los
servidores repiten eventos, los clientes agregan todo lo que llega, y un «arreglo» que descarta texto
repetido también descarta texto repetido legítimo («ja» + «ja» queda en «ja»). Lo peor es el efecto:
un evento «agregar al carro» o «reservar hora» que se repite se ejecuta dos veces.

Los servidores que imitan un LLM sirven para probar el caso feliz y los errores del proveedor. Los
proxies que inyectan fallas de red cortan una conexión TCP. Ninguno sabe qué evento ya vio la persona,
qué debería quedar en pantalla ni cuántas veces se ejecutó un efecto. StreamTwice calcula el estado
final esperado a partir del propio guion (ids de evento únicos, ids de acción distintos) y compara la
interfaz y el servidor con ese estado.

## Instalación

Requisitos: Node.js 22.12 o superior y npm.

```bash
git clone https://github.com/victorbarrera1/streamtwice.git
cd streamtwice
npm ci
npm run build
npm link            # opcional: deja `streamtwice` y `streamtwice-mcp` en tu PATH
```

El observador por defecto ejecuta la lógica del cliente en Node contra el servidor SSE local real, así
que no necesita navegador. Para observar la página real en Chromium con Playwright:

```bash
npx playwright install chromium
streamtwice run --scenario reconnect --observer browser
```

## Uso

```bash
streamtwice list                                    # escenarios y clientes incluidos
streamtwice run --scenario reconnect --cut-after 2  # el caso de la especificación
streamtwice run --scenario terminal --client all --minimize
streamtwice run --config examples/scenarios/two-replies-tool-call.json --format json
streamtwice run --scenario action-replay --timeline timeline.json --report report.md
streamtwice serve                                   # página lado a lado: buggy vs fixed, en cámara lenta
streamtwice schema                                  # JSON Schema de los archivos de escenario
```

### Escenarios incluidos

| Escenario | Qué pasa | Qué detecta |
|---|---|---|
| `healthy` | Sin fallas | Falsas alarmas |
| `reconnect` | Corte después de «Hola», el servidor repite todo | Texto y mensajes duplicados |
| `resume` | Mismo corte, el servidor respeta `Last-Event-ID` | Muestra que el error necesita un servidor que repita |
| `action-replay` | Corte justo después del evento de acción | Un efecto ejecutado dos veces |
| `identical-chunks` | «ja» + «ja» con ids distintos, y luego repetición | Arreglos que deduplican por texto |
| `duplicate-action-id` | El mismo `actionId` en dos eventos | Acciones que no son idempotentes |
| `terminal` | Corte y cada reconexión recibe HTTP 503 | Carga infinita, sin forma de reintentar |

### Clientes

- `buggy`: agrega cada evento y ejecuta cada acción; al rendirse sigue cargando.
- `fixed`: deduplica por id de evento e id de acción, retoma con `Last-Event-ID`, deja de cargar y ofrece Reintentar.
- `text-dedupe`: un arreglo equivocado pero creíble, que descarta texto idéntico consecutivo.

### Códigos de salida

| Código | Significado |
|---|---|
| 0 | Todos los clientes pasaron |
| 1 | Al menos un cliente falló una comprobación |
| 2 | Error de uso o de escenario |
| 3 | No concluyente (por ejemplo, falta Chromium con `--observer browser`) |
| 4 | Error interno |

La salida JSON (`--format json`) lleva `schemaVersion: 1`. Detalle en [docs/output.md](docs/output.md).

## Servidor MCP

`streamtwice-mcp` es un servidor MCP local por stdio que usa el mismo motor que la CLI. Los registros
van a stderr; stdout solo lleva mensajes MCP. Herramientas:

- `run_stream_case`: `scenario` o `config` en línea, `cutAfter`, `clients`, `minimize`, `includeTimeline`.
- `list_scenarios`.

Los archivos de configuración de cada cliente están en [examples/clients](examples/clients).
Reemplaza `/ABSOLUTE/PATH/TO/streamtwice` por la carpeta donde clonaste el proyecto.

**Claude Code** (`.mcp.json` en la raíz del proyecto)

```json
{ "mcpServers": { "streamtwice": { "type": "stdio", "command": "node", "args": ["/ABSOLUTE/PATH/TO/streamtwice/dist/node/mcp.js"] } } }
```

**OpenAI Codex** (`.codex/config.toml`, en proyectos de confianza)

```toml
[mcp_servers.streamtwice]
command = "node"
args = ["/ABSOLUTE/PATH/TO/streamtwice/dist/node/mcp.js"]
```

**Cursor** (`.cursor/mcp.json`)

```json
{ "mcpServers": { "streamtwice": { "type": "stdio", "command": "node", "args": ["/ABSOLUTE/PATH/TO/streamtwice/dist/node/mcp.js"] } } }
```

**Google Antigravity** (`.agents/mcp_config.json` en el espacio de trabajo)

```json
{ "mcpServers": { "streamtwice": { "command": "node", "args": ["/ABSOLUTE/PATH/TO/streamtwice/dist/node/mcp.js"] } } }
```

### Compatibilidad con clientes

| Cliente | Estado | Evidencia |
|---|---|---|
| Protocolo MCP (cliente oficial del SDK de TypeScript) | Verificado | `npm run test:mcp`: initialize, `tools/list`, `tools/call` por stdio |
| Claude Code | No verificado | La configuración sigue el formato documentado de `.mcp.json`; no se probó en una instalación real |
| OpenAI Codex | No verificado | Sigue el formato documentado `mcp_servers`; no se probó |
| Cursor | No verificado | Sigue el formato documentado de `.cursor/mcp.json`; no se probó |
| Google Antigravity | No verificado | Sigue el formato documentado de `.agents/mcp_config.json`; no se probó |

Una prueba de protocolo demuestra el protocolo, no un cliente en particular.

## Limitaciones

- Evalúa los tres clientes de referencia incluidos. Apuntarlo a tu propia página de chat es lo
  siguiente en la hoja de ruta; hoy sirve para ver los modos de falla, probar cambios en la lógica de
  referencia o copiar el enfoque del cliente `fixed`.
- El observador de navegador (Playwright + Chromium) y la página lado a lado de `serve` están
  implementados, pero no se ejecutaron en un navegador en el entorno donde se construyó 0.1.0, porque
  ahí no se pudo descargar Chromium. La lógica de la página se prueba en Node con un elemento raíz
  simulado; la CI instala Chromium y ejecuta `npm run demo:browser`.
- Solo SSE sobre `fetch` con `Last-Event-ID`. WebSockets quedan fuera por ahora.

## Desarrollo

```bash
npm ci
npm run build
npm test            # pruebas unitarias y de integración (servidor HTTP local real)
npm run demo        # ejecuta cada escenario de aceptación; sale con 0 solo si todos los veredictos son correctos
npm run test:mcp    # prueba del protocolo MCP por stdio
npm run demo:browser  # la misma demo observada en Chromium (necesita `npx playwright install chromium`)
```

Más: [docs/architecture.md](docs/architecture.md), [docs/scenarios.md](docs/scenarios.md),
[CONTRIBUTING.md](CONTRIBUTING.md), [hoja de ruta](docs/roadmap.md).

## Licencia

MIT, ver [LICENSE](LICENSE).
