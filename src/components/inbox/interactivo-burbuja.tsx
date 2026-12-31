"use client";

import { ExternalLink, List, MousePointerClick, Reply } from "lucide-react";
import { useI18n } from "@/components/i18n-provider";
import {
  KIND_RESPUESTA,
  leerInteractivo,
  leerRespuesta,
  type InteractivoGuardado,
} from "@/lib/interactivo";
import type { MessageMediaDto } from "@/lib/types";
import { LinkedText } from "./linked-text";

/**
 * Robtech — La burbuja de un mensaje interactivo de WhatsApp en el hilo.
 *
 * - `interactive`: lo que vio el cliente (encabezado, cuerpo, pie y los
 *   botones, la lista o el botón de enlace). Los botones no se pueden tocar
 *   aquí: son del cliente.
 * - `interactive_reply`: lo que el cliente tocó, con una marca de que vino de
 *   un botón; el identificador va en el `title` para depurar el cerebro.
 *
 * Si el `payload` no tiene la forma esperada, cae al texto del mensaje (que
 * siempre trae la versión numerada).
 */
export function InteractivoBurbuja({
  media,
  text,
}: {
  media: MessageMediaDto;
  text: string | null;
}) {
  if (media.kind === KIND_RESPUESTA) return <Respuesta media={media} text={text} />;
  const m = leerInteractivo(media.payload);
  if (!m) {
    return (
      <span className="whitespace-pre-wrap break-words">
        <LinkedText text={text} />
      </span>
    );
  }
  return <Saliente m={m} />;
}

function Saliente({ m }: { m: InteractivoGuardado }) {
  const { t: tr } = useI18n();
  return (
    <span className="block" data-interactivo={m.type}>
      {m.header && <span className="mb-0.5 block font-semibold">{m.header}</span>}
      <span className="block whitespace-pre-wrap break-words">
        <LinkedText text={m.body} />
      </span>
      {m.footer && <span className="mt-1 block text-[12px] text-text-3">{m.footer}</span>}

      {m.type === "buttons" && (
        <span className="-mx-1 mt-1.5 block">
          {m.buttons.map((b) => (
            <span
              key={b.id}
              data-boton={b.id}
              className="flex items-center justify-center gap-1.5 border-t border-border px-2 py-1.5 text-[13px] font-medium text-brand-ink"
            >
              <Reply className="h-3.5 w-3.5 shrink-0" strokeWidth={1.7} />
              {b.title}
            </span>
          ))}
        </span>
      )}

      {m.type === "list" && (
        <span className="-mx-1 mt-1.5 block">
          <span className="flex items-center justify-center gap-1.5 border-t border-border px-2 py-1.5 text-[13px] font-medium text-brand-ink">
            <List className="h-3.5 w-3.5 shrink-0" strokeWidth={1.7} />
            {m.button}
          </span>
          <details className="px-1 text-[12.5px]" data-lista-opciones>
            <summary className="cursor-pointer select-none text-text-3 hover:text-text-2">
              {tr("Ver opciones ({v0})", {
                v0: m.sections.reduce((n, s) => n + s.rows.length, 0),
              })}
            </summary>
            <span className="mt-1 block space-y-1.5">
              {m.sections.map((s, i) => (
                <span key={`${s.title}-${i}`} className="block">
                  {m.sections.length > 1 && s.title && (
                    <span className="block text-[11.5px] font-semibold uppercase tracking-wide text-text-3">
                      {s.title}
                    </span>
                  )}
                  {s.rows.map((r) => (
                    <span key={r.id} data-opcion={r.id} className="block border-l-2 border-border pl-2">
                      <span className="block">{r.title}</span>
                      {r.description && (
                        <span className="block text-[11.5px] text-text-3">{r.description}</span>
                      )}
                    </span>
                  ))}
                </span>
              ))}
            </span>
          </details>
        </span>
      )}

      {m.type === "url" && (
        <span className="-mx-1 mt-1.5 block">
          <a
            href={m.url}
            target="_blank"
            rel="noreferrer noopener"
            title={m.url}
            data-enlace
            className="flex items-center justify-center gap-1.5 border-t border-border px-2 py-1.5 text-[13px] font-medium text-brand-ink hover:underline"
          >
            <ExternalLink className="h-3.5 w-3.5 shrink-0" strokeWidth={1.7} />
            {m.label}
          </a>
        </span>
      )}
    </span>
  );
}

function Respuesta({ media, text }: { media: MessageMediaDto; text: string | null }) {
  const { t: tr } = useI18n();
  const r = leerRespuesta(media.payload);
  const marca =
    r?.source === "list"
      ? tr("Eligió de la lista")
      : r?.source === "template"
        ? tr("Botón de plantilla")
        : tr("Tocó un botón");
  return (
    <span className="block" data-respuesta-interactiva={r?.source ?? "button"}>
      <span className="block whitespace-pre-wrap break-words">
        <LinkedText text={text ?? r?.title} />
      </span>
      <span
        className="mt-0.5 flex items-center gap-1 text-[11.5px] text-text-3"
        title={r?.id ? `id: ${r.id}` : undefined}
      >
        <MousePointerClick className="h-3 w-3 shrink-0" strokeWidth={1.7} />
        {marca}
      </span>
    </span>
  );
}
