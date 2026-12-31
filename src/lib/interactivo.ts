/**
 * Robtech — Mensajes interactivos de WhatsApp (botones, lista y botón de
 * enlace) que manda el cerebro, y la respuesta del cliente al tocarlos.
 *
 * Puro y sin dependencias: lo usan el servidor (envío, ingesta, despacho) y la
 * bandeja (la burbuja). Se guardan como adjunto ESTRUCTURADO (`media_asset`
 * con `payload`), igual que la ubicación y los contactos: no hace falta tocar
 * el esquema ni crear una migración.
 *
 * - `interactive`: un saliente con botones. `payload` = `InteractivoGuardado`.
 * - `interactive_reply`: el cliente tocó un botón o eligió una fila. El
 *   mensaje sigue siendo `text` con el rótulo (#78); el `payload` =
 *   `RespuestaInteractiva` conserva el identificador para el cerebro.
 */

export const KIND_INTERACTIVO = "interactive";
export const KIND_RESPUESTA = "interactive_reply";

/** Los adjuntos estructurados de este módulo: no tienen archivo. */
export function esInteractivo(kind: string | null | undefined): boolean {
  return kind === KIND_INTERACTIVO || kind === KIND_RESPUESTA;
}

export type BotonGuardado = { id: string; title: string };
export type FilaGuardada = { id: string; title: string; description?: string };
export type SeccionGuardada = { title: string; rows: FilaGuardada[] };

type Comun = {
  /** Encabezado de texto (en negritas en WhatsApp). */
  header?: string;
  /** El cuerpo del mensaje: el `text` que mandó el cerebro. */
  body: string;
  /** Pie en gris, debajo del cuerpo. */
  footer?: string;
};

/** Lo que se guarda de un saliente interactivo: lo que vio el cliente. */
export type InteractivoGuardado =
  | (Comun & { type: "buttons"; buttons: BotonGuardado[] })
  | (Comun & { type: "list"; button: string; sections: SeccionGuardada[] })
  | (Comun & { type: "url"; label: string; url: string });

/** De dónde salió la respuesta: botón, fila de lista o botón de plantilla. */
export type OrigenRespuesta = "button" | "list" | "template";

export type RespuestaInteractiva = {
  /** El identificador que puso el cerebro; null si Meta no lo mandó. */
  id: string | null;
  /** El rótulo que el cliente vio y tocó. */
  title: string;
  /** Solo en filas de lista con descripción. */
  description?: string;
  source: OrigenRespuesta;
};

/**
 * El mensaje en texto plano, con las opciones numeradas. Es lo que se manda
 * cuando el canal no admite botones (Instagram, Messenger, TikTok) o Meta los
 * rechaza, y lo que queda en `message.text` para todo lo que solo lee texto:
 * el Laboratorio, la búsqueda, la vista previa de la lista y las citas.
 */
export function textoNumerado(m: InteractivoGuardado): string {
  const partes: string[] = [];
  if (m.header) partes.push(`*${m.header}*`);
  partes.push(m.body);
  if (m.type === "buttons") {
    partes.push(m.buttons.map((b, i) => `${i + 1}. ${b.title}`).join("\n"));
  } else if (m.type === "list") {
    let n = 0;
    const bloques = m.sections.map((s) => {
      const filas = s.rows.map((r) => {
        n++;
        return r.description ? `${n}. ${r.title} (${r.description})` : `${n}. ${r.title}`;
      });
      // Con una sola sección el título casi siempre repite la pregunta.
      return m.sections.length > 1 ? [`*${s.title}*`, ...filas].join("\n") : filas.join("\n");
    });
    partes.push(bloques.join("\n\n"));
  } else {
    partes.push(`${m.label}: ${m.url}`);
  }
  if (m.footer) partes.push(`_${m.footer}_`);
  return partes.join("\n\n");
}

function texto(v: unknown): string | null {
  return typeof v === "string" && v.trim() ? v : null;
}

/**
 * Lee un `payload` guardado como saliente interactivo. Tolerante: lo que no
 * tenga la forma esperada es null y la bandeja cae al texto del mensaje.
 */
export function leerInteractivo(payload: unknown): InteractivoGuardado | null {
  if (!payload || typeof payload !== "object") return null;
  const p = payload as Record<string, unknown>;
  const body = texto(p.body);
  if (!body) return null;
  const comun: Comun = {
    body,
    ...(texto(p.header) ? { header: p.header as string } : {}),
    ...(texto(p.footer) ? { footer: p.footer as string } : {}),
  };
  if (p.type === "buttons" && Array.isArray(p.buttons)) {
    const buttons = p.buttons.filter(
      (b): b is BotonGuardado => Boolean(texto((b as BotonGuardado)?.title))
    );
    return buttons.length ? { ...comun, type: "buttons", buttons } : null;
  }
  if (p.type === "list" && Array.isArray(p.sections) && texto(p.button)) {
    const sections = p.sections
      .filter((s): s is SeccionGuardada => Array.isArray((s as SeccionGuardada)?.rows))
      .map((s) => ({
        title: typeof s.title === "string" ? s.title : "",
        rows: s.rows.filter((r) => Boolean(texto(r?.title))),
      }))
      .filter((s) => s.rows.length);
    return sections.length
      ? { ...comun, type: "list", button: p.button as string, sections }
      : null;
  }
  if (p.type === "url" && texto(p.label) && texto(p.url)) {
    return { ...comun, type: "url", label: p.label as string, url: p.url as string };
  }
  return null;
}

/** Lee un `payload` guardado como respuesta del cliente. Tolerante. */
export function leerRespuesta(payload: unknown): RespuestaInteractiva | null {
  if (!payload || typeof payload !== "object") return null;
  const p = payload as Record<string, unknown>;
  const title = texto(p.title);
  if (!title) return null;
  const source: OrigenRespuesta =
    p.source === "list" || p.source === "template" ? p.source : "button";
  return {
    id: texto(p.id),
    title,
    ...(texto(p.description) ? { description: p.description as string } : {}),
    source,
  };
}
