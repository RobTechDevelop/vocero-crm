import { describe, expect, it } from "vitest";
import { leerInteractivo, leerRespuesta, textoNumerado } from "@/lib/interactivo";
import {
  interactivoEntrada,
  interactivoGuardado,
  interactivoParaMeta,
  respuestaDelWebhook,
  type InteractivoEnviable,
} from "@/server/inbox/interactivo";
import { cuerpoRespuesta } from "@/server/bot/respuesta";
import { esRechazoDelContenido, SendError } from "@/server/inbox/send";
import { armarEvento } from "@/server/brains/contract";

/**
 * Robtech — Mensajes interactivos del cerebro (botones, lista, botón de
 * enlace) y el `reply` del despacho. Los límites son los de la documentación
 * de Meta; la integración (Graph, bandeja, despacho) se ejercita en
 * scripts/e2e-interactivos.mjs.
 */

const dias: InteractivoEnviable = {
  type: "buttons",
  header: "Tu cita",
  footer: "Clínica Sonrisa",
  buttons: [
    { id: "dia_lunes", title: "Lunes" },
    { id: "dia_martes", title: "Martes" },
  ],
};

const horarios: InteractivoEnviable = {
  type: "list",
  button: "Ver horarios",
  sections: [
    {
      title: "Mañana",
      rows: [
        { id: "h_0900", title: "09:00", description: "Con la Dra. Ruiz" },
        { id: "h_1000", title: "10:00" },
      ],
    },
    { title: "Tarde", rows: [{ id: "h_1600", title: "16:00" }] },
  ],
};

const pago: InteractivoEnviable = { type: "url", label: "Pagar", url: "https://pago.ejemplo.test/abc" };

function valida(v: unknown) {
  return interactivoEntrada.safeParse(v).success;
}

describe("la entrada `interactive`: los límites de Meta", () => {
  it("acepta botones, lista y botón de enlace bien armados", () => {
    expect(valida(dias)).toBe(true);
    expect(valida(horarios)).toBe(true);
    expect(valida(pago)).toBe(true);
  });

  it("botones: de 1 a 3, rótulo de 20 como máximo, sin ids ni rótulos repetidos", () => {
    const b = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `b${i}`, title: `Opción ${i}` }));
    expect(valida({ type: "buttons", buttons: [] })).toBe(false);
    expect(valida({ type: "buttons", buttons: b(4) })).toBe(false);
    expect(valida({ type: "buttons", buttons: [{ id: "x", title: "a".repeat(21) }] })).toBe(false);
    expect(valida({ type: "buttons", buttons: [{ id: "x", title: "Sí" }, { id: "x", title: "No" }] })).toBe(false);
    expect(valida({ type: "buttons", buttons: [{ id: "a", title: "Sí" }, { id: "b", title: "Sí" }] })).toBe(false);
  });

  it("lista: hasta 10 opciones en TOTAL entre secciones y sin ids repetidos", () => {
    const filas = (n: number, p: string) => Array.from({ length: n }, (_, i) => ({ id: `${p}${i}`, title: `${p}${i}` }));
    expect(
      valida({ type: "list", button: "Ver", sections: [{ title: "A", rows: filas(6, "a") }, { title: "B", rows: filas(5, "b") }] })
    ).toBe(false);
    expect(
      valida({ type: "list", button: "Ver", sections: [{ title: "A", rows: filas(5, "a") }, { title: "B", rows: filas(5, "b") }] })
    ).toBe(true);
    expect(valida({ type: "list", button: "Ver", sections: [{ title: "A", rows: [{ id: "x", title: "1" }, { id: "x", title: "2" }] }] })).toBe(false);
    expect(valida({ type: "list", button: "a".repeat(21), sections: [{ title: "A", rows: filas(1, "a") }] })).toBe(false);
  });

  it("enlace: solo http(s)", () => {
    expect(valida({ type: "url", label: "Abrir", url: "javascript:alert(1)" })).toBe(false);
    expect(valida({ type: "url", label: "Abrir", url: "ftp://x.test/a" })).toBe(false);
  });

  it("el carrusel tiene nombre (la ruta lo contesta 422), un tipo desconocido no", () => {
    expect(valida({ type: "carousel", cards: [] })).toBe(true);
    expect(valida({ type: "flow" })).toBe(false);
  });

  it("el cuerpo: 1,024 caracteres con botones; 4,096 con lista", () => {
    const base = { conversationId: "cv_1" };
    expect(cuerpoRespuesta.safeParse({ ...base, text: "a".repeat(1025), interactive: dias }).success).toBe(false);
    expect(cuerpoRespuesta.safeParse({ ...base, text: "a".repeat(1024), interactive: dias }).success).toBe(true);
    expect(cuerpoRespuesta.safeParse({ ...base, text: "a".repeat(1025), interactive: horarios }).success).toBe(true);
    // Sin `interactive`, el cuerpo es el de siempre.
    expect(cuerpoRespuesta.safeParse({ ...base, text: "hola" }).success).toBe(true);
  });
});

