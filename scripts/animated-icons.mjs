/**
 * Icônes animées (lucide-animated) : installation et génération de l'index.
 *
 *   node scripts/animated-icons.mjs add <NomLucide> <slug>   # ex. add Mail mail
 *   node scripts/animated-icons.mjs sync                     # normalise + régénère l'index
 *
 * - `add` télécharge https://lucide-animated.com/r/<slug>.json dans
 *   src/components/icons/animated/<slug>.tsx, l'ajoute au manifeste puis lance `sync`.
 * - `sync` remplace le <div> d'enveloppe de chaque icône par un <span> (un <div>
 *   est interdit dans un <p> ou un <button> : erreur d'hydratation React), puis
 *   régénère src/components/icons/index.tsx à partir du manifeste.
 *
 * Le NomLucide est le nom d'export de lucide-react remplacé (ex. "Undo2").
 */
import fs from "node:fs";
import path from "node:path";

const DIR = "src/components/icons/animated";
const MANIFEST = path.join(DIR, "manifest.json");
const INDEX = "src/components/icons/index.tsx";

const readManifest = () => JSON.parse(fs.readFileSync(MANIFEST, "utf8"));

/** <div> d'enveloppe → <span> (affichage inchangé : la classe passée est « contents »). */
function normalize(file) {
  const before = fs.readFileSync(file, "utf8");
  const after = before
    .replace(/<div(\s|>)/g, "<span$1")
    .replace(/<\/div>/g, "</span>")
    .replace(/HTMLDivElement/g, "HTMLSpanElement");
  if (after !== before) fs.writeFileSync(file, after);
  if (/<div[\s>]/.test(after)) throw new Error(`${file}: <div> restant`);
  return after !== before;
}

function exportName(source, slug) {
  const m = source.match(/export \{ (?:\w+ as )?(\w+) \}/) ?? source.match(/export const (\w+Icon) = forwardRef/);
  if (!m) throw new Error(`${slug}: export introuvable`);
  return m[1];
}

