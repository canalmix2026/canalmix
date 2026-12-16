"use client";

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import Link from "next/link";
import {
  ArrowLeft,
  CalendarDays,
  Clock3,
  Heart,
  History,
  Search,
  Tv2,
} from "lucide-react";
import { BrandLogo } from "@/components/brand-logo";
import { ChannelPlayer } from "@/components/channel-player";
import { PublicGameSchedule } from "@/components/public-game-schedule";
import type { CatalogResult, ChannelCardData } from "@/lib/channels";
import type { CategoryOption } from "@/lib/categories";
import type { GameScheduleData } from "@/lib/games";
import {
  DEFAULT_EMBED_REFERRER_POLICY,
  type EmbedReferrerPolicy,
} from "@/lib/embed-provider-policy-core";
import {
  EMPTY_LOCAL_CHANNEL_LIBRARY,
  readLocalChannelLibrary,
  recordLocalChannelVisit,
  subscribeToLocalChannelLibrary,
  toggleLocalChannelFavorite,
  writeLocalChannelLibrary,
} from "@/lib/local-channel-library";
import {
  getTvRemoteKey,
  getTvVerticalRepeatInterval,
  TV_VERTICAL_REPEAT_INITIAL_DELAY_MS,
  TV_VERTICAL_REPEAT_MAX_DURATION_MS,
} from "@/lib/tv-remote";

type TvView =
  | { kind: "category"; categorySlug: string }
  | { kind: "favorites" }
  | { kind: "history" }
  | { kind: "games" };

type TvIptvProps = {
  channels: ChannelCardData[];
  categories: CategoryOption[];
  games: GameScheduleData[];
  status: CatalogResult["status"];
  referrerPoliciesByChannel: Record<string, EmbedReferrerPolicy[]>;
};

const TV_ITEM_SELECTOR = "[data-tv-iptv-item], [data-tv-schedule-item]";
const TV_SELECTION_STORAGE_KEY = "canalmix.tv.selection.v1";
const TV_MODE_PREFERENCE_KEY = "canalmix.interface-preference.v1";

function viewKey(view: TvView) {
  return view.kind === "category" ? `category:${view.categorySlug}` : view.kind;
}

function viewFromKey(key: string): TvView | null {
  if (key.startsWith("category:")) return { kind: "category", categorySlug: key.slice("category:".length) };
  if (key === "favorites" || key === "history" || key === "games") return { kind: key };
  return null;
}

type TvNavigationContext = "menu" | "content" | "player" | "search" | "modal" | "donation";

type TvNavigationFrame = {
  context: TvNavigationContext;
  focusKey: string | null;
  viewKey: string;
  playingChannelId: string | null;
  selectedSourceIndex: number;
  scrollTop: number;
};

type TvVerticalDirection = "ArrowUp" | "ArrowDown";
type ActiveTvVerticalRepeat = {
  direction: TvVerticalDirection;
  context: TvNavigationContext;
  startedAt: number;
  timer: number | null;
};

function getPlayableSourceIndexes(channel: ChannelCardData) {
  return channel.embedSources.flatMap((source, index) =>
    source.type === "external-page" ? [] : [index],
  );
}

function TvChannelArtwork({ src }: { src: string }) {
  const [imageFailed, setImageFailed] = useState(false);
  if (imageFailed) return <Tv2 className="tv-channel-logo__fallback" size={21} />;
  // eslint-disable-next-line @next/next/no-img-element -- Channel artwork may be hosted by any catalog provider.
  return <img alt="" loading="lazy" referrerPolicy="no-referrer" src={src} onError={() => setImageFailed(true)} />;
}

function TvChannelLogo({ channel }: { channel: ChannelCardData }) {
  return (
    <span aria-hidden="true" className="tv-channel-logo">
      {channel.thumbnailUrl ? (
        <TvChannelArtwork key={channel.thumbnailUrl} src={channel.thumbnailUrl} />
      ) : <Tv2 className="tv-channel-logo__fallback" size={21} />}
    </span>
  );
}

function readSavedSelection() {
  try {
    const value = window.localStorage.getItem(TV_SELECTION_STORAGE_KEY);
    return value ? (JSON.parse(value) as {
      channelId?: unknown;
      categorySlug?: unknown;
      sourceIndex?: unknown;
    }) : null;
  } catch {
    return null;
  }
}

function saveSelection(value: {
  channelId?: string | null;
  categorySlug?: string | null;
  sourceIndex?: number;
}) {
  try {
    window.localStorage.setItem(TV_SELECTION_STORAGE_KEY, JSON.stringify(value));
  } catch {
    // Playback and navigation remain available if local storage is disabled.
  }
}

