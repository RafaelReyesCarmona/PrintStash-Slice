/*
 * Un G-code laminado que no se adjunta es temporal y ocupa espacio en el volumen.
 * La interfaz lo descarta al cerrar el laminador o la página, salvo que ya esté
 * guardado en la ficha del modelo, y muestra el motivo cuando el servidor rechaza
 * un reintento (409 ya laminando, 429 servidor ocupado).
 */

import { renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { discardStagedGcode, readSliceError, usePendingStagedGcode } from "@/lib/slicer-staging";

const STAGED = "/data/staging/slicer/file_7_aaaaaaaa.gcode";
const DELETE_URL = "/api/v1/slicer/staging/file_7_aaaaaaaa.gcode";

let fetchMock: ReturnType<typeof vi.fn<typeof fetch>>;

beforeEach(() => {
  fetchMock = vi.fn<typeof fetch>(() => Promise.resolve(new Response("{}")));
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("discardStagedGcode", () => {
  it("asks the server to delete the staged file by name, surviving a page close", () => {
    discardStagedGcode(STAGED);

    expect(fetchMock).toHaveBeenCalledWith(DELETE_URL, { method: "DELETE", keepalive: true });
  });

  it("does nothing without a result", () => {
    discardStagedGcode(null);

    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("never throws when the request fails", async () => {
    fetchMock.mockRejectedValueOnce(new Error("offline"));

    expect(() => discardStagedGcode(STAGED)).not.toThrow();
    await Promise.resolve();
  });
});

describe("usePendingStagedGcode", () => {
  it("discards an unattached result when the slicer closes", () => {
    const { unmount } = renderHook(() => usePendingStagedGcode(STAGED, null));

    unmount();

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0]?.[0]).toBe(DELETE_URL);
  });

  it("keeps nothing to discard once the result is attached to the model", () => {
    const { unmount } = renderHook(() => usePendingStagedGcode(STAGED, STAGED));

    unmount();

    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("does not call the server when nothing was sliced", () => {
    const { unmount } = renderHook(() => usePendingStagedGcode(null, null));

    unmount();

    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("discards when the page is closed", () => {
    const { unmount } = renderHook(() => usePendingStagedGcode(STAGED, null));

    window.dispatchEvent(new Event("pagehide"));
    expect(fetchMock).toHaveBeenCalledTimes(1);

    unmount();
  });

  it("tracks the latest result, which is what a failed retry must clean up", () => {
    const { result, rerender } = renderHook<
      ReturnType<typeof usePendingStagedGcode>,
      { staged: string | null }
    >(({ staged }) => usePendingStagedGcode(staged, null), {
      initialProps: { staged: STAGED },
    });
    expect(result.current.current).toBe(STAGED);

    rerender({ staged: null });

    expect(result.current.current).toBeNull();
  });
});

describe("readSliceError", () => {
  it("shows the server's explanation for a rejected retry", async () => {
    const res = new Response(
      JSON.stringify({ detail: "Ya hay un laminado en curso para este archivo." }),
      {
        status: 409,
      },
    );

    expect(await readSliceError(res)).toBe("Ya hay un laminado en curso para este archivo.");
  });

  it("falls back to the raw body, then to the status", async () => {
    expect(await readSliceError(new Response("CLI code 1", { status: 500 }))).toBe("CLI code 1");
    expect(await readSliceError(new Response("", { status: 502 }))).toBe("HTTP 502");
  });
});
