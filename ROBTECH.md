# Vocero en la copia de Robtech

Esta es **nuestra copia (fork)** de [Vocero CRM](https://github.com/kevinrivm/vocero-crm) (licencia MIT).
Aquí viven los cambios propios de Robtech. Este archivo es solo nuestro: no se le propone al autor.

## Cómo están organizadas las ramas

| Rama | Para qué |
|---|---|
| `main` | Idéntica a la del autor. No se toca. |
| `robtech/<versión>` (hoy `robtech/2.18.0`) | La versión del autor **más** nuestros cambios. Es la que se construye y se despliega. |
| `feat/<algo>` | Un cambio en curso. Sale de `robtech/<versión>` y vuelve a ella por PR. |

El commit que se despliega lo decide `vocero/source.env` en el repo `robtech-infra` (`VOCERO_COMMIT`).
Cambiar el código aquí **no** cambia lo que corre en dev: falta actualizar ese archivo (con su propio PR) y luego `robtech:voceroImageTag` en `cdk.json`.

Para traer una versión nueva del autor: `git fetch autor --tags`, crear `robtech/<nueva>` desde su etiqueta `v<nueva>`
y volver a aplicar nuestros cambios encima (`git cherry-pick`).

## Correr Vocero en tu máquina (Windows)

### Una sola vez

1. **Node 22 o más nuevo**: `node -v` debe decir v22 o mayor.
2. **Docker Desktop**: <https://www.docker.com/products/docker-desktop/>. Lo usamos solo para la base de datos
   (Postgres) en una "cajita", sin instalarla en Windows. Debe estar abierto (la ballena en la barra) cada vez que trabajes.
3. **pnpm** (el instalador de paquetes del proyecto, como npm): viene con Node, solo hay que activarlo:
   ```powershell
   corepack enable
   ```
   Si no tienes permisos, usa `corepack pnpm ...` en lugar de `pnpm ...` en todos los comandos de abajo.
4. Clonar y preparar, en PowerShell:
   ```powershell
   cd E:\Proyectos\Robtech
   git clone https://github.com/RobTechDevelop/vocero-crm.git
   cd vocero-crm
   git remote add autor https://github.com/kevinrivm/vocero-crm.git
   git checkout robtech/2.18.0
   pnpm install
   pnpm init-env
   ```
   `pnpm init-env` crea el archivo `.env` con contraseñas y llaves **generadas al azar** (no se imprimen).
   El `.env` no se sube a git.
5. Abre el `.env` y cambia estas dos líneas para que apunten a tu máquina:
   - En `DATABASE_URL`, el `@postgres:5432` cambia a `@localhost:5432` (deja la contraseña tal como está).
   - `APP_BASE_URL=http://localhost:3000`

   Si `pnpm doctor` dice "usuario o contraseña rechazados", revisa que no haya otro PostgreSQL instalado en
   Windows ocupando el puerto 5432 (en Servicios, algo como `postgresql-x64-17`).
6. Para ver la **agenda** (Citas) y probar sin WhatsApp real, agrega al final del `.env`:
   ```
   AGENDA=on
   WA_MOCK_ENABLED=true
   META_GRAPH_BASE_URL=http://localhost:3000/api/dev/wa-mock/graph
   OPENROUTER_BASE_URL=http://localhost:3000/api/dev/ai-mock
   OPENROUTER_API_TOKEN=test-token
   ```
   Los "mocks" son imitaciones de WhatsApp y de la IA que viven dentro de la app: puedes "recibir" mensajes
   sin un número real y sin gastar en OpenAI. Solo existen en local; en producción responden 404.

### Cada vez que trabajes

```powershell
cd E:\Proyectos\Robtech\vocero-crm
docker compose -f docker-compose.dev.yml up -d postgres   # enciende la base de datos
pnpm db:migrate                                            # pone la base al día (no pasa nada si ya lo está)
pnpm dev                                                   # http://localhost:3000
```

La primera vez, regístrate en <http://localhost:3000> (eso crea el negocio) y usa el botón
«Cargar datos de demostración» para tener contactos y conversaciones de ejemplo.
Si algo no arranca, `pnpm doctor` revisa el `.env`, la base y las carpetas, y dice qué falta.

Para apagar la base al terminar: `docker compose -f docker-compose.dev.yml stop`.
Los datos se guardan en un volumen de Docker: siguen ahí la próxima vez.

`pnpm dev` es el modo desarrollo: cada página se compila la primera vez que la abres, así que lo primero tarda
(10-30 s por página). Después va rápido y los cambios al código se ven al guardar, sin recargar.

### Simular que un cliente escribe

Conecta el número en Ajustes → WhatsApp con datos de prueba (cualquier token que no termine en `-invalid`) y luego:

```powershell
curl.exe -X POST localhost:3000/api/dev/wa-mock/inbound -H "content-type: application/json" `
  -d '{\"phoneNumberId\":\"<el del asistente>\",\"from\":\"5215511111111\",\"name\":\"Cliente Demo\",\"text\":\"hola\"}'
```

## Antes de subir un cambio

Las revisiones del proyecto (las mismas que corre GitHub):

```powershell
pnpm typecheck; pnpm lint; pnpm build; pnpm test
```

- `typecheck`: TypeScript sin errores.
- `lint`: reglas de estilo y de buenas prácticas.
- `build`: la app compila como en producción.
- `test`: pruebas unitarias (Vitest).

Además, el proyecto pide una **prueba de comportamiento**: un navegador automático (Playwright) usa la app como
lo haría una persona. Con `pnpm dev` corriendo y los mocks encendidos, por ejemplo para el calendario:

```powershell
pnpm exec playwright install chromium   # solo la primera vez
pnpm test:e2e:calendario
```

Estas pruebas crean un usuario `e2e@vocero.test` (contraseña `password-e2e-123`) y citas de prueba en tu base
local; con ese usuario también puedes entrar a ver la app. Si la primera corrida falla por "Timeout", es la
compilación de la primera vez: córrela otra vez.

Reglas del proyecto que conviene recordar (detalle en `AGENTS.md` y `CLAUDE.md`):

- Colores solo con los tokens de `src/app/globals.css` (nada de `#hex` sueltos en componentes).
- No escribir "Vocero" fijo en la interfaz: el nombre es configurable.
- No cambiar los contratos públicos (`/api/bot/*`, API v1) sin versionarlos.

## Cambios propios de Robtech

| Cambio | Rama / PR | ¿Propuesto al autor? |
|---|---|---|
| El calendario de Citas sombrea el aviso mínimo (de ahora a ahora + N h no se puede reservar); el interruptor «Mostrar aviso mínimo» lo oculta | `feat/aviso-minimo-calendario` | Sí: [kevinrivm/vocero-crm#253](https://github.com/kevinrivm/vocero-crm/pull/253) |
| Mensajes interactivos: el cerebro manda botones, lista y botón de enlace por `POST /api/bot/messages` (`interactive`), y el despacho trae `reply` con el id cuando el cliente toca uno. Ver «Mensajes interactivos» abajo | `feat/mensajes-interactivos` | Todavía no |

## Mensajes interactivos

Lo que n8n puede mandar en `POST /api/bot/messages` además de `text` (que pasa a ser el cuerpo del mensaje):

```json
{ "type": "buttons", "header": "Tu cita", "footer": "Clínica", "buttons": [{ "id": "dia_lunes", "title": "Lunes" }] }
{ "type": "list", "button": "Ver horarios", "sections": [{ "title": "Mañana", "rows": [{ "id": "h_0900", "title": "09:00", "description": "Dra. Ruiz" }] }] }
{ "type": "url", "label": "Pagar", "url": "https://..." }
```

- Límites de Meta (los revisa Vocero y responde 422 si no se cumplen): hasta 3 botones de 20 caracteres; lista con
  hasta 10 opciones en total (título 24, descripción 72); cuerpo de 1,024 caracteres (4,096 en la lista); ids y
  rótulos sin repetir. Detalle en `src/server/inbox/interactivo.ts`.
- Si el canal no tiene botones (Instagram, Messenger, TikTok) o Meta rechaza el contenido, sale como **texto con
  las opciones numeradas** y la respuesta trae `"fallback": "channel"` o `"rejected"`.
- Cuando el cliente toca un botón, el despacho a n8n trae en ese mensaje `reply: { id, title, source }`
  (`source`: `button`, `list` o `template`). `text` sigue trayendo el rótulo, como antes.
- Cómo se guarda: como los adjuntos de ubicación y contactos (`media_asset` con `payload`, tipos `interactive` e
  `interactive_reply`). **Sin migración**: no chocamos con la numeración de migraciones del autor. El `text` del
  mensaje guardado es la versión numerada, para que el Laboratorio, la búsqueda y las vistas previas sigan
  funcionando sin saber de botones.
- Prueba de punta a punta: `scripts/e2e-interactivos.mjs` (ver su encabezado para el entorno).

### Carrusel (pendiente, reservado)

`"type": "carousel"` ya es parte del contrato pero responde `422 interactive_not_supported`. Antes de programarlo
hay que decidir:

1. **Dónde viven las imágenes.** Meta las descarga de una URL pública, y las de nuestro Vocero están detrás de
   Cloudflare Access. Opciones: la web del cliente, un bucket público solo para eso, o subirlas a Meta
   (`/media`) y mandar el id (hay que confirmar que el carrusel acepta `id` además de `link`).
2. **Cómo avisa Meta del toque.** La documentación no muestra el webhook de un botón dentro de una tarjeta.
   Lo más probable es que llegue como `button_reply` (y ya se guardaría con su id), pero hay que confirmarlo con
   un teléfono real.
3. **Las reglas de Meta:** de 2 a 10 tarjetas con imagen o video; todas con el mismo tipo y número de botones
   (o un enlace, o botones de respuesta); cuerpo principal obligatorio de hasta 1,024; texto de tarjeta de hasta 160.
4. **Respaldo en texto:** una línea por tarjeta con su texto y sus opciones numeradas.

El punto de extensión es el mismo: un tipo más en `interactivoEntrada` y en `interactivoParaMeta`
(`src/server/inbox/interactivo.ts`), su forma guardada y su texto en `src/lib/interactivo.ts`, y su burbuja en
`src/components/inbox/interactivo-burbuja.tsx`.
