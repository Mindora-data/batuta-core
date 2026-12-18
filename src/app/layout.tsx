import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import { Outfit } from "next/font/google";
import "./globals.css";

const sans = Outfit({
  subsets: ["latin"],
  weight: ["400", "500", "600"],
  variable: "--font-sans",
  display: "swap",
});

export const metadata: Metadata = {
  title: "Batuta",
  description: "Un Director y su equipo, sobre los mismos archivos. Sin copiar y pegar.",
  applicationName: "Batuta",
  manifest: "/manifest.webmanifest",
  icons: {
    icon: [{ url: "/icon-512.png", sizes: "512x512", type: "image/png" }],
    apple: [{ url: "/icon-512.png", sizes: "512x512" }],
  },
  appleWebApp: { capable: true, title: "Batuta", statusBarStyle: "default" },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#FFFFFF",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="es" className={sans.variable}>
      <body className="font-sans">{children}</body>
    </html>
  );
}
