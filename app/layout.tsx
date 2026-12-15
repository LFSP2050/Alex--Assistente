import type { Metadata } from "next";
import "./globals.css";
export const metadata: Metadata = {
  title: "ALEX — Assistente Pessoal",
  description: "Centro de controlo pessoal ALEX.",
  applicationName: "ALEX",
  appleWebApp: { capable: true, statusBarStyle: "black-translucent", title: "ALEX" },
  icons: { apple: "/icon.svg", icon: "/icon.svg" },
};
export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) { return <html lang="pt-PT"><body>{children}</body></html>; }