"use client";

import type { ReactNode } from "react";

export function LandingSupportButton({
  children,
  className,
}: {
  children: ReactNode;
  className: string;
}) {
  return (
    <button
      className={className}
      onClick={() => window.dispatchEvent(new CustomEvent("canalmix:open-pix-donation"))}
      type="button"
    >
      {children}
    </button>
  );
}