export function TvIptvInterface({
  channels,
  categories,
  games,
  status,
  referrerPoliciesByChannel,
}: TvIptvProps) {
  const firstCategorySlug = categories[0]?.slug ?? "";
  const defaultNavigationKey = `category:${firstCategorySlug}`;
  const initialView: TvView = { kind: "category", categorySlug: firstCategorySlug };
  const [view, setView] = useState<TvView>(initialView);
  const [playingChannelId, setPlayingChannelId] = useState<string | null>(null);
  const [selectedSourceIndex, setSelectedSourceIndex] = useState(0);
  const [query, setQuery] = useState("");
  const [clock, setClock] = useState("");
  const [library, setLibrary] = useState(EMPTY_LOCAL_CHANNEL_LIBRARY);
  const [focusedItemKey, setFocusedItemKey] = useState<string | null>(null);
  const rootRef = useRef<HTMLElement | null>(null);
  const channelListRef = useRef<HTMLDivElement | null>(null);
  const lastCategoryViewRef = useRef<TvView>(initialView);
  const lastFocusedItemKeyRef = useRef<string | null>(defaultNavigationKey);
  const navigationContextRef = useRef<TvNavigationContext>("menu");
  const navigationStackRef = useRef<TvNavigationFrame[]>([]);
  const verticalRepeatRef = useRef<ActiveTvVerticalRepeat | null>(null);
  const pendingFocusKeyRef = useRef<string | null>(null);
  const pendingFocusRef = useRef<"content" | "restore" | null>(null);
  const pressedConfirmKeysRef = useRef(new Set<string>());
  const scrollPositionsRef = useRef(new Map<string, number>());

  const channelsById = useMemo(
    () => new Map(channels.map((channel) => [channel.id, channel])),
    [channels],
  );
  const playingChannel = playingChannelId ? channelsById.get(playingChannelId) ?? null : null;
  const favoriteChannels = useMemo(
    () => library.favorites
      .map((id) => channelsById.get(id))
      .filter((channel): channel is ChannelCardData => Boolean(channel)),
    [channelsById, library.favorites],
  );
  const recentChannels = useMemo(
    () => library.history
      .map((id) => channelsById.get(id))
      .filter((channel): channel is ChannelCardData => Boolean(channel)),
    [channelsById, library.history],
  );
  const categoryChannels = useMemo(() => {
    if (view.kind === "favorites") return favoriteChannels;
    if (view.kind === "history") return recentChannels;
    if (view.kind === "category") {
      return channels.filter((channel) => channel.categorySlug === view.categorySlug);
    }
    return channels;
  }, [channels, favoriteChannels, recentChannels, view]);
  const visibleChannels = useMemo(() => {
    const search = query.trim().toLocaleLowerCase("pt-BR");
    if (!search) return categoryChannels;
    return channels.filter((channel) => channel.name.toLocaleLowerCase("pt-BR").includes(search));
  }, [categoryChannels, channels, query]);
  const activeCategory = view.kind === "category"
    ? categories.find((category) => category.slug === view.categorySlug) ?? null
    : null;
  const listHeading = query.trim()
    ? "Resultados da busca"
    : view.kind === "favorites"
      ? "Meus canais"
      : view.kind === "history"
        ? "Assistidos recentemente"
        : view.kind === "games"
          ? "Grade de jogos"
          : activeCategory?.name ?? "Canais";

  useEffect(() => {
    const syncLibrary = () => setLibrary(readLocalChannelLibrary());
    syncLibrary();
    return subscribeToLocalChannelLibrary(syncLibrary);
  }, []);

  useEffect(() => {
    try {
      window.localStorage.setItem(TV_MODE_PREFERENCE_KEY, "tv");
    } catch {
      // The route itself remains the explicit Modo TV entry point.
    }

    const frame = window.requestAnimationFrame(() => {
      const saved = readSavedSelection();
      if (typeof saved?.categorySlug === "string" && categories.some((category) => category.slug === saved.categorySlug)) {
        const restoredView: TvView = { kind: "category", categorySlug: saved.categorySlug };
        setView(restoredView);
        lastCategoryViewRef.current = restoredView;
      }
      if (typeof saved?.channelId === "string" && channelsById.has(saved.channelId)) {
        setPlayingChannelId(saved.channelId);
        if (typeof saved.sourceIndex === "number" && Number.isInteger(saved.sourceIndex) && saved.sourceIndex >= 0) {
          setSelectedSourceIndex(saved.sourceIndex);
        }
      }
    });
    return () => window.cancelAnimationFrame(frame);
  }, [categories, channelsById]);

  useEffect(() => {
    const updateClock = () => {
      setClock(new Intl.DateTimeFormat("pt-BR", {
        hour: "2-digit",
        minute: "2-digit",
        timeZone: "America/Sao_Paulo",
      }).format(new Date()));
    };
    updateClock();
    const timer = window.setInterval(updateClock, 30_000);
    return () => window.clearInterval(timer);
  }, []);

  const getItem = useCallback((target: EventTarget | null) => {
    const root = rootRef.current;
    if (!root) return null;
    const element = target instanceof Element ? target : null;
    const focused = document.activeElement instanceof Element ? document.activeElement : null;
    for (const candidate of [element, focused]) {
      const item = candidate?.closest<HTMLElement>(TV_ITEM_SELECTOR);
      if (item && root.contains(item)) return item;
    }
    const key = lastFocusedItemKeyRef.current;
    return Array.from(root.querySelectorAll<HTMLElement>(TV_ITEM_SELECTOR)).find(
      (item) => item.dataset.tvIptvKey === key,
    ) ?? null;
  }, []);

  const focusItem = useCallback((item: HTMLElement | null) => {
    if (!item || item.getClientRects().length === 0) return;
    const key = item.dataset.tvIptvKey;
    if (key) {
      lastFocusedItemKeyRef.current = key;
      setFocusedItemKey(key);
    }
    item.focus({ preventScroll: true });
    const scrollContainer = item.closest<HTMLElement>(
      ".tv-shell__channel-list, .tv-shell__categories, .tv-shell__shortcuts",
    );
    if (scrollContainer) {
      const itemRect = item.getBoundingClientRect();
      const containerRect = scrollContainer.getBoundingClientRect();
      if (itemRect.top < containerRect.top) {
        scrollContainer.scrollTop -= containerRect.top - itemRect.top;
      } else if (itemRect.bottom > containerRect.bottom) {
        scrollContainer.scrollTop += itemRect.bottom - containerRect.bottom;
      }
    }
  }, []);

  const focusByKey = useCallback((key: string) => {
    const root = rootRef.current;
    if (!root) return;
    const target = Array.from(root.querySelectorAll<HTMLElement>(TV_ITEM_SELECTOR)).find(
      (item) => item.dataset.tvIptvKey === key,
    );
    if (target) focusItem(target);
  }, [focusItem]);

  const cancelVerticalRepeat = useCallback(() => {
    const active = verticalRepeatRef.current;
    if (active?.timer !== null && active?.timer !== undefined) {
      window.clearTimeout(active.timer);
    }
    verticalRepeatRef.current = null;
  }, []);

  const setNavigationContext = useCallback((context: TvNavigationContext) => {
    if (navigationContextRef.current !== context) cancelVerticalRepeat();
    navigationContextRef.current = context;
  }, [cancelVerticalRepeat]);

  const getContextItems = useCallback((root: HTMLElement, context: TvNavigationContext) => {
    const selector = context === "menu"
      ? "[data-tv-nav-menu]"
      : context === "player"
        ? "[data-tv-player-source], [data-tv-player-favorite], [data-tv-player-control]"
        : "[data-tv-nav-content]";
    const items = Array.from(root.querySelectorAll<HTMLElement>(selector)).filter(
      (item) => item.getClientRects().length > 0 &&
        !item.hasAttribute("disabled") &&
        item.getAttribute("aria-disabled") !== "true",
    );
    if (context !== "player") return items;
    return [
      ...items.filter((item) => item.hasAttribute("data-tv-player-source"))
        .sort((left, right) => Number(left.dataset.tvPlayerSource) - Number(right.dataset.tvPlayerSource)),
      ...items.filter((item) => item.hasAttribute("data-tv-player-control"))
        .filter((item) => Number(item.dataset.tvPlayerOrder) < 3)
        .sort((left, right) => Number(left.dataset.tvPlayerOrder) - Number(right.dataset.tvPlayerOrder)),
      ...items.filter((item) => item.hasAttribute("data-tv-player-favorite")),
      ...items.filter((item) => item.hasAttribute("data-tv-player-control") && Number(item.dataset.tvPlayerOrder) >= 3)
        .sort((left, right) => Number(left.dataset.tvPlayerOrder) - Number(right.dataset.tvPlayerOrder)),
    ];
  }, []);

  const moveFocusVertically = useCallback((direction: TvVerticalDirection, context = navigationContextRef.current) => {
    const root = rootRef.current;
    if (!root || context === "modal" || context === "donation" || context === "search") return false;
    const items = getContextItems(root, context);
    if (items.length === 0) return false;
    const active = document.activeElement instanceof Element ? document.activeElement : null;
    const origin = getItem(active);
    const index = items.indexOf(origin as HTMLElement);
    if (index < 0) {
      const fallbackIndex = direction === "ArrowDown" ? 0 : items.length - 1;
      focusItem(items[fallbackIndex] ?? null);
      return items[fallbackIndex] !== undefined;
    }
    const nextIndex = index + (direction === "ArrowDown" ? 1 : -1);
    if (nextIndex < 0 || nextIndex >= items.length) return false;
    focusItem(items[nextIndex]);
    return true;
  }, [focusItem, getContextItems, getItem]);

  const pushNavigationContext = useCallback((context: TvNavigationContext) => {
    const current = navigationContextRef.current;
    if (current !== context) {
      navigationStackRef.current.push({
        context: current,
        focusKey: lastFocusedItemKeyRef.current,
        viewKey: viewKey(view),
        playingChannelId,
        selectedSourceIndex,
        scrollTop: channelListRef.current?.scrollTop ?? 0,
      });
    }
    setNavigationContext(context);
  }, [playingChannelId, selectedSourceIndex, setNavigationContext, view]);

  const popNavigationContext = useCallback((fallback: TvNavigationContext) => {
    const previous = navigationStackRef.current.pop();
    setNavigationContext(previous?.context ?? fallback);
    return previous;
  }, [setNavigationContext]);

  useEffect(() => {
    if (pendingFocusRef.current === "restore") {
      pendingFocusRef.current = null;
      const key = pendingFocusKeyRef.current;
      pendingFocusKeyRef.current = null;
      if (key) window.requestAnimationFrame(() => focusByKey(key));
      return;
    }
    if (pendingFocusRef.current === "content") {
      pendingFocusRef.current = null;
      window.requestAnimationFrame(() => {
        const root = rootRef.current;
        const first = root?.querySelector<HTMLElement>(
          view.kind === "games" ? "[data-tv-schedule-item]" : "[data-tv-channel-row]",
        );
        const defaultItem = root?.querySelector<HTMLElement>(`[data-tv-iptv-key='${defaultNavigationKey}']`);
        focusItem(first ?? defaultItem ?? null);
      });
    }
  }, [defaultNavigationKey, focusByKey, focusItem, view, visibleChannels.length]);

  useEffect(() => {
    const list = channelListRef.current;
    if (!list) return;
    list.scrollTop = scrollPositionsRef.current.get(viewKey(view)) ?? 0;
  }, [view]);

  const openView = useCallback((nextView: TvView) => {
    pushNavigationContext("content");
    if (channelListRef.current) {
      scrollPositionsRef.current.set(viewKey(view), channelListRef.current.scrollTop);
    }
    if (nextView.kind === "category") lastCategoryViewRef.current = nextView;
    pendingFocusRef.current = "content";
    setView(nextView);
    if (nextView.kind === "category") {
      saveSelection({
        channelId: playingChannelId,
        categorySlug: nextView.categorySlug,
        sourceIndex: selectedSourceIndex,
      });
    }
    setNavigationContext("content");
  }, [playingChannelId, pushNavigationContext, selectedSourceIndex, setNavigationContext, view]);

  function selectChannel(
    channel: ChannelCardData,
    sourceIndex?: number,
    selectedAsSourceOption = false,
  ) {
    const nextIndex = sourceIndex ?? getPlayableSourceIndexes(channel)[0] ?? 0;
    const source = channel.embedSources[nextIndex];
    if (source?.type === "external-page") {
      window.dispatchEvent(new CustomEvent("canalmix:blocked-navigation", {
        detail: { message: "Esta opção depende de uma página externa e não pode ser aberta no CanalMix." },
      }));
      return;
    }
    if (playingChannelId === channel.id) {
      if (selectedAsSourceOption) {
        if (selectedSourceIndex !== nextIndex) {
          setSelectedSourceIndex(nextIndex);
          saveSelection({
            channelId: channel.id,
            categorySlug: view.kind === "category" ? view.categorySlug : channel.categorySlug,
            sourceIndex: nextIndex,
          });
        }
        return;
      }
      return;
    }

    setNavigationContext("content");
    setPlayingChannelId(channel.id);
    setSelectedSourceIndex(nextIndex);
    const nextLibrary = recordLocalChannelVisit(readLocalChannelLibrary(), channel.id);
    writeLocalChannelLibrary(nextLibrary);
    setLibrary(nextLibrary);
    saveSelection({
      channelId: channel.id,
      categorySlug: view.kind === "category" ? view.categorySlug : channel.categorySlug,
      sourceIndex: nextIndex,
    });
  }

  function onSourceChange(sourceIndex: number) {
    setSelectedSourceIndex(sourceIndex);
    saveSelection({
      channelId: playingChannelId,
      categorySlug: view.kind === "category" ? view.categorySlug : lastCategoryViewRef.current.kind === "category" ? lastCategoryViewRef.current.categorySlug : null,
      sourceIndex,
    });
  }

  function toggleFavorite(channelId: string) {
    const nextLibrary = toggleLocalChannelFavorite(readLocalChannelLibrary(), channelId);
    writeLocalChannelLibrary(nextLibrary);
    setLibrary(nextLibrary);
  }

  function openDonationPanel() {
    const returnFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    window.dispatchEvent(new CustomEvent("canalmix:open-pix-donation", { detail: { returnFocus } }));
  }

  const returnToContent = useCallback(() => {
    const previous = popNavigationContext("content");
    setNavigationContext("content");
    const restoredView = previous ? viewFromKey(previous.viewKey) : null;
    if (previous && restoredView && viewKey(restoredView) !== viewKey(view)) {
      scrollPositionsRef.current.set(previous.viewKey, previous.scrollTop);
      pendingFocusRef.current = "restore";
      pendingFocusKeyRef.current = previous.focusKey;
      setView(restoredView);
      return;
    }
    const focusKey = previous?.viewKey === "games"
      ? previous.focusKey
      : playingChannel
        ? selectedSourceIndex === (getPlayableSourceIndexes(playingChannel)[0] ?? 0)
          ? `channel:${playingChannel.id}`
          : `source:${playingChannel.id}:${selectedSourceIndex}`
        : previous?.focusKey;
    if (focusKey) window.requestAnimationFrame(() => focusByKey(focusKey));
  }, [focusByKey, playingChannel, popNavigationContext, selectedSourceIndex, setNavigationContext, view]);

  const returnToMenu = useCallback(() => {
    const previous = popNavigationContext("menu");
    setNavigationContext("menu");
    const viewFocusKey = view.kind === "category"
      ? `category:${view.categorySlug}`
      : view.kind === "favorites"
        ? "nav:favorites"
        : view.kind === "history"
          ? "nav:history"
          : "nav:games";
    window.requestAnimationFrame(() => focusByKey(previous?.focusKey ?? viewFocusKey));
  }, [focusByKey, popNavigationContext, setNavigationContext, view]);

  useLayoutEffect(() => {
    const handleDonationOpen = (event: Event) => {
      const automatic = (event as CustomEvent<{ automatic?: boolean }>).detail?.automatic === true;
      if (automatic) focusByKey("support");
      pushNavigationContext("donation");
    };
    const handleDonationClose = () => {
      const previous = popNavigationContext("menu");
      setNavigationContext(previous?.context ?? "menu");
      window.requestAnimationFrame(() => focusByKey(previous?.focusKey ?? "support"));
    };
    window.addEventListener("canalmix:tv-donation-open", handleDonationOpen);
    window.addEventListener("canalmix:tv-donation-close", handleDonationClose);
    return () => {
      window.removeEventListener("canalmix:tv-donation-open", handleDonationOpen);
      window.removeEventListener("canalmix:tv-donation-close", handleDonationClose);
    };
  }, [focusByKey, popNavigationContext, pushNavigationContext, setNavigationContext]);

  useEffect(() => {
    const pressedConfirmKeys = pressedConfirmKeysRef.current;

    function isTextEntry(target: Element | null): target is HTMLInputElement | HTMLTextAreaElement {
      if (target instanceof HTMLInputElement) {
        return ["text", "search", "email", "url", "tel", "number", "password"].includes(target.type);
      }
      return target instanceof HTMLTextAreaElement || Boolean(target?.matches("select, [contenteditable='true']"));
    }

    function confirmFocusedItem(item: HTMLElement | null) {
      item?.click();
    }

    function handleKeyDown(event: KeyboardEvent) {
      const root = rootRef.current;
      const target = event.target instanceof Element ? event.target : null;
      const active = document.activeElement instanceof Element ? document.activeElement : null;
      if (!root || (!root.contains(target) && !root.contains(active))) return;
      if (target?.closest(".stream-issue-overlay")) return;

      const key = getTvRemoteKey(event);
      const editor = isTextEntry(target);
      const focusedPlayerControl = target?.closest("[data-tv-player-control]") ?? active?.closest("[data-tv-player-control]");
      const context = focusedPlayerControl ? "player" : navigationContextRef.current;
      if (focusedPlayerControl) setNavigationContext("player");

      if (context === "donation" || context === "modal") return;

      if (key === "Enter" || key === "ArrowRight") {
        const canConfirm = key === "Enter" || !editor;
        if (canConfirm) {
          event.preventDefault();
          event.stopPropagation();
          if (event.repeat || pressedConfirmKeys.has(key)) return;
          pressedConfirmKeys.add(key);
          if (editor && key === "Enter") {
            setNavigationContext("content");
            focusItem(root.querySelector<HTMLElement>("[data-tv-nav-content]"));
          } else {
            confirmFocusedItem(getItem(target));
          }
          return;
        }
      }

      if (key === "ArrowUp" || key === "ArrowDown") {
        event.preventDefault();
        event.stopPropagation();
        if (editor || context === "search") {
          if (key === "ArrowDown" && !event.repeat) {
            cancelVerticalRepeat();
            setNavigationContext("content");
            focusItem(root.querySelector<HTMLElement>("[data-tv-nav-content]"));
          }
          return;
        }
        if (event.repeat) return;

        cancelVerticalRepeat();
        const direction = key as TvVerticalDirection;
        const repeatContext = context as TvNavigationContext;
        if (!moveFocusVertically(direction, repeatContext)) return;

        const activeRepeat: ActiveTvVerticalRepeat = {
          direction,
          context: repeatContext,
          startedAt: performance.now(),
          timer: null,
        };
        verticalRepeatRef.current = activeRepeat;
        const scheduleNext = (delay: number) => {
          activeRepeat.timer = window.setTimeout(() => {
            if (verticalRepeatRef.current !== activeRepeat) return;
            const elapsed = performance.now() - activeRepeat.startedAt;
            if (
              elapsed >= TV_VERTICAL_REPEAT_MAX_DURATION_MS ||
              document.visibilityState === "hidden" ||
              navigationContextRef.current !== activeRepeat.context
            ) {
              cancelVerticalRepeat();
              return;
            }
            if (!moveFocusVertically(activeRepeat.direction, activeRepeat.context)) {
              cancelVerticalRepeat();
              return;
            }
            scheduleNext(getTvVerticalRepeatInterval(elapsed));
          }, delay);
        };
        scheduleNext(TV_VERTICAL_REPEAT_INITIAL_DELAY_MS);
        return;
      }

      cancelVerticalRepeat();

      if (key === "Back") {
        if (event.key === "Backspace" && editor) return;
        if (event.repeat) {
          event.preventDefault();
          event.stopPropagation();
          return;
        }
        event.preventDefault();
        event.stopPropagation();
        if (editor) {
          (target as HTMLElement).blur();
          returnToMenu();
          return;
        }
        if (context === "player") returnToContent();
        else if (context === "content" || context === "search") returnToMenu();
        return;
      }

      if (["MediaPlayPause", "MediaPlay", "MediaPause", "Play", "Pause"].includes(event.key) || [179, 415, 19].includes(event.keyCode)) {
        if (event.repeat) {
          event.preventDefault();
          event.stopPropagation();
          return;
        }
        const video = root.querySelector<HTMLVideoElement>(".tv-shell__player video");
        if (!video) return;
        event.preventDefault();
        if (event.key === "MediaPause" || event.key === "Pause" || event.keyCode === 19) {
          video.pause();
        } else if (event.key === "MediaPlay" || event.key === "Play" || video.paused) {
          void video.play().catch(() => {});
        } else {
          if (video.paused) void video.play().catch(() => {});
          else video.pause();
        }
        return;
      }

      if (!["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(key)) return;
      if (editor) {
        if (key === "ArrowDown") {
          event.preventDefault();
          setNavigationContext("content");
          focusItem(root.querySelector<HTMLElement>("[data-tv-nav-content]"));
        }
        return;
      }

      if (key === "ArrowLeft") {
        event.preventDefault();
        event.stopPropagation();
        if (event.repeat) return;
        if (context === "player") returnToContent();
        else if (context === "content" || context === "search") returnToMenu();
        return;
      }

    }

    window.addEventListener("keydown", handleKeyDown, true);
    const handleKeyUp = (event: KeyboardEvent) => {
      const key = getTvRemoteKey(event);
      if (key === "Enter" || key === "ArrowRight") pressedConfirmKeys.delete(key);
      const active = verticalRepeatRef.current;
      if (!active || key !== active.direction) return;
      event.preventDefault();
      event.stopPropagation();
      cancelVerticalRepeat();
    };
    const handleWindowBlur = () => {
      cancelVerticalRepeat();
      pressedConfirmKeys.clear();
    };
    const handleVisibilityChange = () => {
      if (document.visibilityState === "hidden") {
        cancelVerticalRepeat();
        pressedConfirmKeys.clear();
      }
    };
    window.addEventListener("keyup", handleKeyUp, true);
    window.addEventListener("blur", handleWindowBlur);
    document.addEventListener("visibilitychange", handleVisibilityChange);
    return () => {
      cancelVerticalRepeat();
      pressedConfirmKeys.clear();
      window.removeEventListener("keydown", handleKeyDown, true);
      window.removeEventListener("keyup", handleKeyUp, true);
      window.removeEventListener("blur", handleWindowBlur);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, [cancelVerticalRepeat, focusItem, getItem, moveFocusVertically, returnToContent, returnToMenu, setNavigationContext]);

  useEffect(() => {
    window.requestAnimationFrame(() => {
      if (navigationContextRef.current !== "donation") focusByKey(defaultNavigationKey);
    });
  }, [defaultNavigationKey, focusByKey]);

  return (
    <main
      className="tv-shell"
      onFocusCapture={(event) => {
        const target = event.target instanceof HTMLElement ? event.target : null;
        if (!target || target.closest(".stream-issue-overlay")) return;
        if (navigationContextRef.current === "donation") {
          window.requestAnimationFrame(() => {
            document.querySelector<HTMLElement>(".pix-tv__amount")?.focus({ preventScroll: true });
          });
          return;
        }
        const focusedItem = target.closest<HTMLElement>(TV_ITEM_SELECTOR);
        const focusedKey = focusedItem?.dataset.tvIptvKey;
        if (focusedKey) {
          lastFocusedItemKeyRef.current = focusedKey;
          setFocusedItemKey(focusedKey);
        }
        if (target.closest("[data-tv-nav-menu]")) {
          if (navigationContextRef.current !== "menu") navigationStackRef.current.length = 0;
          setNavigationContext("menu");
        }
        else if (target.closest("[data-tv-player-control]")) setNavigationContext("player");
        else if (target.closest("[data-tv-nav-search]")) setNavigationContext("search");
        else if (target.closest("[data-tv-nav-content], [data-tv-schedule-item]")) {
          if (navigationContextRef.current !== "player") setNavigationContext("content");
        }
      }}
      ref={rootRef}
    >
      <header className="tv-shell__header">
        <div className="tv-shell__brand">
          <BrandLogo href="/inicio" />
          <span className="tv-shell__mode-label">Modo TV</span>
        </div>
        <label className="tv-shell__search">
          <Search aria-hidden="true" size={19} />
          <input
            aria-label="Buscar canal pelo nome"
            autoComplete="off"
            data-tv-iptv-item
            data-tv-iptv-key="search"
            data-tv-nav-search
            onChange={(event) => setQuery(event.target.value)}
            onFocus={() => {
              setNavigationContext("search");
              lastFocusedItemKeyRef.current = "search";
              setFocusedItemKey("search");
            }}
            placeholder="Buscar canal"
            role="searchbox"
            type="search"
            value={query}
          />
        </label>
        <div aria-label="Horário de Brasília" className="tv-shell__clock">
          <Clock3 aria-hidden="true" size={18} />
          <time>{clock || "--:--"}</time>
        </div>
        <Link
          className="tv-shell__exit"
          data-tv-iptv-item
          data-tv-iptv-key="exit"
          href="/inicio"
          onClick={() => {
            try { window.localStorage.setItem(TV_MODE_PREFERENCE_KEY, "site"); } catch { /* storage may be unavailable */ }
          }}
          onFocus={() => {
            lastFocusedItemKeyRef.current = "exit";
            setFocusedItemKey("exit");
          }}
        >
          <ArrowLeft aria-hidden="true" size={18} />
          <span>Sair do Modo TV</span>
        </Link>
      </header>

      <div className="tv-shell__workspace">
        <aside aria-label="Navegação do Modo TV" className="tv-shell__sidebar">
          <nav aria-label="Atalhos" className="tv-shell__shortcuts">
            <button
              className={"tv-shell__support" + (focusedItemKey === "support" ? " is-focused" : "")}
              data-tv-iptv-item
              data-tv-iptv-key="support"
              data-tv-nav-menu
              onClick={openDonationPanel}
              onFocus={() => {
                setNavigationContext("menu");
                lastFocusedItemKeyRef.current = "support";
                setFocusedItemKey("support");
              }}
              type="button"
            >
              <Heart aria-hidden="true" fill="currentColor" size={18} />
              Apoiar CanalMix
            </button>
            {[
              { key: "nav:favorites", label: "Meus canais", Icon: Heart, selected: view.kind === "favorites", next: { kind: "favorites" } as TvView, count: favoriteChannels.length },
              { key: "nav:games", label: "Grade de Jogos", Icon: CalendarDays, selected: view.kind === "games", next: { kind: "games" } as TvView, count: games.length },
                  { key: "nav:history", label: "Assistidos recentemente", Icon: History, selected: view.kind === "history", next: { kind: "history" } as TvView, count: recentChannels.length },
            ].map(({ key, label, Icon, selected, next, count }) => (
              <button
                aria-current={selected ? "page" : undefined}
                className={"tv-shell__menu-item" + (selected ? " is-selected" : "") + (focusedItemKey === key ? " is-focused" : "")}
                data-tv-iptv-item
                data-tv-iptv-key={key}
                data-tv-nav-menu
                key={key}
                onClick={() => openView(next)}
                onFocus={() => {
                  setNavigationContext("menu");
                  lastFocusedItemKeyRef.current = key;
                  setFocusedItemKey(key);
                }}
                type="button"
              >
                <Icon aria-hidden="true" size={19} />
                <span>{label}</span>
                {typeof count === "number" && <small>{count}</small>}
              </button>
            ))}
          </nav>

          <div className="tv-shell__category-heading">Categorias</div>
          <nav aria-label="Categorias de canais" className="tv-shell__categories">
            {categories.length ? categories.map((category) => {
              const selected = view.kind === "category" && view.categorySlug === category.slug;
              const count = channels.filter((channel) => channel.categorySlug === category.slug).length;
              const key = `category:${category.slug}`;
              return (
                <button
                  aria-current={selected ? "page" : undefined}
                  className={"tv-shell__category" + (selected ? " is-selected" : "") + (focusedItemKey === key ? " is-focused" : "")}
                  data-tv-iptv-item
                  data-tv-iptv-key={key}
                  data-tv-nav-menu
                  key={category.slug}
                  onClick={() => openView({ kind: "category", categorySlug: category.slug })}
                  onFocus={() => {
                    setNavigationContext("menu");
                    lastFocusedItemKeyRef.current = key;
                    setFocusedItemKey(key);
                  }}
                  type="button"
                >
                  <span>{category.name}</span>
                  <small>{count}</small>
                </button>
              );
            }) : <p className="tv-shell__empty">Nenhuma categoria disponível.</p>}
          </nav>

        </aside>

        <section aria-label={listHeading} className="tv-shell__channels-column">
          <header className="tv-shell__section-heading">
            <div>
              <p className="tv-shell__eyebrow">CanalMix TV</p>
              <h1>{listHeading}</h1>
            </div>
            {view.kind !== "games" && <span className="tv-shell__count">{visibleChannels.length}</span>}
          </header>

          {status !== "ready" && (
            <p className="tv-shell__status" role="status">
              {status === "not-configured" ? "O catálogo não está configurado neste ambiente." : "Não foi possível carregar o catálogo agora."}
            </p>
          )}

          <div
            aria-label={view.kind === "games" && !query.trim() ? "Jogos programados" : listHeading}
            className="tv-shell__channel-list"
            onScroll={(event) => scrollPositionsRef.current.set(viewKey(view), event.currentTarget.scrollTop)}
            ref={channelListRef}
          >
            {view.kind === "games" && !query.trim() ? (
              <PublicGameSchedule
                allowInlineYoutube={false}
                channels={channels}
                games={games}
                mode="tv"
                onSelectChannel={selectChannel}
                showAllLink={false}
                showHeading={false}
              />
            ) : visibleChannels.length ? (
              visibleChannels.map((channel) => {
                const isFavorite = library.favorites.includes(channel.id);
                const isPlaying = channel.id === playingChannelId;
                const primarySourceIndex = getPlayableSourceIndexes(channel)[0] ?? 0;
                const isPrimarySourcePlaying = isPlaying && selectedSourceIndex === primarySourceIndex;
                const itemKey = `channel:${channel.id}`;
                const focusClass = focusedItemKey === itemKey ? " is-focused" : "";
                return (
                  <article className="tv-shell__channel-card" key={channel.id}>
                    <button
                      aria-current={isPrimarySourcePlaying ? "true" : undefined}
                      aria-label={`Assistir ${channel.name}${isPrimarySourcePlaying ? ", em reprodução" : ""}`}
                      className={"tv-shell__channel-select" + (isPrimarySourcePlaying ? " is-playing" : "") + focusClass}
                      data-tv-channel-row
                      data-tv-iptv-item
                      data-tv-iptv-key={itemKey}
                      data-tv-nav-content
                      data-tv-player-source={isPlaying ? primarySourceIndex : undefined}
                      onClick={() => selectChannel(channel, primarySourceIndex)}
                      onFocus={() => {
                        lastFocusedItemKeyRef.current = itemKey;
                        setFocusedItemKey(itemKey);
                      }}
                      type="button"
                    >
                      <TvChannelLogo channel={channel} />
                      <span className="tv-shell__channel-copy">
                        <strong>{channel.name}</strong>
                        <small>{channel.categoryName}</small>
                      </span>
                      {isPrimarySourcePlaying && <span className="tv-shell__on-air">No ar</span>}
                    </button>
                    <button
                      aria-label={isFavorite ? `Remover ${channel.name} dos favoritos` : `Favoritar ${channel.name}`}
                      aria-pressed={isFavorite}
                      className={"tv-shell__favorite" + (isFavorite ? " is-favorite" : "") + (focusedItemKey === `favorite:${channel.id}` ? " is-focused" : "")}
                      data-tv-iptv-item
                      data-tv-iptv-key={`favorite:${channel.id}`}
                      data-tv-nav-content
                      data-tv-player-favorite={isPlaying ? "" : undefined}
                      onClick={() => toggleFavorite(channel.id)}
                      onFocus={() => {
                        lastFocusedItemKeyRef.current = `favorite:${channel.id}`;
                        setFocusedItemKey(`favorite:${channel.id}`);
                      }}
                      type="button"
                    >
                      <Heart aria-hidden="true" fill={isFavorite ? "currentColor" : "none"} size={19} />
                    </button>
                    {channel.embedSources.map((source, sourceIndex) => {
                      if (sourceIndex === primarySourceIndex) return null;
                      const isCurrentSource = isPlaying && selectedSourceIndex === sourceIndex;
                      const sourceKey = `source:${channel.id}:${sourceIndex}`;
                      const sourceFocusClass = focusedItemKey === sourceKey ? " is-focused" : "";
                      const sourceLabel = `${channel.name} OPÇÃO ${sourceIndex + 1}`;
                      return (
                        <button
                          aria-current={isCurrentSource ? "true" : undefined}
                          aria-label={source.type === "external-page" ? `Abrir ${sourceLabel}` : `Assistir ${sourceLabel}`}
                          className={"tv-shell__channel-source" + (isCurrentSource ? " is-playing" : "") + sourceFocusClass}
                          data-tv-channel-row
                          data-tv-iptv-item
                          data-tv-iptv-key={sourceKey}
                          data-tv-nav-content
                          data-tv-player-source={isPlaying ? sourceIndex : undefined}
                          key={source.id}
                          onClick={() => selectChannel(channel, sourceIndex, true)}
                          onFocus={() => {
                            lastFocusedItemKeyRef.current = sourceKey;
                            setFocusedItemKey(sourceKey);
                          }}
                          type="button"
                        >
                          <Tv2 aria-hidden="true" size={16} />
                          <span>{sourceLabel}</span>
                          {isCurrentSource && <small className="tv-shell__on-air">No ar</small>}
                        </button>
                      );
                    })}
                  </article>
                );
              })
            ) : (
              <p className="tv-shell__empty tv-shell__empty--list">
                {query.trim()
                  ? "Nenhum canal encontrado com esse nome."
                  : view.kind === "favorites"
                    ? "Você ainda não tem canais favoritos neste dispositivo."
                    : view.kind === "history"
                      ? "Os canais selecionados para reprodução aparecerão aqui."
                      : "Nenhum canal disponível nesta categoria."}
              </p>
            )}
          </div>
        </section>

        <section aria-label="Player de TV" className="tv-shell__player">
          {playingChannel ? (
            <>
              <header className="tv-shell__now-playing">
                <div>
                  <p className="tv-shell__eyebrow">Assistindo agora</p>
                  <h2>{playingChannel.name}</h2>
                </div>
                <span className="tv-shell__live"><i /> AO VIVO</span>
              </header>
              <ChannelPlayer
                key={playingChannel.id}
                channelId={playingChannel.id}
                channelName={playingChannel.name}
                officialUrl={playingChannel.officialUrl}
                embedUrls={playingChannel.embedUrls}
                embedSources={playingChannel.embedSources}
                embedSourceIds={playingChannel.embedSourceIds}
                referrerPolicies={referrerPoliciesByChannel[playingChannel.id] ?? playingChannel.embedUrls.map(() => DEFAULT_EMBED_REFERRER_POLICY)}
                initialSelectedOption={selectedSourceIndex}
                selectedOptionIndex={selectedSourceIndex}
                onSelectedOptionChange={onSourceChange}
                onTvPlayerControlsOpen={() => setNavigationContext("player")}
                onTvModalOpen={() => pushNavigationContext("modal")}
                onTvModalClose={() => {
                  popNavigationContext("player");
                  setNavigationContext("player");
                }}
                tvMode
                tvInterface
              />
            </>
          ) : (
            <div className="tv-shell__player-empty" role="status">
              <span><Tv2 aria-hidden="true" size={30} /></span>
              <h2>Escolha um canal</h2>
              <p>Use as setas para navegar e pressione OK para começar a assistir.</p>
            </div>
          )}
        </section>
      </div>

      <footer className="tv-shell__remote-hints" aria-label="Atalhos do controle remoto">
        <span><kbd>↑</kbd><kbd>↓</kbd> Navegar na lista ativa</span>
        <span><kbd>→</kbd><kbd>OK</kbd> Confirmar</span>
        <span><kbd>←</kbd><kbd>Voltar</kbd> Retornar</span>
        <span>Use os controles do player para ajustar o som</span>
      </footer>
    </main>
  );
}
