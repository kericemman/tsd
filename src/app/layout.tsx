import type { Metadata, Viewport } from "next";
import "@fontsource/instrument-serif/400.css";
import "@fontsource/instrument-serif/400-italic.css";
import "@fontsource-variable/source-serif-4/wght.css";
import "@fontsource-variable/source-sans-3/wght.css";
import "@fontsource-variable/source-sans-3/wght-italic.css";
import "./globals.css";
import "./publication.css";
import "./newsroom.css";
import "./signup.css";
import { brand } from "@/modules/domain/brand";
import { publicSiteUrl } from "@/lib/public-urls";

export const metadata: Metadata = {
  applicationName: brand.name,
  title: { default: brand.name, template: `%s | ${brand.name}` },
  description: brand.description,
  category: "technology",
  metadataBase: new URL(publicSiteUrl()),
  alternates: { types: { "application/rss+xml": "/rss.xml" } },
  icons: {
    icon: [
      { url: brand.assets.favicon, type: "image/svg+xml" },
      { url: brand.assets.faviconIco, type: "image/x-icon" },
    ],
    apple: [{ url: brand.assets.faviconPng }],
  },
  openGraph: {
    type: "website",
    siteName: brand.name,
    title: brand.name,
    description: brand.description,
    locale: brand.locale,
    url: publicSiteUrl(),
    images: [{ url: brand.defaultSocialImage, alt: `${brand.name} social avatar` }],
  },
  twitter: {
    card: "summary",
    title: brand.name,
    description: brand.description,
    images: [{ url: brand.defaultSocialImage, alt: `${brand.name} social avatar` }],
  },
  robots:
    process.env.PUBLICATION_LIVE === "true"
      ? { index: true, follow: true }
      : { index: false, follow: false },
};

export const viewport: Viewport = { themeColor: brand.colors.ink };

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang={brand.language}>
      <body>{children}</body>
    </html>
  );
}
