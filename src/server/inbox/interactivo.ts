import { z } from "zod";
import type { InteractivoGuardado, RespuestaInteractiva } from "@/lib/interactivo";

/**
 * Robtech — El campo `interactive` de `POST /api/bot/messages` y su traducción
 * a la Cloud API. Los límites son los de la documentación de Meta (botones de
 * respuesta, listas y botón de enlace): se comprueban aquí para que el cerebro
 * reciba un 422 claro en vez de un rechazo de Meta que no explica nada.
 */

export const LIMITES = {
  header: 60,
  footer: 60,
  botones: 3,
  tituloBoton: 20,
  idBoton: 256,
  botonLista: 20,
  secciones: 10,
  filas: 10,
  tituloSeccion: 24,
  tituloFila: 24,
  idFila: 200,
  descripcionFila: 72,
  etiquetaEnlace: 20,
  /** El cuerpo de botones y del botón de enlace; el de la lista es 4,096. */
  cuerpoCorto: 1024,
  cuerpoLista: 4096,
} as const;

const recortado = (max: number) => z.string().trim().min(1).max(max);

const comun = {
  header: recortado(LIMITES.header).optional(),
  footer: recortado(LIMITES.footer).optional(),
};

const boton = z.object({
  id: recortado(LIMITES.idBoton),
  title: recortado(LIMITES.tituloBoton),
});

const fila = z.object({
  id: recortado(LIMITES.idFila),
  title: recortado(LIMITES.tituloFila),
  description: recortado(LIMITES.descripcionFila).optional(),
});

const seccion = z.object({
  title: recortado(LIMITES.tituloSeccion),
  rows: z.array(fila).min(1),
});

/** Meta rechaza dos botones u opciones con el mismo id o el mismo rótulo. */
function sinRepetidos<T>(
  items: T[],
  clave: (x: T) => string,
  ctx: z.RefinementCtx,
  que: string
) {
  const vistos = new Set<string>();
  for (const x of items) {
    const k = clave(x);
    if (vistos.has(k)) {
      ctx.addIssue({ code: "custom", message: `${que} repetido: «${k}»` });
      return;
    }
    vistos.add(k);
  }
}

const botones = z
  .object({
    type: z.literal("buttons"),
    ...comun,
    buttons: z.array(boton).min(1).max(LIMITES.botones),
  })
  .superRefine((v, ctx) => {
    sinRepetidos(v.buttons, (b) => b.id, ctx, "id de botón");
    sinRepetidos(v.buttons, (b) => b.title, ctx, "rótulo de botón");
  });

const lista = z
  .object({
    type: z.literal("list"),
    ...comun,
    /** El rótulo del botón que abre el menú («Ver horarios»). */
    button: recortado(LIMITES.botonLista),
    sections: z.array(seccion).min(1).max(LIMITES.secciones),
  })
  .superRefine((v, ctx) => {
    const filas = v.sections.flatMap((s) => s.rows);
    if (filas.length > LIMITES.filas) {
      ctx.addIssue({
        code: "custom",
        message: `Una lista admite hasta ${LIMITES.filas} opciones en total (trae ${filas.length})`,
      });
    }
    sinRepetidos(filas, (f) => f.id, ctx, "id de opción");
  });

