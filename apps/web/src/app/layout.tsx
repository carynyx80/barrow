import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import { Archivo, Inter_Tight, JetBrains_Mono } from "next/font/google";
import { brand } from "@squawk/config";
import { Providers } from "@/components/Providers";
import { Shell } from "@/components/Shell";
import { ModeSync } from "@/components/ModeSync";
import { serverRuntimeConfig } from "@/lib/runtime";
import "./globals.css";

export const dynamic = "force-dynamic";

// Archivo carries the width axis: condensed (62–75) for numerals and headlines, expanded (112–125) for labels.
const archivo = Archivo({ subsets: ["latin"], axes: ["wdth"], variable: "--font-archivo", display: "swap" });
const inter = Inter_Tight({ subsets: ["latin"], variable: "--font-inter", display: "swap" });
const mono = JetBrains_Mono({ subsets: ["latin"], variable: "--font-mono", display: "swap" });

export const metadata: Metadata = {
  title: { default: `${brand.name} · ${brand.tagline}`, template: `%s · ${brand.name}` },
  description: "A social trading floor on Robinhood Chain. Deposit USDG, trade perps and synthetic spot at live Chainlink index prices, copy or fade live calls in three minutes. Custodial: deposits are held in Squawk's company wallet.",
  icons: { icon: "/brand/mark.svg" },
  openGraph: { title: brand.name, description: brand.tagline, type: "website" },
};
export const viewport: Viewport = { themeColor: "#000000", colorScheme: "dark", width: "device-width", initialScale: 1 };

export default function RootLayout({ children }: { children: ReactNode }) {
  const rt = serverRuntimeConfig();
  const boot = `window.__SQUAWK__=${JSON.stringify(rt).replace(/</g, "\\u003c")};
try{var d=document.documentElement;d.dataset.rail=localStorage.getItem("sq_rail")==="1"?"1":"0";
if(sessionStorage.getItem("sq_intro")==="1")d.classList.add("intro-seen");
var m=localStorage.getItem("sq_mode");var p=location.pathname;
d.dataset.mode=(p.indexOf("/proof")===0||p.indexOf("/docs")===0)?"terminal":(m==='"terminal"'?"terminal":"floor");
var mo=localStorage.getItem("sq_motion");if(mo==='"reduced"'||(mo!=='"full"'&&matchMedia("(prefers-reduced-motion: reduce)").matches))d.dataset.motion="reduced";}catch(e){}`;
  return (
    <html lang="en" data-mode="floor" className={`${archivo.variable} ${inter.variable} ${mono.variable}`} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: boot }} />
      </head>
      <body>
        <Providers>
          <ModeSync />
          <Shell>{children}</Shell>
        </Providers>
      </body>
    </html>
  );
}
