"use client";

import { useEffect, useState } from "react";
import {
  DEFAULT_IFRAME_ALLOW,
  DEFAULT_IFRAME_SANDBOX,
} from "@/lib/channel-embed-sources";

const BLOCKED_HREF_ATTRIBUTE = "data-canalmix-blocked-href";
const BLOCKED_TARGET_ATTRIBUTE = "data-canalmix-blocked-target";
const BLOCKED_REL_ATTRIBUTE = "data-canalmix-blocked-rel";
const DISABLED_LINK_ATTRIBUTE = "data-canalmix-protection-disabled";
const BLOCKED_NAVIGATION_EVENT = "canalmix:blocked-navigation";
const SANDBOX_POLICY = DEFAULT_IFRAME_SANDBOX;
const IFRAME_ALLOW_ORDER = DEFAULT_IFRAME_ALLOW.split(";").map((permission) => permission.trim());
const SAFE_IFRAME_ALLOW = new Set(IFRAME_ALLOW_ORDER);

function resolveUrl(value: string, baseUrl: string) {
  try {
    return new URL(value, baseUrl);
  } catch {
    return null;
  }
}

function isHttpUrl(url: URL | null): url is URL {
  return url !== null && (url.protocol === "http:" || url.protocol === "https:");
}

function isSameOriginUrl(value: string, baseUrl: string) {
  const url = resolveUrl(value, baseUrl);
  return isHttpUrl(url) && url.origin === window.location.origin;
}

function isGameScheduleRoute() {
  return /^\/grade\/?$/.test(window.location.pathname);
}

function isAllowedGameYoutubeLink(
  anchor: HTMLAnchorElement,
  href: string,
  target = anchor.getAttribute("target") ?? "",
  rel = anchor.getAttribute("rel") ?? "",
) {
  if (
    !isGameScheduleRoute() ||
    !anchor.matches(".public-game-row__watch--external") ||
    !anchor.hasAttribute("data-canalmix-allow-external") ||
    target.trim().toLowerCase() !== "_blank" ||
    !rel.toLowerCase().split(/\s+/).includes("noopener")
  ) {
    return false;
  }

  const url = resolveUrl(href, window.location.href);
  return Boolean(
    url &&
      url.protocol === "https:" &&
      url.hostname.toLowerCase() === "www.youtube.com" &&
      url.pathname === "/watch" &&
      /^[A-Za-z0-9_-]{11}$/.test(url.searchParams.get("v") ?? ""),
  );
}

function getAnchor(target: EventTarget | null) {
  return target instanceof Element
    ? target.closest<HTMLAnchorElement>(`a[href], a[${BLOCKED_HREF_ATTRIBUTE}]`)
    : null;
}

function getEffectiveTarget(target: string) {
  return (
    target || document.querySelector<HTMLBaseElement>("base[target]")?.target || "_self"
  )
    .trim()
    .toLowerCase();
}

function isAllowedConfiguredDownloadLink(
  anchor: HTMLAnchorElement,
  href: string,
  target = anchor.getAttribute("target") ?? "",
) {
  if (
    window.location.pathname !== "/" ||
    !anchor.matches("a.landing-download-link") ||
    !anchor.hasAttribute("data-canalmix-allow-download") ||
    getEffectiveTarget(target) !== "_self"
  ) {
    return false;
  }

  const url = resolveUrl(href, window.location.href);
  const whitelist = anchor.closest<HTMLElement>("[data-canalmix-download-whitelist]")
    ?.getAttribute("data-canalmix-download-whitelist");
  if (!url || url.protocol !== "https:" || !whitelist) return false;

  try {
    const configuredUrls = JSON.parse(whitelist) as unknown;
    return Array.isArray(configuredUrls) && configuredUrls.some((value) => {
      if (typeof value !== "string") return false;
      return resolveUrl(value, window.location.href)?.href === url.href;
    });
  } catch {
    return false;
  }
}

function blockEvent(event: Event) {
  event.preventDefault();
  event.stopImmediatePropagation();
}

function dispatchBlockedNavigation(message: string) {
  window.dispatchEvent(
    new CustomEvent(BLOCKED_NAVIGATION_EVENT, { detail: { message } }),
  );
}

function removeUnexpectedRefresh(meta: HTMLMetaElement) {
  if (meta.httpEquiv.toLowerCase() !== "refresh") return;

  const target = meta.content.match(/(?:^|;)\s*url\s*=\s*["']?([^"']+?)["']?\s*$/i)?.[1]?.trim();
  if (!target) return;

  if (!isSameOriginUrl(target, window.location.href)) {
    meta.remove();
    dispatchBlockedNavigation("Um redirecionamento externo foi bloqueado.");
  }
}

