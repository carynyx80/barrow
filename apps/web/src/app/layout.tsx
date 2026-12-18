import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import { IBM_Plex_Mono, Newsreader, Schibsted_Grotesk } from "next/font/google";
import { brand } from "@squawk/config";
import { Providers } from "@/components/Providers";
import { Shell } from "@/components/Shell";
import { serverRuntimeConfig } from "@/lib/runtime";
import "./globals.css";

export const dynamic = "force-dynamic";

// Newsreader sets headlines and the big numerals (optical size axis); Schibsted Grotesk runs the interface;
// Plex Mono carries tabular data.
const serif = Newsreader({ subsets: ["latin"], axes: ["opsz"], style: ["normal", "italic"], variable: "--font-serif", display: "swap" });
const sans = Schibsted_Grotesk({ subsets: ["latin"], variable: "--font-sans", display: "swap" });
const mono = IBM_Plex_Mono({ subsets: ["latin"], weight: ["400", "500", "600"], variable: "--font-mono", display: "swap" });

export const metadata: Metadata = {
  title: { default: `${brand.name} · ${brand.tagline}`, template: `%s · ${brand.name}` },
  description: "A social trading floor on Robinhood Chain. Deposit USDG, trade perps and synthetic spot at live Chainlink index prices, copy or fade live calls in three minutes. Custodial: deposits are held in Barrow's company wallet.",
  metadataBase: new URL("https://barrow.work"),
  alternates: { canonical: "/" },
  icons: {
    icon: [{ url: "/favicon.ico", sizes: "any" }, { url: "/brand/favicon-32.png", sizes: "32x32", type: "image/png" }, { url: "/brand/icon-192.png", sizes: "192x192", type: "image/png" }],
    apple: [{ url: "/brand/apple-touch-icon.png", sizes: "180x180" }],
  },
  manifest: "/manifest.webmanifest",
  openGraph: { title: brand.name, description: brand.tagline, type: "website", url: "https://barrow.work", siteName: brand.name, images: [{ url: "/brand/og.png", width: 1200, height: 630, alt: "Barrow" }] },
  twitter: { card: "summary_large_image", site: brand.socials.xHandle, creator: brand.socials.xHandle, title: brand.name, description: brand.tagline, images: ["/brand/og.png"] },
};
export const viewport: Viewport = { themeColor: "#ffffff", colorScheme: "light", width: "device-width", initialScale: 1, viewportFit: "cover" };

export default function RootLayout({ children }: { children: ReactNode }) {
  const rt = serverRuntimeConfig();
  const boot = `window.__BARROW__=${JSON.stringify(rt).replace(/</g, "\\u003c")};
try{var mo=localStorage.getItem("sq_motion");if(mo==='"reduced"'||(mo!=='"full"'&&matchMedia("(prefers-reduced-motion: reduce)").matches))document.documentElement.dataset.motion="reduced";}catch(e){}
(function(){function stale(m){return /ChunkLoadError|Loading (CSS )?chunk|Failed to fetch dynamically imported module|error loading dynamically imported module/i.test(m||"")}
function heal(){try{var k="sq_heal",t=+sessionStorage.getItem(k)||0;if(Date.now()-t<30000)return;sessionStorage.setItem(k,String(Date.now()))}catch(e){}location.reload()}
addEventListener("error",function(e){var el=e.target;if(el&&(el.tagName==="SCRIPT"||el.tagName==="LINK")&&(el.src||el.href||"").indexOf("/_next/static/")>=0)heal();else if(stale(e.message))heal()},true);
addEventListener("unhandledrejection",function(e){var r=e.reason;if(stale(r&&(r.name+" "+r.message)))heal()});})();`;
  return (
    <html lang="en" className={`${serif.variable} ${sans.variable} ${mono.variable}`} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: boot }} />
      </head>
      <body>
        <Providers>
          <Shell>{children}</Shell>
        </Providers>
      </body>
    </html>
  );
}
