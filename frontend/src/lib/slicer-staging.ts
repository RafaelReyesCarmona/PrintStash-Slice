import { useEffect, useRef, type MutableRefObject } from "react";

/**
 * Descarta en el servidor un G-code laminado que no se va a adjuntar, para que no
 * ocupe espacio en el volumen. `keepalive` permite que la petición salga aunque se
 * cierre la página; si falla, el servidor lo elimina por caducidad.
 */
export function discardStagedGcode(stagedPath: string | null): void {
  const name = stagedPath?.split("/").pop();
  if (!name) return;
  void fetch(`/api/v1/slicer/staging/${encodeURIComponent(name)}`, {
    method: "DELETE",
    keepalive: true,
  }).catch(() => undefined);
}

/**
 * Texto legible del error del servidor (409: ya laminando, 429: servidor ocupado).
 * FastAPI manda `{"detail": "..."}`; un proxy puede responder con HTML.
 */
export async function readSliceError(res: Response): Promise<string> {
  const text = await res.text();
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return text || `HTTP ${res.status}`;
  }
  if (parsed instanceof Object && "detail" in parsed) {
    // Solo la forma de texto de `detail` es un mensaje; un 422 trae una lista.
    const detail = String(parsed.detail);
    if (Object.is(detail, parsed.detail) && detail) return detail;
  }
  return text || `HTTP ${res.status}`;
}

/**
 * Un resultado sin adjuntar es temporal: se descarta al cerrar el laminador o la
 * página. Devuelve la referencia al resultado pendiente, que sirve para descartar
 * el anterior si al volver a laminar el nuevo trabajo falla.
 */
export function usePendingStagedGcode(
  resultGcode: string | null,
  attachedGcode: string | null,
): MutableRefObject<string | null> {
  const pending = useRef<string | null>(null);

  useEffect(() => {
    pending.current = resultGcode && resultGcode !== attachedGcode ? resultGcode : null;
  }, [resultGcode, attachedGcode]);

  useEffect(() => {
    const discardPending = () => discardStagedGcode(pending.current);
    window.addEventListener("pagehide", discardPending);
    return () => {
      window.removeEventListener("pagehide", discardPending);
      discardPending();
    };
  }, []);

  return pending;
}