describe("lo que se manda a Meta", () => {
  it("botones → type button con reply", () => {
    expect(interactivoParaMeta(interactivoGuardado("¿Qué día te acomoda?", dias))).toEqual({
      type: "button",
      header: { type: "text", text: "Tu cita" },
      body: { text: "¿Qué día te acomoda?" },
      footer: { text: "Clínica Sonrisa" },
      action: {
        buttons: [
          { type: "reply", reply: { id: "dia_lunes", title: "Lunes" } },
          { type: "reply", reply: { id: "dia_martes", title: "Martes" } },
        ],
      },
    });
  });

  it("lista → type list con button y sections, sin encabezado si no se pidió", () => {
    const meta = interactivoParaMeta(interactivoGuardado("Elige un horario", horarios));
    expect(meta).toEqual({
      type: "list",
      body: { text: "Elige un horario" },
      action: { button: "Ver horarios", sections: horarios.type === "list" ? horarios.sections : [] },
    });
  });

  it("enlace → type cta_url", () => {
    expect(interactivoParaMeta(interactivoGuardado("Aquí puedes pagar", pago))).toEqual({
      type: "cta_url",
      body: { text: "Aquí puedes pagar" },
      action: { name: "cta_url", parameters: { display_text: "Pagar", url: "https://pago.ejemplo.test/abc" } },
    });
  });
});

describe("el texto numerado (respaldo y lo que leen los que solo leen texto)", () => {
  it("botones", () => {
    expect(textoNumerado(interactivoGuardado("¿Qué día te acomoda?", dias))).toBe(
      "*Tu cita*\n\n¿Qué día te acomoda?\n\n1. Lunes\n2. Martes\n\n_Clínica Sonrisa_"
    );
  });

  it("lista: numeración corrida entre secciones, con sus títulos y descripciones", () => {
    expect(textoNumerado(interactivoGuardado("Elige un horario", horarios))).toBe(
      "Elige un horario\n\n*Mañana*\n1. 09:00 (Con la Dra. Ruiz)\n2. 10:00\n\n*Tarde*\n3. 16:00"
    );
  });

  it("lista de una sola sección: sin su título", () => {
    const una: InteractivoEnviable = { type: "list", button: "Ver", sections: [{ title: "Horarios", rows: [{ id: "a", title: "09:00" }] }] };
    expect(textoNumerado(interactivoGuardado("¿Cuál?", una))).toBe("¿Cuál?\n\n1. 09:00");
  });

  it("enlace", () => {
    expect(textoNumerado(interactivoGuardado("Aquí puedes pagar", pago))).toBe(
      "Aquí puedes pagar\n\nPagar: https://pago.ejemplo.test/abc"
    );
  });
});

