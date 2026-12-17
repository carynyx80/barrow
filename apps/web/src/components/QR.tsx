"use client";
import { useEffect, useState } from "react";
import QRCode from "qrcode";

/** QR drawn locally in the browser. No third-party image service sees the address. */
export function QR({ value, size = 168, label }: { value: string; size?: number; label: string }) {
  const [svg, setSvg] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    QRCode.toString(value, { type: "svg", margin: 0, errorCorrectionLevel: "M", color: { dark: "#f6f6f7", light: "#00000000" } })
      .then((s) => { if (live) setSvg(s); })
      .catch(() => { if (live) setSvg(null); });
    return () => { live = false; };
  }, [value]);
  return (
    <figure className="qr" style={{ width: size, height: size }} role="img" aria-label={label}>
      {svg ? <span className="qr-in" dangerouslySetInnerHTML={{ __html: svg }} /> : <span className="qr-in qr-none mono">QR</span>}
      <i className="qr-c qr-tl" aria-hidden="true" /><i className="qr-c qr-tr" aria-hidden="true" /><i className="qr-c qr-bl" aria-hidden="true" /><i className="qr-c qr-br" aria-hidden="true" />
    </figure>
  );
}

export function CopyKey({ value, label = "Copy", className }: { value: string; label?: string; className?: string }) {
  const [done, setDone] = useState(false);
  return (
    <button type="button" className={className ?? "key key-ghost key-sm"} onClick={() => { void navigator.clipboard?.writeText(value).then(() => { setDone(true); setTimeout(() => setDone(false), 1500); }); }}>
      {done ? "Copied" : label}
    </button>
  );
}
