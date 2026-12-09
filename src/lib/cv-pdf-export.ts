import { ApiError, readApiError } from "@/lib/api-error";
import type { CVData } from "@/types/cv";

export interface RenderedCvPdf {
  blob: Blob;
  /** Page count measured on the rendered file. */
  pages: number;
}

/**
 * The exported PDF, exactly as it is downloaded: one request shared by the
 * download and the ATS check of the final file, so the check reads the very
 * bytes the user sends.
 */
export async function renderCvPdf(data: CVData, template: string, signal?: AbortSignal): Promise<RenderedCvPdf> {
  const res = await fetch("/api/render-pdf?pageCount=1", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ data, template }),
    signal,
  });
  if (!res.ok) throw await readApiError(res);
  const blob = await res.blob();
  const pages = Number(res.headers.get("X-PDF-Pages"));
  if (!Number.isInteger(pages) || pages < 1 || blob.size === 0) throw new ApiError("render_failed");
  return { blob, pages };
}
