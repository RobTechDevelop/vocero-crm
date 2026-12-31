import { describe, expect, it } from "vitest";
import { claseReenvio } from "@/lib/reenvio";

/** Robtech — Un adjunto interactivo no tiene archivo: se reenvía como texto. */
describe("claseReenvio con mensajes interactivos", () => {
  it("un saliente con botones se reenvía como texto (su versión numerada)", () => {
    expect(
      claseReenvio({ type: "interactive", text: "¿Qué día?\n\n1. Lunes", media: { kind: "interactive" } })
    ).toBe("texto");
  });
  it("la respuesta del cliente a un botón se reenvía como texto", () => {
    expect(claseReenvio({ type: "text", text: "Lunes", media: { kind: "interactive_reply" } })).toBe("texto");
  });
  it("una ubicación sigue sin reenviarse y una imagen sigue como adjunto", () => {
    expect(claseReenvio({ type: "location", text: null, media: { kind: "location" } })).toBeNull();
    expect(claseReenvio({ type: "image", text: null, media: { kind: "image" } })).toBe("adjunto");
  });
});