describe("lectura tolerante de lo guardado (la burbuja no revienta)", () => {
  it("lee lo que se guardó", () => {
    const g = interactivoGuardado("Hola", dias);
    expect(leerInteractivo(g)).toEqual(g);
  });

  it("un payload roto es null", () => {
    expect(leerInteractivo(null)).toBeNull();
    expect(leerInteractivo({ type: "buttons", body: "x", buttons: [] })).toBeNull();
    expect(leerInteractivo({ type: "list", body: "x", button: "Ver", sections: [{ rows: [] }] })).toBeNull();
    expect(leerInteractivo({ type: "otro", body: "x" })).toBeNull();
    expect(leerRespuesta({ id: "a" })).toBeNull();
  });

  it("una respuesta sin id conserva su rótulo", () => {
    expect(leerRespuesta({ title: "Sí", source: "template" })).toEqual({ id: null, title: "Sí", source: "template" });
  });
});

describe("la respuesta del webhook de Meta", () => {
  it("el botón de un carrusel llega como button_reply", () => {
    expect(
      respuestaDelWebhook({
        type: "interactive",
        interactive: { button_reply: { id: "learn-blue", title: "Learn more" } },
      })
    ).toEqual({ id: "learn-blue", title: "Learn more", source: "button" });
  });

  it("un mensaje que no es respuesta no tiene", () => {
    expect(respuestaDelWebhook({ type: "text" })).toBeNull();
    expect(respuestaDelWebhook({ type: "interactive", interactive: {} })).toBeNull();
  });
});

describe("cuándo sale como texto numerado", () => {
  it("solo si Meta rechazó el contenido", () => {
    expect(esRechazoDelContenido(new SendError("meta_error", "x", { metaCode: 131009 }))).toBe(true);
    expect(esRechazoDelContenido(new SendError("meta_error", "x", { metaCode: 100 }))).toBe(true);
    // El destino, la ventana, el token o Meta caído no se arreglan mandando texto.
    expect(esRechazoDelContenido(new SendError("meta_error", "x", { metaCode: 131026 }))).toBe(false);
    expect(esRechazoDelContenido(new SendError("window_closed", "x"))).toBe(false);
    expect(esRechazoDelContenido(new SendError("meta_unavailable", "x", { metaCode: 131009 }))).toBe(false);
    expect(esRechazoDelContenido(new Error("x"))).toBe(false);
  });
});

describe("el `reply` del despacho", () => {
  const datos = (media: Parameters<typeof armarEvento>[0]["messages"][number]["media"]) => ({
    dispatchId: "dsp_1",
    organization: { id: "org_1", slug: null },
    conversation: { id: "cv_1", channel: "whatsapp" as const, aiEnabled: true, windowOpen: true, windowExpiresAt: null },
    contact: { id: "ct_1", displayName: "Ana", identity: "5215550001" },
    messages: [{ id: "msg_1", createdAt: new Date("2026-12-31T18:00:00Z"), type: "text", text: "Lunes", media }],
    firstMessageAt: new Date("2026-12-31T18:00:00Z"),
    lastMessageAt: new Date("2026-12-31T18:00:00Z"),
  });

  it("si el cliente tocó un botón, el mensaje trae `reply` al final", () => {
    const evento = armarEvento(
      datos({
        waMediaId: null,
        mimeType: null,
        caption: null,
        payload: { id: "dia_lunes", title: "Lunes", source: "button" },
        assetId: "ma_1",
        kind: "interactive_reply",
      })
    );
    const m = evento.messages[0]!;
    expect(m.reply).toEqual({ id: "dia_lunes", title: "Lunes", source: "button" });
    expect(Object.keys(m)).toEqual(["id", "at", "type", "text", "mediaId", "reply"]);
    expect(m.text).toBe("Lunes");
  });

  it("un texto normal no cambia de forma", () => {
    const m = armarEvento(datos(null)).messages[0]!;
    expect(Object.keys(m)).toEqual(["id", "at", "type", "text", "mediaId"]);
  });
});
