/**
 * Self-test E2E de comportamiento — Robtech: mensajes interactivos.
 *
 * El cerebro manda botones, lista y botón de enlace por `/api/bot/messages`;
 * el cliente los toca y el despacho trae `reply` con el identificador. Hace
 * de cerebro el cerebro falso compartido (`scripts/lib/cerebro-falso.mjs`),
 * que aquí solo acusa y registra: el guion contesta a mano.
 *
 * Comprueba, contra la app real y los mocks:
 *  - lo que viaja a Graph (wa-mock outbox) para cada tipo;
 *  - lo que queda en el hilo: `type: "interactive"`, el adjunto con la
 *    estructura y el texto numerado;
 *  - los 422 (límites de Meta y el carrusel reservado);
 *  - Meta rechaza el contenido → sale como texto numerado (`fallback`);
 *  - un canal sin botones (Messenger) → texto numerado (`fallback: channel`);
 *  - el toque del cliente (botón, fila de lista y botón de plantilla) llega
 *    al despacho con `reply`;
 *  - la burbuja en la bandeja (Playwright).
 *
 * Uso: app corriendo con WA_MOCK_ENABLED=true, META_GRAPH_BASE_URL → wa-mock,
 * BOT_API_KEY, BRAIN_DISPATCH_URL=http://127.0.0.1:3261/vocero/dispatch,
 * AGENT_COALESCE_MS=1500, AGENT_COALESCE_LARGO_MS=1500 y CHANNELS con
 * messenger (si no, ese caso se salta). El guion, con el mismo entorno:
 *   node --env-file=.env scripts/e2e-interactivos.mjs
 * Sale con código 1 si algún check falla.
 */
import { chromium } from "playwright";
import { apagarAgente, encenderAgente, levantarCerebroFalso, urlDelDespacho } from "./lib/cerebro-falso.mjs";

const BASE = process.env.APP_BASE_URL ?? "http://localhost:3000";
const BOT_KEY = process.env.BOT_API_KEY ?? "";
const VERIFY_TOKEN = process.env.META_WEBHOOK_VERIFY_TOKEN ?? "";
const CHANNELS = (process.env.CHANNELS ?? "").split(",").map((c) => c.trim());
const PN = "PN-E2E-1";
const RUN = Date.now().toString(36);
const DIGITOS = String(Date.now() % 1_000_000).padStart(6, "0");
const TEL = `52155${DIGITOS}77`;
const NOMBRE = `Cliente botones ${RUN}`;

let cookie = "";
let failures = 0;
let checks = 0;
function ok(name, cond, extra = "") {
  checks++;
  if (cond) console.log(`  OK  ${name}`);
  else {
    failures++;
    console.log(`  FAIL ${name}${extra ? ` — ${extra}` : ""}`);
  }
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function hasta(cond, ms = 15000, paso = 250) {
  const fin = Date.now() + ms;
  for (;;) {
    const v = await cond();
    if (v) return v;
    if (Date.now() > fin) return null;
    await sleep(paso);
  }
}

async function api(path, opts = {}) {
  const res = await fetch(`${BASE}${path}`, {
    ...opts,
    headers: {
      "content-type": "application/json",
      origin: BASE,
      ...(cookie ? { cookie } : {}),
      ...(opts.headers ?? {}),
    },
  });
  const setCookie = res.headers.getSetCookie?.() ?? [];
  if (setCookie.length) cookie = setCookie.map((c) => c.split(";")[0]).join("; ");
  let json = null;
  try {
    json = await res.clone().json();
  } catch {}
  return { res, json };
}
const bot = (path, body) =>
  fetch(`${BASE}${path}`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-api-key": BOT_KEY },
    body: JSON.stringify(body),
  }).then(async (r) => ({ status: r.status, json: await r.json().catch(() => null) }));

let n = 0;
const entrante = (extra) =>
  api("/api/dev/wa-mock/inbound", {
    method: "POST",
    body: JSON.stringify({ phoneNumberId: PN, from: TEL, name: NOMBRE, waMessageId: `wamid.inter.${RUN}.${++n}`, ...extra }),
  });
const outbox = async () => (await fetch(`${BASE}/api/dev/wa-mock/outbox`).then((r) => r.json())).outbox ?? [];
const mensajes = async (convId) => (await api(`/api/conversations/${convId}/messages`)).json?.messages ?? [];

