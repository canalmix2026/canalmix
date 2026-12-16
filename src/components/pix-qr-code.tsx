"use client";

import { QRCodeCanvas } from "qrcode.react";

export function PixQrCode({ value, size = 320 }: { value: string; size?: number }) {
  return (
    <div aria-label="QR Code Pix" className="pix-qr-code" data-pix-code={value} role="img">
      <QRCodeCanvas
        bgColor="#ffffff"
        fgColor="#000000"
        includeMargin
        level="M"
        size={size}
        value={value}
      />
    </div>
  );
}
