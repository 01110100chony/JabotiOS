import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import "./globals.css";
const workFont = localFont({
  src: "./fonts/manrope.ttf",
  variable: "--font-work",
  display: "swap",
  weight: "200 800",
});
export const metadata: Metadata = {
  title: {
    default: "jabotiOS — Trabalho bem feito, de ponta a ponta",
    template: "%s · jabotiOS",
  },
  description:
    "Clientes, demandas, orçamentos e serviços em um lugar. Mais clareza para sua equipe. Mais cuidado com cada cliente.",
  manifest: "/manifest.webmanifest",
};
export const viewport: Viewport = { themeColor: "#173c31" };
export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html
      data-scroll-behavior="smooth"
      lang="pt-BR"
      className={workFont.variable}
    >
      <body>{children}</body>
    </html>
  );
}