const enlace = z.object({
  type: z.literal("url"),
  ...comun,
  label: recortado(LIMITES.etiquetaEnlace),
  url: z
    .string()
    .trim()
    .url()
    .refine((u) => /^https?:\/\//i.test(u), "El enlace debe empezar con http:// o https://"),
});

/**
 * El carrusel queda reservado: el nombre ya es parte del contrato para que un
 * cerebro no lo use con otro significado, pero todavía no se manda (sus
 * imágenes necesitan una URL pública y falta confirmar cómo avisa Meta del
 * toque). La ruta responde 422 `interactive_not_supported`.
 */
const carrusel = z.object({ type: z.literal("carousel") }).passthrough();

export const interactivoEntrada = z.discriminatedUnion("type", [
  botones,
  lista,
  enlace,
  carrusel,
]);

export type InteractivoEntrada = z.infer<typeof interactivoEntrada>;
export type InteractivoEnviable = Exclude<InteractivoEntrada, { type: "carousel" }>;

/** El tope del cuerpo (`text`) según el tipo. */
export function maxCuerpo(tipo: InteractivoEntrada["type"]): number {
  return tipo === "list" ? LIMITES.cuerpoLista : LIMITES.cuerpoCorto;
}

/** Lo que se guarda: la entrada ya validada más el cuerpo. */
export function interactivoGuardado(
  body: string,
  m: InteractivoEnviable
): InteractivoGuardado {
  const comunes = {
    body,
    ...(m.header ? { header: m.header } : {}),
    ...(m.footer ? { footer: m.footer } : {}),
  };
  if (m.type === "buttons") {
    return { ...comunes, type: "buttons", buttons: m.buttons.map((b) => ({ id: b.id, title: b.title })) };
  }
  if (m.type === "list") {
    return {
      ...comunes,
      type: "list",
      button: m.button,
      sections: m.sections.map((s) => ({
        title: s.title,
        rows: s.rows.map((r) => ({
          id: r.id,
          title: r.title,
          ...(r.description ? { description: r.description } : {}),
        })),
      })),
    };
  }
  return { ...comunes, type: "url", label: m.label, url: m.url };
}

/** El objeto `interactive` que espera la Cloud API. */
export function interactivoParaMeta(m: InteractivoGuardado): Record<string, unknown> {
  const marco = {
    ...(m.header ? { header: { type: "text", text: m.header } } : {}),
    body: { text: m.body },
    ...(m.footer ? { footer: { text: m.footer } } : {}),
  };
  if (m.type === "buttons") {
    return {
      type: "button",
      ...marco,
      action: {
        buttons: m.buttons.map((b) => ({ type: "reply", reply: { id: b.id, title: b.title } })),
      },
    };
  }
  if (m.type === "list") {
    return {
      type: "list",
      ...marco,
      action: { button: m.button, sections: m.sections },
    };
  }
  return {
    type: "cta_url",
    ...marco,
    action: { name: "cta_url", parameters: { display_text: m.label, url: m.url } },
  };
}

/**
 * Códigos con los que Meta rechaza el CONTENIDO del mensaje (no el destino,
 * la ventana ni el token): ahí conviene mandarlo como texto numerado para
 * que el cliente no se quede sin respuesta. 100 y 131009: parámetro inválido;
 * 131008: falta un parámetro; 131051: tipo de mensaje no admitido. La
 * comprobación vive en `send.ts`, junto a `SendError`.
 */
export const RECHAZOS_DE_CONTENIDO: ReadonlySet<number> = new Set([100, 131008, 131009, 131051]);

/**
 * La respuesta del cliente como viene en el webhook de Meta: botón de
 * plantilla (`type: "button"`), botón interactivo (`button_reply`, también el
 * de un carrusel) o fila de lista (`list_reply`). Null si no es una.
 */
export function respuestaDelWebhook(msg: {
  type: string;
  button?: { text?: string; payload?: string };
  interactive?: {
    button_reply?: { id?: string; title?: string };
    list_reply?: { id?: string; title?: string; description?: string };
  };
}): RespuestaInteractiva | null {
  const limpio = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);
  if (msg.type === "button") {
    const title = limpio(msg.button?.text) ?? limpio(msg.button?.payload);
    return title ? { id: limpio(msg.button?.payload), title, source: "template" } : null;
  }
  if (msg.type !== "interactive") return null;
  const boton = msg.interactive?.button_reply;
  if (boton) {
    const title = limpio(boton.title) ?? limpio(boton.id);
    return title ? { id: limpio(boton.id), title, source: "button" } : null;
  }
  const opcion = msg.interactive?.list_reply;
  if (opcion) {
    const title = limpio(opcion.title) ?? limpio(opcion.id);
    const description = limpio(opcion.description);
    return title
      ? { id: limpio(opcion.id), title, ...(description ? { description } : {}), source: "list" }
      : null;
  }
  return null;
}
