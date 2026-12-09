import type { IframeHTMLAttributes, Ref } from "react";
import {
  DEFAULT_IFRAME_ALLOW,
  DEFAULT_IFRAME_SANDBOX,
} from "@/lib/channel-embed-sources";

const ALLOWED_IFRAME_PERMISSIONS = new Set([
  "autoplay",
  "encrypted-media",
  "picture-in-picture",
  "fullscreen",
]);

type EmbedFrameProps = {
  src: string;
  title: string;
  allow?: string;
  allowFullScreen?: boolean;
  frameRef?: Ref<HTMLIFrameElement>;
} & Omit<
  IframeHTMLAttributes<HTMLIFrameElement>,
  "src" | "title" | "sandbox" | "allow" | "allowFullScreen" | "ref"
>;

export function EmbedFrame({
  src,
  title,
  allow,
  allowFullScreen,
  frameRef,
  ...attributes
}: EmbedFrameProps) {
  const safeAttributes = { ...attributes } as IframeHTMLAttributes<HTMLIFrameElement>;
  delete safeAttributes.sandbox;
  const fullscreenEnabled = allowFullScreen ?? true;
  const allowPolicy = Array.from(new Set([
    ...DEFAULT_IFRAME_ALLOW.split(";"),
    ...(allow ?? "").split(";"),
  ].map((permission) => permission.trim().split(/[=\s]/, 1)[0].toLowerCase())
    .filter((permission) =>
      ALLOWED_IFRAME_PERMISSIONS.has(permission) &&
      (fullscreenEnabled || permission !== "fullscreen"),
    ))).join("; ");

  return (
    <iframe
      ref={frameRef}
      {...safeAttributes}
      allow={allowPolicy}
      allowFullScreen={fullscreenEnabled}
      sandbox={DEFAULT_IFRAME_SANDBOX}
      src={src}
      title={title}
    />
  );
}
