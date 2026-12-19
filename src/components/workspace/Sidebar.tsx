"use client";

import { createContext, useContext, useLayoutEffect, useState, useSyncExternalStore, type ReactNode } from "react";
import { createPortal } from "react-dom";
import type { DocumentView } from "@/components/Header";

type Owner = DocumentView | "settings" | "library" | "import";
const Sidebar = createContext<{
  owner: Owner;
  host: HTMLDivElement | null;
  setHost: (node: HTMLDivElement | null) => void;
} | null>(null);

const query = "(min-width: 64rem)";
function subscribe(refresh: () => void) {
  const media = window.matchMedia(query);
  media.addEventListener("change", refresh);
  return () => media.removeEventListener("change", refresh);
}

export function SidebarProvider({ owner, children }: { owner: Owner; children: ReactNode }) {
  const [host, setHost] = useState<HTMLDivElement | null>(null);
  const desktop = useSyncExternalStore(subscribe, () => window.matchMedia(query).matches, () => false);
  return <Sidebar.Provider value={{ owner, host: desktop ? host : null, setHost }}>{children}</Sidebar.Provider>;
}

export function SidebarSlot() {
  const context = useContext(Sidebar);
  return <div className="sidebar-slot" ref={context?.setHost} />;
}

export function useSidebarHost(owner: Owner) {
  const context = useContext(Sidebar);
  return context?.owner === owner ? context.host : null;
}

/** Keep state and event handlers in the page. Only its active panel moves
 * into the shared rail. Narrow windows keep the page's inline layout. */
export function SidebarPanel({ host, width, title, children }: {
  host: HTMLDivElement | null;
  width: number;
  title?: string;
  children: ReactNode;
}) {
  useLayoutEffect(() => {
    const workspace = host?.closest<HTMLElement>("[data-desktop-workspace]");
    if (!workspace) return;
    workspace.style.setProperty("--context-width", width + "px");
    return () => { workspace.style.removeProperty("--context-width"); };
  }, [host, width]);
  if (!host) return children;
  return createPortal(
    <div className="@container flex h-full min-h-0 flex-col">
      {title && <h2 className="flex min-h-12 shrink-0 items-center px-4 text-[15px] font-semibold tracking-tight">{title}</h2>}
      {children}
    </div>, host);
}
