import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";

import "./globals.css";

const manrope = localFont({
  src: "./fonts/manrope.ttf",
  display: "swap",
  variable: "--font-manrope",
  weight: "200 800",
});

const publicSans = localFont({
  src: "./fonts/public-sans.ttf",
  display: "swap",
  variable: "--font-public-sans",
  weight: "100 900",
});

export const metadata: Metadata = {
  title: "jabotiOS",
  description: "Operação simples para equipes de serviço.",
  manifest: "/manifest.webmanifest",
};

export const viewport: Viewport = {
  themeColor: "#173224",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="pt-BR" className={`${manrope.variable} ${publicSans.variable}`}>
      <body>{children}</body>
    </html>
  );
}
