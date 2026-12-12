import type { NextConfig } from "next";
import createNextIntlPlugin from 'next-intl/plugin';

const withNextIntl = createNextIntlPlugin(
  './src/i18n/request.ts'
);

const nextConfig: NextConfig = {
  reactCompiler: true,
  // PGlite (embedded PostgreSQL) loads its .wasm/.data files from its own folder.
  serverExternalPackages: ["@react-pdf/renderer", "@electric-sql/pglite"],
  output: "standalone",
  // Les polices PDF sont lues sur disque par react-pdf (src/utils/pdf-fonts.ts) :
  // les embarquer dans la route serveur (utile hors Docker, ex. Vercel).
  outputFileTracingIncludes: {
    "/api/render-pdf": ["./public/fonts/**/*"],
    // Schema applied by the embedded database (src/lib/db.ts) at startup.
    "/api/cv-profiles": ["./scripts/init.sql"],
    "/api/cv-profiles/[id]": ["./scripts/init.sql"],
    "/api/cv-revisions": ["./scripts/init.sql"],
    "/api/cv-revisions/[id]": ["./scripts/init.sql"],
    "/api/applications/**": ["./scripts/init.sql"],
    "/api/applications": ["./scripts/init.sql"],
    "/api/workspace-backup": ["./scripts/init.sql"],
  },
  // Pastille « N » des dev tools Next : déplacée hors de la sidebar (dev-only,
  // absente du build de production de toute façon).
  devIndicators: {
    position: "bottom-right",
  },
};

export default withNextIntl(nextConfig);