function generateIndex(manifest) {
  let out = `"use client";

/**
 * Icônes de l'application — FICHIER GÉNÉRÉ par scripts/animated-icons.mjs
 * (ne pas modifier à la main : éditer le manifeste puis lancer \`sync\`).
 *
 * Point d'import unique pour toutes les icônes (\`@/components/icons\`) :
 * - les icônes disponibles dans lucide-animated (src/components/icons/animated,
 *   installées depuis https://lucide-animated.com) sont animées ;
 * - les autres restent les icônes statiques de lucide-react.
 *
 * Les icônes animées gardent l'API de lucide-react (\`size\`, \`className\`,
 * \`aria-*\`) et s'animent au survol du bouton / lien / onglet qui les contient
 * (pas seulement de l'icône), ou de l'icône seule si elle est isolée.
 * L'animation est désactivée si l'utilisateur préfère réduire les animations.
 */

import { forwardRef, useEffect, useRef, type ComponentType, type RefAttributes } from "react";
import type { LucideIcon, LucideProps } from "lucide-react";
import { cn } from "@/lib/utils";
`;
  for (const { name, slug } of manifest) {
    const src = fs.readFileSync(path.join(DIR, `${slug}.tsx`), "utf8");
    out += `import { ${exportName(src, slug)} as Animated${name} } from "./animated/${slug}";\n`;
  }
  out += `
export * from "lucide-react";

interface AnimationHandle {
  startAnimation: () => void;
  stopAnimation: () => void;
}

type AnimatedComponent = ComponentType<{ size?: number; className?: string } & RefAttributes<AnimationHandle>>;

/** Éléments dont le survol déclenche l'animation de l'icône qu'ils contiennent. */
const HOVER_TRIGGER =
  'button, a, summary, label, [role="button"], [role="tab"], [role="menuitem"], [role="menuitemradio"], [role="option"], [role="radio"], [data-icon-trigger]';

function prefersReducedMotion() {
  return typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
}

function animated(Icon: AnimatedComponent, name: string): LucideIcon {
  const Wrapped = forwardRef<SVGSVGElement, LucideProps>(function AnimatedLucideIcon(
    // strokeWidth / absoluteStrokeWidth : le tracé est piloté par l'animation.
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    { size = 24, className, style, color, strokeWidth, absoluteStrokeWidth, children, ...rest },
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    _ref,
  ) {
    const hostRef = useRef<HTMLSpanElement>(null);
    const handleRef = useRef<AnimationHandle>(null);

    useEffect(() => {
      const host = hostRef.current;
      if (!host) return;
      const target = (host.parentElement?.closest(HOVER_TRIGGER) as HTMLElement | null) ?? host;
      const start = () => {
        if (!prefersReducedMotion()) handleRef.current?.startAnimation();
      };
      const stop = () => handleRef.current?.stopAnimation();
      target.addEventListener("pointerenter", start);
      target.addEventListener("pointerleave", stop);
      return () => {
        target.removeEventListener("pointerenter", start);
        target.removeEventListener("pointerleave", stop);
      };
    }, []);

    const px = typeof size === "number" ? size : Number.parseFloat(String(size)) || 24;
    // Taille donnée par une classe (size-4, h-3 w-3…) : l'icône remplit son conteneur.
    const sizedByClass = /(^|\\s)(size|w|h)-/.test(className ?? "");
    const labelled = Boolean(rest["aria-label"]);

    return (
      <span
        {...(rest as Record<string, unknown>)}
        ref={hostRef}
        data-icon={name}
        role={labelled ? "img" : undefined}
        aria-hidden={labelled ? undefined : true}
        className={cn("inline-flex w-fit shrink-0 items-center justify-center", sizedByClass && "[&_svg]:size-full", className)}
        style={color ? { ...style, color } : style}
      >
        <Icon ref={handleRef} size={px} className="contents" />
        {children}
      </span>
    );
  });
  Wrapped.displayName = name;
  return Wrapped as unknown as LucideIcon;
}

`;
  for (const { name } of manifest) out += `export const ${name} = animated(Animated${name}, "${name}");\n`;
  fs.writeFileSync(INDEX, out);
}

function sync() {
  const manifest = readManifest();
  let changed = 0;
  for (const { slug } of manifest) if (normalize(path.join(DIR, `${slug}.tsx`))) changed++;
  generateIndex(manifest);
  console.log(`${manifest.length} icônes animées (${changed} normalisées), index régénéré.`);
}

async function add(name, slug) {
  if (!/^[A-Z][A-Za-z0-9]*$/.test(name) || !/^[a-z0-9-]+$/.test(slug)) throw new Error("usage : add <NomLucide> <slug>");
  const res = await fetch(`https://lucide-animated.com/r/${slug}.json`);
  if (!res.ok) throw new Error(`${slug} : HTTP ${res.status} (icône inconnue de lucide-animated ?)`);
  const item = await res.json();
  const content = item?.files?.[0]?.content;
  if (typeof content !== "string") throw new Error(`${slug} : contenu introuvable`);
  // Garde-fou : une icône n'importe que React, motion et cn.
  for (const m of content.matchAll(/from "([^"]+)"/g)) {
    if (!["react", "motion/react", "@/lib/utils"].includes(m[1])) throw new Error(`${slug} : import inattendu « ${m[1]} »`);
  }
  if (/fetch\(|eval\(|dangerouslySetInnerHTML|localStorage/.test(content)) throw new Error(`${slug} : code inattendu`);
  fs.writeFileSync(path.join(DIR, `${slug}.tsx`), content);
  const manifest = readManifest().filter((m) => m.name !== name);
  manifest.push({ name, slug });
  fs.writeFileSync(MANIFEST, JSON.stringify(manifest, null, 2) + "\n");
  sync();
}

const [cmd, ...args] = process.argv.slice(2);
if (cmd === "sync") sync();
else if (cmd === "add") await add(args[0], args[1]);
else {
  console.error("usage : node scripts/animated-icons.mjs add <NomLucide> <slug> | sync");
  process.exit(1);
}
