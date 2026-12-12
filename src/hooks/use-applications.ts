"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { fetchJson, readApiError } from "@/lib/api-error";
import { applicationFormSchema, type Application, type ApplicationAudit, type ApplicationForm } from "@/lib/applications";

const jsonHeaders = { "Content-Type": "application/json" };
export const APPLICATIONS_API = "/api/applications";

export function useApplications(active: boolean) {
  const [load, setLoad] = useState<"loading" | "ready" | "error">("loading");
  const [retry, setRetry] = useState(0);
  const [items, setItems] = useState<Application[]>([]);
  const mutation = useRef(0);
  const refresh = useCallback(async (signal?: AbortSignal) => {
    const version = mutation.current;
    const list = await fetchJson<Application[]>(APPLICATIONS_API, { method: "GET", signal });
    if (!signal?.aborted && mutation.current === version) setItems(list);
  }, []);

  const remember = useCallback((item: Application) => {
    mutation.current += 1;
    setItems((old) => {
      const current = old.find((a) => a.id === item.id);
      if (current && (current.revision > item.revision || (current.revision === item.revision &&
        (current.audit?.checkedAt ?? "") > (item.audit?.checkedAt ?? "")))) return old;
      return [item, ...old.filter((a) => a.id !== item.id)];
    });
    return item;
  }, []);

  const create = async (id: string, data: ApplicationForm, audit: ApplicationAudit | null) =>
    remember(await fetchJson<Application>(APPLICATIONS_API, {
      method: "POST", headers: jsonHeaders, body: JSON.stringify({ ...data, id, audit }),
    }));

  const update = async (item: Application, data: ApplicationForm) =>
    remember(await fetchJson<Application>(`${APPLICATIONS_API}/${item.id}`, {
      method: "PATCH", headers: jsonHeaders, body: JSON.stringify({ action: "edit", revision: item.revision, data: applicationFormSchema.parse(data) }),
    }));

  const saveAudit = (item: Application, audit: ApplicationAudit) =>
    fetchJson<Application>(`${APPLICATIONS_API}/${item.id}`, {
      method: "PATCH", headers: jsonHeaders, body: JSON.stringify({
        action: "audit", audit, posting: item.posting, documentId: item.documentId,
      }),
    }).then(remember);

  const remove = async (id: string) => {
    const response = await fetch(`${APPLICATIONS_API}/${id}`, { method: "DELETE" });
    if (!response.ok) throw await readApiError(response);
    mutation.current += 1;
    setItems((old) => old.filter((a) => a.id !== id));
  };

  useEffect(() => {
    if (!active) return;
    const controller = new AbortController();
    void refresh(controller.signal).then(() => {
      if (!controller.signal.aborted) setLoad("ready");
    }, () => {
      if (!controller.signal.aborted) setLoad("error");
    });
    return () => controller.abort();
  }, [active, refresh, retry]);

  const reload = () => {
    setLoad("loading");
    setRetry((n) => n + 1);
  };
  return { items, refresh, create, update, remove, saveAudit, load, reload };
}
