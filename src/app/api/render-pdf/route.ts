import { NextRequest, NextResponse } from "next/server";
import React from "react";
import { renderToBuffer, type DocumentProps } from "@react-pdf/renderer";
import CVTemplateCanadian from "@/components/cv/CVTemplateCanadian";
import { currentTemplateData } from "@/lib/cv-layout";
import { readRenderRequest } from "@/lib/render-request";
import { apiError } from "@/lib/api-response";

const RENDER_TIMEOUT_MS = 30_000;

export async function POST(req: NextRequest) {
  const parsed = await readRenderRequest(req, "pdf");
  if (parsed instanceof Response) return parsed;
  const { data, template, originalData, sideBySide } = parsed;

  let timer: ReturnType<typeof setTimeout> | undefined;
  try {

    // Les templates renvoient un <Document> : on le type comme tel pour renderToBuffer.
    const doc = React.createElement(CVTemplateCanadian, {
      data: currentTemplateData(data, template),
      collection: true,
      originalData: sideBySide && originalData ? originalData : undefined,
    }) as unknown as React.ReactElement<DocumentProps>;

    const buffer = await Promise.race([
      renderToBuffer(doc),
      new Promise<never>((_, reject) => {
        timer = setTimeout(
          () => reject(new Error(`renderToBuffer timed out after ${RENDER_TIMEOUT_MS}ms`)),
          RENDER_TIMEOUT_MS,
        );
      }),
    ]);

    const headers: Record<string, string> = {
      "Content-Type": "application/pdf",
      "Cache-Control": "private, max-age=5",
    };
    if (req.nextUrl.searchParams.get("pageCount") === "1") {
      const { getDocumentProxy } = await import("unpdf");
      const pdf = await getDocumentProxy(new Uint8Array(buffer));
      try {
        headers["X-PDF-Pages"] = String(pdf.numPages);
      } finally {
        await pdf.loadingTask.destroy();
      }
    }
    return new NextResponse(new Uint8Array(buffer), {
      status: 200,
      headers,
    });
  } catch (err) {
    const timedOut = err instanceof Error && err.message.startsWith("renderToBuffer timed out");
    console.error("[render-pdf] failed:", timedOut ? "timeout" : err instanceof Error ? err.name : typeof err);
    return timedOut ? apiError("timeout", 504) : apiError("render_failed", 500);
  } finally {
    if (timer) clearTimeout(timer);
  }
}
