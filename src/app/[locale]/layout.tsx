import type { Metadata } from "next";
import {
  Inter,
  Playfair_Display,
  Lato,
  Montserrat,
  Poppins,
  Open_Sans,
  Source_Sans_3,
  Merriweather,
  Gelasio,
} from "next/font/google";
import { NextIntlClientProvider } from "next-intl";
import { getMessages, getTranslations } from "next-intl/server";
import { notFound } from "next/navigation";
import { routing } from "@/i18n/routing";
import { ThemeProvider } from "@/components/ThemeProvider";
import { TooltipProvider } from "@/components/ui/tooltip";
import { Toaster } from "@/components/ui/sonner";
import chrome from "../../../desktop/chrome.json";
import "../globals.css";

const inter = Inter({
  subsets: ["latin", "latin-ext"],
  variable: "--font-inter",
  display: "swap",
});

const playfair = Playfair_Display({
  subsets: ["latin"],
  variable: "--font-serif",
  preload: false,
  display: "swap",
});

// ── Pack de polices pro (synchronisé avec pdf-fonts.ts pour parité canvas↔PDF).
//    next/font auto-héberge les .ttf ; les .ttf gstatic équivalents sont
//    enregistrés côté PDF. Poids 400/700 + italiques pour couvrir gras/italique.
//    NOTE: next/font exige des tableaux LITTÉRAUX pour weight/style (pas de spread). ──
const lato = Lato({ preload: false, subsets: ["latin"], weight: ["400", "700"], style: ["normal", "italic"], variable: "--font-lato", display: "swap" });
const montserrat = Montserrat({ preload: false, subsets: ["latin"], weight: ["400", "600", "700"], style: ["normal", "italic"], variable: "--font-montserrat", display: "swap" });
const poppins = Poppins({ preload: false, subsets: ["latin"], weight: ["400", "600", "700"], style: ["normal", "italic"], variable: "--font-poppins", display: "swap" });
const openSans = Open_Sans({ preload: false, subsets: ["latin"], weight: ["400", "600", "700"], style: ["normal", "italic"], variable: "--font-opensans", display: "swap" });
const sourceSans = Source_Sans_3({ preload: false, subsets: ["latin"], weight: ["400", "600", "700"], style: ["normal", "italic"], variable: "--font-sourcesans", display: "swap" });
const merriweather = Merriweather({ preload: false, subsets: ["latin"], weight: ["400", "600", "700"], style: ["normal", "italic"], variable: "--font-merriweather", display: "swap" });
const gelasio = Gelasio({ preload: false, subsets: ["latin"], weight: ["400", "600", "700"], style: ["normal", "italic"], variable: "--font-gelasio", display: "swap" });

const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL || "http://localhost:3000";
export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "Meta" });
  const title = t("title");
  const description = t("description");
  return {
    metadataBase: new URL(SITE_URL),
    title,
    description,
    openGraph: {
      title,
      description,
      url: SITE_URL,
      siteName: "Kompyle",
      images: [{ url: "/og-image.png", width: 1280, height: 640, alt: "Kompyle" }],
      type: "website",
      locale: locale === "fr" ? "fr_FR" : "en_US",
    },
    twitter: {
      card: "summary_large_image",
      title,
      description,
      images: ["/og-image.png"],
    },
  };
}

export default async function LocaleLayout({
  children,
  params
}: Readonly<{
  children: React.ReactNode;
  params: Promise<{ locale: string }>;
}>) {
  const resolvedParams = await params;
  const locale = resolvedParams.locale;

  if (!(routing.locales as readonly string[]).includes(locale)) {
    notFound();
  }

  const messages = await getMessages();

  return (
    <html
      style={{
        "--chrome-light": chrome.light.color,
        "--chrome-dark": chrome.dark.color,
        "--ink-light": chrome.light.symbolColor,
        "--ink-dark": chrome.dark.symbolColor,
      } as React.CSSProperties}
      lang={locale}
      className={[
        inter.variable,
        playfair.variable,
        lato.variable,
        montserrat.variable,
        poppins.variable,
        openSans.variable,
        sourceSans.variable,
        merriweather.variable,
        gelasio.variable,
      ].join(" ")}
      suppressHydrationWarning
    >
      <head>
        {/* Apply device preferences before the first paint, including dark system themes. */}
        <script dangerouslySetInnerHTML={{ __html: `try {
          const root = document.documentElement;
          if (localStorage.getItem('kompyle_ui_density') === 'compact') root.dataset.density = 'compact';
          if (localStorage.getItem('kompyle_ui_black') === 'oled') root.dataset.black = 'oled';
        } catch {}` }} />
      </head>
      <body className="font-sans antialiased" suppressHydrationWarning>
        <NextIntlClientProvider messages={messages}>
          <ThemeProvider attribute="class" defaultTheme="system" enableSystem disableTransitionOnChange>
            <TooltipProvider>
              {children}
              <Toaster />
            </TooltipProvider>
          </ThemeProvider>
        </NextIntlClientProvider>
      </body>
    </html>
  );
}