/** El último despacho que trae ese texto del cliente. */
const despachoCon = (cerebro, texto) =>
  hasta(
    () =>
      [...cerebro.estado.recibidos]
        .reverse()
        .map((r) => r.evento)
        .find((e) => e?.messages?.some((m) => m.text === texto)),
    20000
  );

async function main() {
  const url = urlDelDespacho();
  const cerebro = await levantarCerebroFalso({ base: BASE, botKey: BOT_KEY, url, responder: "ninguna" });
  const browser = await chromium.launch();
  try {
    await guion(cerebro, browser);
  } finally {
    if (cookie) await apagarAgente(api).catch(() => {});
    await cerebro.apagar().catch(() => {});
    await browser.close();
  }
  console.log(`\n${checks - failures}/${checks} checks en verde`);
  process.exit(failures > 0 ? 1 : 0);
}

async function guion(cerebro, browser) {
  console.log("== Setup ==");
  let su = await api("/api/auth/sign-in/email", {
    method: "POST",
    body: JSON.stringify({ email: "e2e@vocero.test", password: "password-e2e-123" }),
  });
  if (!su.res.ok) {
    su = await api("/api/auth/sign-up/email", {
      method: "POST",
      body: JSON.stringify({ email: "e2e@vocero.test", password: "password-e2e-123", name: "Operador E2E" }),
    });
  }
  ok("login del operador", su.res.ok, String(su.res.status));
  await api("/api/settings/whatsapp", {
    method: "PUT",
    body: JSON.stringify({ wabaId: "WABA-E2E", phoneNumberId: PN, token: "tok-e2e" }),
  });
  const on = await encenderAgente(api);
  ok("el Agente se enciende con el cerebro falso", on.res.ok, String(on.res.status));

  await entrante({ text: `Hola, quiero una cita ${RUN}` });
  const conv = await hasta(async () =>
    ((await api("/api/conversations")).json?.conversations ?? []).find((c) => c.contact?.name === NOMBRE)
  );
  ok("hay conversación de WhatsApp", Boolean(conv));
  if (!conv) return;

  console.log("\n== El cerebro manda botones, lista y botón de enlace ==");
  const enviar = async (text, interactive) => {
    const antes = (await outbox()).length;
    const r = await bot("/api/bot/messages", { conversationId: conv.id, text, interactive });
    const salida = (await outbox()).slice(antes);
    return { r, salida };
  };

  const b = await enviar("¿Qué día te acomoda?", {
    type: "buttons",
    header: "Tu cita",
    footer: "Clínica Sonrisa",
    buttons: [
      { id: "dia_lunes", title: "Lunes" },
      { id: "dia_martes", title: "Martes" },
    ],
  });
  ok("botones → 200 sin fallback", b.r.status === 200 && b.r.json?.messageId && !b.r.json?.fallback, JSON.stringify(b.r));
  const gb = b.salida[0]?.body;
  ok(
    "a Graph: type interactive / button con sus dos reply",
    gb?.type === "interactive" &&
      gb.interactive?.type === "button" &&
      gb.interactive.action?.buttons?.map((x) => x.reply?.id).join() === "dia_lunes,dia_martes" &&
      gb.interactive.header?.text === "Tu cita" &&
      gb.interactive.footer?.text === "Clínica Sonrisa",
    JSON.stringify(gb)
  );
  const mb = (await mensajes(conv.id)).find((m) => m.id === b.r.json?.messageId);
  ok(
    "en el hilo: type interactive, adjunto con la estructura y texto numerado",
    mb?.type === "interactive" &&
      mb.media?.kind === "interactive" &&
      mb.media.payload?.buttons?.length === 2 &&
      mb.text === "*Tu cita*\n\n¿Qué día te acomoda?\n\n1. Lunes\n2. Martes\n\n_Clínica Sonrisa_" &&
      mb.aiGenerated === true,
    JSON.stringify(mb)
  );

  const l = await enviar("Elige un horario", {
    type: "list",
    button: "Ver horarios",
    sections: [
      { title: "Mañana", rows: [{ id: "h_0900", title: "09:00", description: "Con la Dra. Ruiz" }, { id: "h_1000", title: "10:00" }] },
      { title: "Tarde", rows: [{ id: "h_1600", title: "16:00" }] },
    ],
  });
  const gl = l.salida[0]?.body?.interactive;
  ok(
    "lista → a Graph type list con button y 2 secciones",
    l.r.status === 200 && gl?.type === "list" && gl.action?.button === "Ver horarios" && gl.action?.sections?.length === 2,
    JSON.stringify(l.r)
  );

  const u = await enviar("Aquí puedes pagar tu anticipo", { type: "url", label: "Pagar", url: "https://pago.ejemplo.test/abc" });
  const gu = u.salida[0]?.body?.interactive;
  ok(
    "enlace → a Graph type cta_url",
    u.r.status === 200 && gu?.type === "cta_url" && gu.action?.parameters?.url === "https://pago.ejemplo.test/abc",
    JSON.stringify(u.r)
  );

  console.log("\n== Lo que no se manda ==");
  const antes422 = (await outbox()).length;
  const cuatro = await bot("/api/bot/messages", {
    conversationId: conv.id,
    text: "x",
    interactive: { type: "buttons", buttons: [1, 2, 3, 4].map((i) => ({ id: `b${i}`, title: `B${i}` })) },
  });
  ok("4 botones → 422", cuatro.status === 422, JSON.stringify(cuatro));
  const largo = await bot("/api/bot/messages", {
    conversationId: conv.id,
    text: "x",
    interactive: { type: "buttons", buttons: [{ id: "a", title: "Un rótulo demasiado largo" }] },
  });
  ok("rótulo de más de 20 → 422", largo.status === 422, JSON.stringify(largo));
  const car = await bot("/api/bot/messages", { conversationId: conv.id, text: "x", interactive: { type: "carousel", cards: [] } });
  ok("carrusel → 422 interactive_not_supported", car.status === 422 && car.json?.error?.code === "interactive_not_supported", JSON.stringify(car));
  ok("ninguno de esos llegó a Graph", (await outbox()).length === antes422);

  console.log("\n== Meta rechaza el contenido → texto numerado ==");
  const rech = await enviar("¿Confirmas?", {
    type: "buttons",
    buttons: [
      { id: "rechaza-interactivo", title: "Sí" },
      { id: "no", title: "No" },
    ],
  });
  ok("200 con fallback: rejected", rech.r.status === 200 && rech.r.json?.fallback === "rejected", JSON.stringify(rech.r));
  ok(
    "a Graph sale el texto numerado (el interactivo no pasó)",
    rech.salida.length === 1 && rech.salida[0]?.type === "text" && rech.salida[0]?.body?.text?.body === "¿Confirmas?\n\n1. Sí\n2. No",
    JSON.stringify(rech.salida.map((s) => s.type))
  );
  const mr = (await mensajes(conv.id)).find((m) => m.id === rech.r.json?.messageId);
  ok("en el hilo queda lo que recibió el cliente: un texto", mr?.type === "text" && mr?.media === null, JSON.stringify(mr));

  console.log("\n== El cliente toca y el despacho trae `reply` ==");
  // Como en Meta: la respuesta a un botón cita el mensaje que lo traía.
  await entrante({
    type: "interactive",
    replyTo: b.salida[0]?.waMessageId,
    interactive: { type: "button_reply", button_reply: { id: "dia_lunes", title: "Lunes" } },
  });
  const eb = await despachoCon(cerebro, "Lunes");
  const rb = eb?.messages?.find((m) => m.text === "Lunes");
  ok("botón: reply {id, title, source: button}", rb?.reply?.id === "dia_lunes" && rb.reply.source === "button" && rb.type === "text", JSON.stringify(rb));

  await entrante({
    type: "interactive",
    replyTo: l.salida[0]?.waMessageId,
    interactive: { type: "list_reply", list_reply: { id: "h_0900", title: "09:00", description: "Con la Dra. Ruiz" } },
  });
  const el = await despachoCon(cerebro, "09:00");
  const rl = el?.messages?.find((m) => m.text === "09:00");
  ok(
    "lista: reply con source list y la descripción",
    rl?.reply?.id === "h_0900" && rl.reply.source === "list" && rl.reply.description === "Con la Dra. Ruiz",
    JSON.stringify(rl)
  );

  await entrante({ type: "button", button: { text: "Confirmar", payload: "confirmar_cita_123" } });
  const et = await despachoCon(cerebro, "Confirmar");
  const rt = et?.messages?.find((m) => m.text === "Confirmar");
  ok("botón de plantilla: reply con el payload como id", rt?.reply?.id === "confirmar_cita_123" && rt.reply.source === "template", JSON.stringify(rt));

  await entrante({ text: `Gracias ${RUN}` });
  const en = await despachoCon(cerebro, `Gracias ${RUN}`);
  const rn = en?.messages?.find((m) => m.text === `Gracias ${RUN}`);
  ok("un texto escrito no trae reply", rn && !("reply" in rn), JSON.stringify(rn));

  const hilo = await mensajes(conv.id);
  const entr = hilo.find((m) => m.direction === "in" && m.text === "Lunes");
  ok("en el hilo la respuesta es texto con adjunto interactive_reply", entr?.type === "text" && entr.media?.kind === "interactive_reply", JSON.stringify(entr));
  ok(
    "la respuesta cita el mensaje con botones (con su texto numerado)",
    entr?.replyTo?.id === b.r.json?.messageId && entr.replyTo.text?.includes("1. Lunes"),
    JSON.stringify(entr?.replyTo)
  );

  console.log("\n== La burbuja en la bandeja ==");
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 1000 }, locale: "es-MX" });
  await ctx.addCookies(
    cookie.split("; ").map((c) => {
      const i = c.indexOf("=");
      return { name: c.slice(0, i), value: c.slice(i + 1), url: BASE };
    })
  );
  const page = await ctx.newPage();
  await page.goto(`${BASE}/inbox?conversation=${conv.id}`, { waitUntil: "domcontentloaded", timeout: 120000 });
  const burbujas = page.locator("[data-interactivo]");
  ok("se dibujan las burbujas interactivas (botones, lista, enlace)", Boolean(await hasta(async () => (await burbujas.count()) >= 3, 60000)));
  const botones = await page.locator("[data-interactivo] [data-boton]").allInnerTexts();
  ok("los botones muestran sus rótulos", botones.some((t) => t.includes("Lunes")) && botones.some((t) => t.includes("Martes")), JSON.stringify(botones));
  ok("la lista ofrece sus opciones", (await page.locator("[data-lista-opciones] [data-opcion]").count()) === 3);
  ok("el enlace lleva a su URL", (await page.locator('[data-enlace][href="https://pago.ejemplo.test/abc"]').count()) === 1);
  ok("la respuesta del cliente dice que tocó un botón", (await page.locator("[data-respuesta-interactiva]").count()) >= 3);
  await page.locator("[data-interactivo]").first().scrollIntoViewIfNeeded();
  await page.screenshot({ path: process.env.CAPTURA_INTERACTIVOS ?? "e2e-interactivos.png" });
  await ctx.close();

  console.log("\n== Un canal sin botones (Messenger) → texto numerado ==");
  if (!CHANNELS.includes("messenger")) {
    console.log("  SKIP CHANNELS no incluye messenger");
    return;
  }
  const PAGE = "page-demo-001";
  const psid = `psid-inter-${RUN}`;
  await api("/api/settings/messenger", { method: "PUT", body: JSON.stringify({ source: "meta", pageId: PAGE, token: "token-pagina-demo" }) });
  await fetch(`${BASE}/api/webhooks/messenger/${VERIFY_TOKEN}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      object: "page",
      entry: [{ id: PAGE, time: Date.now(), messaging: [{ sender: { id: psid }, recipient: { id: PAGE }, timestamp: Date.now(), message: { mid: `m_${psid}`, text: `Hola desde Messenger ${RUN}` } }] }],
    }),
  });
  const convFb = await hasta(async () =>
    ((await api("/api/conversations")).json?.conversations ?? []).find((c) => c.channel === "messenger" && c.preview?.includes(RUN))
  );
  ok("hay conversación de Messenger", Boolean(convFb));
  if (!convFb) return;
  const antesFb = (await outbox()).length;
  const fb = await bot("/api/bot/messages", {
    conversationId: convFb.id,
    text: "¿Qué día te acomoda?",
    interactive: { type: "buttons", buttons: [{ id: "dia_lunes", title: "Lunes" }, { id: "dia_martes", title: "Martes" }] },
  });
  ok("200 con fallback: channel", fb.status === 200 && fb.json?.fallback === "channel", JSON.stringify(fb));
  const salidaFb = (await outbox()).slice(antesFb)[0]?.body;
  ok("a Messenger va el texto numerado", salidaFb?.message?.text === "¿Qué día te acomoda?\n\n1. Lunes\n2. Martes", JSON.stringify(salidaFb));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