export function CanalMixPlayerProtection() {
  const [notice, setNotice] = useState("");

  useEffect(() => {
    let noticeTimeout: number | undefined;

    function showNotice(message = "Abertura externa bloqueada para manter você no CanalMix.") {
      setNotice(message);
      window.clearTimeout(noticeTimeout);
      noticeTimeout = window.setTimeout(() => setNotice(""), 3200);
    }

    function restoreManagedLinkState(anchor: HTMLAnchorElement) {
      if (!anchor.hasAttribute(DISABLED_LINK_ATTRIBUTE)) return;

      const originalRole = anchor.getAttribute("data-canalmix-original-role");
      const originalTabIndex = anchor.getAttribute("data-canalmix-original-tabindex");
      const originalAriaDisabled = anchor.getAttribute("data-canalmix-original-aria-disabled");

      if (originalRole === "__none__") anchor.removeAttribute("role");
      else if (originalRole !== null) anchor.setAttribute("role", originalRole);
      if (originalTabIndex === "__none__") anchor.removeAttribute("tabindex");
      else if (originalTabIndex !== null) anchor.setAttribute("tabindex", originalTabIndex);
      if (originalAriaDisabled === "__none__") anchor.removeAttribute("aria-disabled");
      else if (originalAriaDisabled !== null) anchor.setAttribute("aria-disabled", originalAriaDisabled);

      anchor.removeAttribute(DISABLED_LINK_ATTRIBUTE);
      anchor.removeAttribute("data-canalmix-original-role");
      anchor.removeAttribute("data-canalmix-original-tabindex");
      anchor.removeAttribute("data-canalmix-original-aria-disabled");
    }

    function restoreManagedHref(anchor: HTMLAnchorElement, href: string) {
      anchor.setAttribute("href", href);
      anchor.removeAttribute(BLOCKED_HREF_ATTRIBUTE);
      restoreManagedLinkState(anchor);
    }

    function disableExternalLink(anchor: HTMLAnchorElement, href: string) {
      if (anchor.getAttribute("href") !== null) {
        anchor.setAttribute(BLOCKED_HREF_ATTRIBUTE, href);
        anchor.setAttribute(BLOCKED_TARGET_ATTRIBUTE, anchor.getAttribute("target") ?? "");
        anchor.setAttribute(BLOCKED_REL_ATTRIBUTE, anchor.getAttribute("rel") ?? "");
        anchor.removeAttribute("href");
      }
      anchor.removeAttribute("target");

      if (!anchor.hasAttribute(DISABLED_LINK_ATTRIBUTE)) {
        anchor.setAttribute(DISABLED_LINK_ATTRIBUTE, "");
        anchor.setAttribute("data-canalmix-original-role", anchor.getAttribute("role") ?? "__none__");
        anchor.setAttribute("data-canalmix-original-tabindex", anchor.getAttribute("tabindex") ?? "__none__");
        anchor.setAttribute("data-canalmix-original-aria-disabled", anchor.getAttribute("aria-disabled") ?? "__none__");
      }
      if (!anchor.hasAttribute("role")) anchor.setAttribute("role", "link");
      anchor.setAttribute("tabindex", "0");
      anchor.setAttribute("aria-disabled", "true");
    }

    function sanitizeAnchor(anchor: HTMLAnchorElement) {
      const href = anchor.getAttribute("href") ?? anchor.getAttribute(BLOCKED_HREF_ATTRIBUTE);
      if (!href) return;

      const originalTarget = anchor.getAttribute("target") ?? anchor.getAttribute(BLOCKED_TARGET_ATTRIBUTE) ?? "";
      const originalRel = anchor.getAttribute("rel") ?? anchor.getAttribute(BLOCKED_REL_ATTRIBUTE) ?? "";
      if (isAllowedGameYoutubeLink(anchor, href, originalTarget, originalRel)) {
        if (!anchor.hasAttribute("href")) {
          restoreManagedHref(anchor, href);
          if (originalTarget) anchor.setAttribute("target", originalTarget);
          if (originalRel) anchor.setAttribute("rel", originalRel);
        }
        anchor.removeAttribute(BLOCKED_HREF_ATTRIBUTE);
        restoreManagedLinkState(anchor);
        anchor.removeAttribute(BLOCKED_TARGET_ATTRIBUTE);
        anchor.removeAttribute(BLOCKED_REL_ATTRIBUTE);
        return;
      }

      if (isAllowedConfiguredDownloadLink(anchor, href, originalTarget)) {
        if (!anchor.hasAttribute("href")) restoreManagedHref(anchor, href);
        anchor.removeAttribute(BLOCKED_HREF_ATTRIBUTE);
        restoreManagedLinkState(anchor);
        anchor.removeAttribute(BLOCKED_TARGET_ATTRIBUTE);
        anchor.removeAttribute(BLOCKED_REL_ATTRIBUTE);
        if (anchor.getAttribute("target")?.trim().toLowerCase() !== "_self") {
          anchor.setAttribute("target", "_self");
        }
        return;
      }

      const url = resolveUrl(href, document.baseURI);
      if (isHttpUrl(url) && url.origin === window.location.origin) {
        if (!anchor.hasAttribute("href")) restoreManagedHref(anchor, href);
        anchor.removeAttribute(BLOCKED_HREF_ATTRIBUTE);
        restoreManagedLinkState(anchor);
        anchor.removeAttribute(BLOCKED_TARGET_ATTRIBUTE);
        anchor.removeAttribute(BLOCKED_REL_ATTRIBUTE);
        if (getEffectiveTarget(anchor.getAttribute("target") ?? "") !== "_self") {
          anchor.setAttribute("target", "_self");
        }
        return;
      }

      disableExternalLink(anchor, href);
    }

    function enforceIframePolicy(frame: HTMLIFrameElement) {
      if (frame.getAttribute("sandbox") !== SANDBOX_POLICY) {
        frame.setAttribute("sandbox", SANDBOX_POLICY);
      }

      const current = (frame.getAttribute("allow") ?? "")
        .split(";")
        .map((permission) => permission.trim().split(/[=\s]/, 1)[0].toLowerCase())
        .filter((permission) => SAFE_IFRAME_ALLOW.has(permission));
      const allowed = IFRAME_ALLOW_ORDER.filter((permission) => current.includes(permission)).join("; ");
      if ((frame.getAttribute("allow") ?? "") !== allowed) frame.setAttribute("allow", allowed);
    }

    function sanitizeBase(base: HTMLBaseElement) {
      if (base.target && base.target.toLowerCase() !== "_self") {
        base.removeAttribute("target");
      }
      const href = base.getAttribute("href");
      if (href && !isSameOriginUrl(href, window.location.href)) {
        base.removeAttribute("href");
      }
    }

    function scanNode(node: Node) {
      if (node instanceof HTMLAnchorElement) sanitizeAnchor(node);
      if (node instanceof HTMLIFrameElement) enforceIframePolicy(node);
      if (node instanceof HTMLBaseElement) sanitizeBase(node);
      if (node instanceof HTMLMetaElement) removeUnexpectedRefresh(node);

      if (!(node instanceof Element)) return;
      node.querySelectorAll<HTMLAnchorElement>(`a[href], a[${BLOCKED_HREF_ATTRIBUTE}]`).forEach(sanitizeAnchor);
      node.querySelectorAll<HTMLIFrameElement>("iframe").forEach(enforceIframePolicy);
      node.querySelectorAll<HTMLBaseElement>("base").forEach(sanitizeBase);
      node.querySelectorAll<HTMLMetaElement>('meta[http-equiv="refresh" i]').forEach(removeUnexpectedRefresh);
    }

    const originalWindowOpen = window.open;
    const guardedWindowOpen: typeof window.open = function (url) {
      const destination = url == null ? null : resolveUrl(String(url), window.location.href);
      if (isHttpUrl(destination) && destination.origin === window.location.origin) {
        window.location.assign(destination.href);
        return null;
      }

      showNotice();
      return null;
    };

    const originalFormSubmit = HTMLFormElement.prototype.submit;
    const guardedFormSubmit: typeof HTMLFormElement.prototype.submit = function (this: HTMLFormElement) {
      if (!isSameOriginUrl(this.action || window.location.href, window.location.href)) {
        showNotice("Envio para fora do CanalMix bloqueado.");
        return;
      }

      this.target = "_self";
      return Reflect.apply(originalFormSubmit, this, []);
    };

    function handleAnchorNavigation(event: Event) {
      const anchor = getAnchor(event.target);
      if (!anchor) return;

      const href = anchor.getAttribute("href") ?? anchor.getAttribute(BLOCKED_HREF_ATTRIBUTE);
      if (!href) return;
      if (anchor.hasAttribute(BLOCKED_HREF_ATTRIBUTE)) {
        blockEvent(event);
        showNotice();
        return;
      }

      const originalTarget = anchor.getAttribute("target") ?? "";
      if (isAllowedConfiguredDownloadLink(anchor, href, originalTarget)) {
        if (
          event.type === "auxclick" ||
          (event instanceof MouseEvent && (event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey))
        ) {
          blockEvent(event);
          return;
        }
        if (anchor.getAttribute("target")?.trim().toLowerCase() !== "_self") {
          anchor.setAttribute("target", "_self");
        }
        return;
      }

      const url = resolveUrl(anchor.href, window.location.href);
      if (!isHttpUrl(url) || url.origin !== window.location.origin) {
        if (event.isTrusted && isAllowedGameYoutubeLink(anchor, href)) return;
        blockEvent(event);
        showNotice();
        return;
      }

      if (getEffectiveTarget(anchor.getAttribute("target") ?? "") !== "_self") {
        anchor.setAttribute("target", "_self");
      }
    }

    function handleBlockedLinkKeydown(event: Event) {
      if (!(event instanceof KeyboardEvent) || event.key !== "Enter") return;
      const anchor = getAnchor(event.target);
      if (!anchor?.hasAttribute(BLOCKED_HREF_ATTRIBUTE)) return;
      blockEvent(event);
      showNotice();
    }

    function handleFormSubmit(event: Event) {
      const form = event.target;
      if (!(form instanceof HTMLFormElement)) return;

      const submitter = (event as SubmitEvent).submitter;
      const action =
        submitter instanceof HTMLButtonElement || submitter instanceof HTMLInputElement
          ? submitter.formAction || form.action
          : form.action;
      if (!isSameOriginUrl(action || window.location.href, window.location.href)) {
        blockEvent(event);
        showNotice("Envio para fora do CanalMix bloqueado.");
        return;
      }

      const target =
        submitter instanceof HTMLButtonElement || submitter instanceof HTMLInputElement
          ? submitter.formTarget || form.target
          : form.target;
      if (getEffectiveTarget(target) !== "_self") {
        if (submitter instanceof HTMLButtonElement || submitter instanceof HTMLInputElement) {
          submitter.formTarget = "_self";
        } else {
          form.target = "_self";
        }
      }
    }

    function handleBlockedNavigationEvent(event: Event) {
      const message = (event as CustomEvent<{ message?: string }>).detail?.message;
      showNotice(message || "Abertura externa bloqueada para manter você no CanalMix.");
    }

    window.open = guardedWindowOpen;
    HTMLFormElement.prototype.submit = guardedFormSubmit;

    document.addEventListener("click", handleAnchorNavigation, true);
    document.addEventListener("auxclick", handleAnchorNavigation, true);
    document.addEventListener("keydown", handleBlockedLinkKeydown, true);
    document.addEventListener("submit", handleFormSubmit, true);
    window.addEventListener(BLOCKED_NAVIGATION_EVENT, handleBlockedNavigationEvent);

    document.querySelectorAll<HTMLAnchorElement>(`a[href], a[${BLOCKED_HREF_ATTRIBUTE}]`).forEach(sanitizeAnchor);
    document.querySelectorAll<HTMLIFrameElement>("iframe").forEach(enforceIframePolicy);
    document.querySelectorAll<HTMLBaseElement>("base").forEach(sanitizeBase);
    document.head.querySelectorAll<HTMLMetaElement>('meta[http-equiv="refresh" i]').forEach(removeUnexpectedRefresh);

    const observer = new MutationObserver((records) => {
      for (const record of records) {
        if (record.type === "attributes") {
          const target = record.target;
          if (target instanceof HTMLAnchorElement) sanitizeAnchor(target);
          else if (target instanceof HTMLIFrameElement) enforceIframePolicy(target);
          else if (target instanceof HTMLBaseElement) sanitizeBase(target);
          else if (target instanceof HTMLMetaElement) removeUnexpectedRefresh(target);
          continue;
        }
        record.addedNodes.forEach(scanNode);
      }
    });
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["href", "target", "rel", "class", "data-canalmix-allow-external", "data-canalmix-allow-download", "data-canalmix-download-whitelist", "src", "sandbox", "allow", "allowfullscreen", "content", "http-equiv"],
      childList: true,
      subtree: true,
    });

    return () => {
      window.clearTimeout(noticeTimeout);
      if (window.open === guardedWindowOpen) window.open = originalWindowOpen;
      if (HTMLFormElement.prototype.submit === guardedFormSubmit) {
        HTMLFormElement.prototype.submit = originalFormSubmit;
      }
      document.removeEventListener("click", handleAnchorNavigation, true);
      document.removeEventListener("auxclick", handleAnchorNavigation, true);
      document.removeEventListener("keydown", handleBlockedLinkKeydown, true);
      document.removeEventListener("submit", handleFormSubmit, true);
      window.removeEventListener(BLOCKED_NAVIGATION_EVENT, handleBlockedNavigationEvent);
      observer.disconnect();
    };
  }, []);

  return notice ? (
    <div aria-live="polite" className="canalmix-navigation-notice" role="status">
      {notice}
    </div>
  ) : null;
}
