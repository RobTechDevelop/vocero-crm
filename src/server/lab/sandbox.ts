import { KIND_INTERACTIVO, textoNumerado, type InteractivoGuardado } from "@/lib/interactivo";
import { and, eq } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { newId } from "@/lib/db/ids";

/**
 * Sandbox del Laboratorio: la respuesta del agente a una conversación de
 * prueba se GUARDA en el hilo y no se envía a ningún lado.
 *
 * La usan el agente incluido (`pipeline.ts`) y, desde la 033, cualquier
 * cerebro que conteste por `POST /api/bot/messages`. El envío real sigue
 * siendo imposible para `is_test`: `sendText` lanza `sandbox_violation`, y no
 * se toca.
 */
export async function guardarRespuestaDePrueba(params: {
  organizationId: string;
  conversationId: string;
  text: string;
  /**
   * Robtech — Un interactivo de prueba: se guarda con su adjunto (la burbuja
   * con botones) y el texto numerado, que es lo que lee la persona simulada.
   */
  interactivo?: InteractivoGuardado;
}): Promise<{ messageId: string }> {
  const db = getDb();
  const messageId = newId("message");
  let mediaAssetId: string | null = null;
  if (params.interactivo) {
    mediaAssetId = newId("mediaAsset");
    await db.insert(schema.mediaAsset).values({
      id: mediaAssetId,
      organizationId: params.organizationId,
      kind: KIND_INTERACTIVO,
      payload: params.interactivo,
      fetchStatus: "available",
    });
  }
  await db.insert(schema.message).values({
    id: messageId,
    organizationId: params.organizationId,
    conversationId: params.conversationId,
    direction: "out",
    type: params.interactivo ? "interactive" : "text",
    text: params.interactivo ? textoNumerado(params.interactivo) : params.text,
    mediaAssetId,
    status: "sent",
    aiGenerated: true,
    origin: "ai",
  });
  await db
    .update(schema.conversation)
    .set({ lastMessageAt: new Date(), updatedAt: new Date() })
    .where(
      and(
        eq(schema.conversation.id, params.conversationId),
        eq(schema.conversation.organizationId, params.organizationId)
      )
    );
  return { messageId };
}
