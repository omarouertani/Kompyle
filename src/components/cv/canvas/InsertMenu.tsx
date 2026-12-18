"use client";

import React, { useRef, useState } from "react";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuTrigger, DropdownMenuItem,
  DropdownMenuGroup, DropdownMenuSub, DropdownMenuSubTrigger,
} from "@/components/ui/dropdown-menu";
import { useTranslations } from "next-intl";
import { Plus, Type, Minus, Square, Circle, ImagePlus, Shapes, ChevronRight, Icon } from "@/components/icons";
import { PhotoCropDialog } from "../PhotoCropDialog";
import { toast } from "sonner";
import { toolbarPill } from "./toolbar-styles";
import type { FreeElementKind } from "@/types/cv";
import { resizeImageToDataUrl } from "@/utils/resize-image";
import { MAX_FREE_IMAGE_CHARS } from "@/lib/free-elements";
import { CV_ICON_NAMES, cvIconNode, type CvIconName } from "@/lib/cv-icons";

type InsertKey = "insert_text" | "insert_line" | "insert_rect" | "insert_ellipse" | "insert_image" | "insert_icon";
const ITEMS: Array<{ kind: FreeElementKind; icon: React.ReactNode; key: InsertKey }> = [
  { kind: "text", icon: <Type size={12} />, key: "insert_text" },
  { kind: "line", icon: <Minus size={12} />, key: "insert_line" },
  { kind: "rect", icon: <Square size={12} />, key: "insert_rect" },
  { kind: "ellipse", icon: <Circle size={12} />, key: "insert_ellipse" },
  { kind: "image", icon: <ImagePlus size={12} />, key: "insert_image" },
  { kind: "icon", icon: <Shapes size={12} />, key: "insert_icon" },
];

export interface InsertedImage {
  src: string;
  width: number;
  height: number;
}

export type InsertHandler = (kind: FreeElementKind, image?: InsertedImage, iconName?: CvIconName) => void;

/** Image choisie → data URL réduite (PNG gardé si possible pour la transparence,
 *  sinon JPEG), sous `MAX_FREE_IMAGE_CHARS`. Rejette si impossible. */
async function prepareImage(file: File): Promise<InsertedImage> {
  const attempts: Array<[number, number, "png" | "jpeg"]> = [
    ...(file.type === "image/png" ? ([[800, 1, "png"]] as Array<[number, number, "png"]>) : []),
    [1000, 0.85, "jpeg"],
    [700, 0.8, "jpeg"],
  ];
  let src = "";
  for (const [side, q, fmt] of attempts) {
    src = await resizeImageToDataUrl(file, side, q, fmt);
    if (src.length <= MAX_FREE_IMAGE_CHARS) break;
  }
  if (src.length > MAX_FREE_IMAGE_CHARS) throw new Error("Image too large");
  const img = new Image();
  await new Promise<void>((resolve, reject) => {
    img.onload = () => resolve();
    img.onerror = () => reject(new Error("decode"));
    img.src = src;
  });
  return { src, width: img.naturalWidth, height: img.naturalHeight };
}

/** Bouton « Insérer » de la barre d'outils : ajoute un élément libre sur la
 *  page active. */
export function InsertMenu({ onInsert, onPhoto }: { onInsert: InsertHandler; onPhoto?: (url: string) => void }) {
  const t = useTranslations("Canvas");
  const [open, setOpen] = useState(false);
  const photoRef = useRef<HTMLInputElement>(null);
  const [cropFile, setCropFile] = useState<File | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const onFile = async (file: File | undefined) => {
    if (!file) return;
    try {
      onInsert("image", await prepareImage(file));
    } catch {
      toast.error(t("insert_image_error"));
    }
  };

  return (
    <DropdownMenu open={open} onOpenChange={setOpen}>
      <DropdownMenuTrigger
        data-tour="insert-canvas-element"
        type="button"
        className={toolbarPill(open)}
        title={t("insert")}
        aria-label={t("insert")}
      >
        <Plus size={10} />
        <span className="toolbar-pill-label">{t("insert")}</span>
      </DropdownMenuTrigger>
      <input
        ref={fileRef}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        className="hidden"
        onChange={(e) => {
          void onFile(e.target.files?.[0]);
          e.target.value = "";
        }}
      />
      <input ref={photoRef} type="file" accept="image/*" hidden onChange={e => {
        setCropFile(e.target.files?.[0] ?? null);
        e.target.value = "";
      }} />
      {cropFile && <PhotoCropDialog file={cropFile} onCancel={() => setCropFile(null)}
        onConfirm={url => { onPhoto?.(url); setCropFile(null); }}
        onError={() => { setCropFile(null); toast.error(t("insert_image_error")); }} />}
      <DropdownMenuContent align="start" data-canvas-toolbar aria-label={t("insert")}>
        <DropdownMenuGroup>
          {onPhoto && (
            <DropdownMenuItem onClick={() => photoRef.current?.click()}>
              <ImagePlus size={14} /> {t("insert_portrait")}
            </DropdownMenuItem>
          )}
          {ITEMS.map(({ kind, icon, key }) => kind === "icon" ? (
            <DropdownMenuSub key={kind}>
              <DropdownMenuSubTrigger>
                {icon}{t(key)}<ChevronRight className="ml-auto" />
              </DropdownMenuSubTrigger>
              <DropdownMenuContent side="right" align="start" data-canvas-toolbar aria-label={t(key)}>
                <DropdownMenuGroup>
                  {CV_ICON_NAMES.map(name => (
                    <DropdownMenuItem key={name} onClick={() => onInsert("icon", undefined, name)}>
                      <Icon iconNode={cvIconNode(name) ?? []} size={16} />
                      {t(`icon_names.${name}`)}
                    </DropdownMenuItem>
                  ))}
                </DropdownMenuGroup>
              </DropdownMenuContent>
            </DropdownMenuSub>
          ) : (
            <DropdownMenuItem key={kind} onClick={() => {
              if (kind === "image") fileRef.current?.click();
              else onInsert(kind);
            }}>
              {icon}{t(key)}
            </DropdownMenuItem>
          ))}
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
