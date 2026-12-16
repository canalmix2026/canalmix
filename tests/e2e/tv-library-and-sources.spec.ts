import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { expect, test, type Page } from "@playwright/test";
import localSupabase from "../../scripts/local-supabase.cjs";

const { readLocalSupabaseStatus } = localSupabase;

type TestUser = { id: string; email: string; password: string };
type TestChannel = { id: string; slug: string; name: string };

let adminClient: SupabaseClient;
let adminUser: TestUser;
let nonAdminUser: TestUser;
let primaryChannel: TestChannel;
let secondChannel: TestChannel;
let primarySourceIds: string[] = [];
const createdChannelIds: string[] = [];

async function signIn(page: Page, user: TestUser) {
  await page.goto("/admin/login");
  await page.getByLabel("E-mail").fill(user.email);
  await page.getByLabel("Senha").fill(user.password);
  await page.getByRole("button", { name: "Entrar no painel" }).click();
  await page.waitForURL("**/admin/canais");
}

async function closeAutoDonationPanel(page: Page) {
  const continueButton = page.getByRole("button", { name: "Continuar assistindo" });
  if (await continueButton.isVisible().catch(() => false)) await continueButton.click();
}

async function insertChannel(channel: TestChannel, urls: string[]) {
  const { data, error } = await adminClient
    .from("channels")
    .insert({
      slug: channel.slug,
      name: channel.name,
      category_id: 1,
      embed_urls: urls,
      is_published: true,
      published_at: new Date().toISOString(),
      created_by: adminUser.id,
    })
    .select("id, embed_source_ids")
    .single();
  if (error || !data) {
    throw new Error("Não foi possível criar um canal para a verificação local.");
  }
  channel.id = data.id;
  createdChannelIds.push(data.id);
  return data.embed_source_ids as string[];
}

test.beforeAll(async () => {
  const status = readLocalSupabaseStatus();
  if (!status.serviceRoleKey) {
    throw new Error("Inicie o Supabase local antes dos testes de ponta a ponta.");
  }
  adminClient = createClient(status.url, status.serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
  const suffix = crypto.randomUUID().slice(0, 8);
  adminUser = {
    id: "",
    email: `canalmix-upgrades-admin-${suffix}@local.test`,
    password: "CanalMix-Teste-" + crypto.randomUUID().slice(0, 10),
  };
  nonAdminUser = {
    id: "",
    email: `canalmix-upgrades-visitor-${suffix}@local.test`,
    password: "CanalMix-Teste-" + crypto.randomUUID().slice(0, 10),
  };
  const { data: adminResult, error: adminError } = await adminClient.auth.admin.createUser({
    email: adminUser.email,
    password: adminUser.password,
    email_confirm: true,
  });
  if (adminError || !adminResult.user) {
    throw new Error("Não foi possível criar a conta de administração local.");
  }
  adminUser.id = adminResult.user.id;
  await adminClient.from("catalog_admins").insert({ user_id: adminUser.id });
  const { data: visitorResult, error: visitorError } = await adminClient.auth.admin.createUser({
    email: nonAdminUser.email,
    password: nonAdminUser.password,
    email_confirm: true,
  });
  if (visitorError || !visitorResult.user) {
    throw new Error("Não foi possível criar a conta visitante local.");
  }
  nonAdminUser.id = visitorResult.user.id;

  primaryChannel = {
    id: "",
    slug: "teste-remoto-favoritos-" + suffix,
    name: "TESTE Remoto e favoritos " + suffix,
  };
  secondChannel = {
    id: "",
    slug: "teste-historico-recente-" + suffix,
    name: "TESTE Histórico recente " + suffix,
  };
  primarySourceIds = await insertChannel(primaryChannel, [
    "https://player.canalmix.test/remote/option-1",
    "https://player.canalmix.test/remote/option-2",
    "https://player.canalmix.test/remote/option-3",
  ]);
  await insertChannel(secondChannel, ["https://player.canalmix.test/recent/option-1"]);
});

test.afterAll(async () => {
  if (!adminClient) {
    return;
  }
  if (createdChannelIds.length) {
    await adminClient
      .from("stream_issue_reports")
      .delete()
      .in("channel_id", createdChannelIds);
    await adminClient.from("channels").delete().in("id", createdChannelIds);
  }
  for (const user of [adminUser, nonAdminUser]) {
    if (user?.id) {
      await adminClient.from("catalog_admins").delete().eq("user_id", user.id);
      await adminClient.auth.admin.deleteUser(user.id);
    }
  }
});

test("Modo TV mantém a reprodução ao navegar e compartilha favoritos e histórico", async ({ page }) => {
  await page.addInitScript(() => {
    const cleanupKey = "canalmix.test.tv-library-cleaned";
    if (!sessionStorage.getItem(cleanupKey)) {
      localStorage.removeItem("canalmix.channel-library.v1");
      localStorage.removeItem("canalmix.tv.selection.v1");
      sessionStorage.setItem(cleanupKey, "true");
    }
  });
  await page.route("https://player.canalmix.test/**", (route) =>
    route.fulfill({
      status: 200,
      contentType: "text/html",
      body: "<!doctype html><title>Player local</title>",
    }),
  );
  await page.goto("/tv");
  const continueWatching = page.getByRole("button", { name: "Continuar assistindo" });
  if (await continueWatching.isVisible().catch(() => false)) {
    await expect(page.getByRole("button", { name: "R$ 10", exact: true })).toBeFocused();
    await continueWatching.click();
    await expect(page.locator('[data-tv-iptv-key="support"]')).toBeFocused();
    await page.keyboard.press("ArrowDown");
  }
  await expect(page.locator('[data-tv-iptv-key="nav:home"]')).toHaveCount(0);
  const favoritesMenuItem = page.getByRole("button", { name: /Meus canais/ });
  const gamesMenuItem = page.getByRole("button", { name: /Grade de Jogos/ });
  await favoritesMenuItem.focus();
  await page.keyboard.press("ArrowDown");
  await expect(gamesMenuItem).toBeFocused();
  await page.keyboard.press("ArrowRight");
  await expect(page.locator(".tv-shell__section-heading h1")).toHaveText("Grade de jogos");
  await expect(page.locator(".tv-shell [data-tv-schedule-item]").first()).toBeFocused();
  await page.keyboard.press("ArrowLeft");
  await expect(gamesMenuItem).toBeFocused();
  await page.getByRole("searchbox", { name: "Buscar canal pelo nome" }).fill(primaryChannel.name);
  const originCard = page.getByRole("button", { name: "Assistir " + primaryChannel.name, exact: true });
  await originCard.focus();
  const listScrollY = await page.evaluate(() => window.scrollY);
  await page.keyboard.press("ArrowRight");
  await expect(page.locator(".tv-shell__now-playing h2")).toHaveText(primaryChannel.name);
  await expect(page.locator(`[data-tv-iptv-key="channel:${primaryChannel.id}"]`)).toBeFocused();
  const listOptionTwo = page.getByRole("button", { name: `Assistir ${primaryChannel.name} OPÇÃO 2` });
  await expect(listOptionTwo).toBeVisible();
  await expect(page.getByRole("button", { name: `Assistir ${primaryChannel.name} OPÇÃO 3` })).toBeVisible();
  await expect(page.locator(".tv-shell__recent")).toHaveCount(0);
  await expect(page.locator(".channel-player__options, .channel-player__audio, .channel-player__favorite")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Tela cheia", exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Mudo", exact: true })).toHaveCount(0);
  const selectedPrimary = page.getByRole("button", { name: `Assistir ${primaryChannel.name}, em reprodução`, exact: true });
  await selectedPrimary.focus();
  await page.keyboard.press("ArrowDown");
  await expect(page.getByRole("button", { name: `Favoritar ${primaryChannel.name}`, exact: true })).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(listOptionTwo).toBeFocused();
  await page.keyboard.press("ArrowUp");
  await expect(page.getByRole("button", { name: `Favoritar ${primaryChannel.name}`, exact: true })).toBeFocused();
  await page.keyboard.press("ArrowUp");
  await expect(selectedPrimary).toBeFocused();
  await expect(page.getByTitle("Player do canal " + primaryChannel.name)).toHaveAttribute(
    "src",
    "https://player.canalmix.test/remote/option-1",
  );
  await page.getByRole("searchbox", { name: "Buscar canal pelo nome" }).fill(secondChannel.name);
  const secondChannelRow = page.getByRole("button", { name: "Assistir " + secondChannel.name, exact: true });
  await secondChannelRow.focus();
  await page.evaluate(() => {
    document.activeElement?.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", repeat: true, bubbles: true }));
    document.activeElement?.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", repeat: true, bubbles: true }));
  });
  await expect(page.locator(".tv-shell__now-playing h2")).toHaveText(primaryChannel.name);
  await expect(secondChannelRow).toBeFocused();

  await page.getByRole("searchbox", { name: "Buscar canal pelo nome" }).fill("");
  await page.getByRole("button", { name: /Grade de Jogos/ }).click();
  await expect(page.locator(".tv-shell .public-game-row").first()).toBeVisible();
  await expect(page.locator(".tv-shell .public-game-row iframe")).toHaveCount(0);
  await expect(page.getByTitle("Player do canal " + primaryChannel.name)).toHaveAttribute(
    "src",
    "https://player.canalmix.test/remote/option-1",
  );
  await page.getByRole("button", { name: /^Desenhos/ }).click();
  await expect(page.getByTitle("Player do canal " + primaryChannel.name)).toHaveAttribute(
    "src",
    "https://player.canalmix.test/remote/option-1",
  );
  await page.getByRole("button", { name: /Meus canais/ }).click();
  await expect(page.locator(".tv-shell__now-playing h2")).toHaveText(primaryChannel.name);
  await page.getByRole("button", { name: /Assistidos/ }).click();
  await expect(page.getByRole("button", { name: "Assistir " + primaryChannel.name + ", em reprodução" })).toBeVisible();

  await page.keyboard.press("ArrowLeft");
  await expect(page).toHaveURL("/tv");
  await expect(page.getByRole("button", { name: /Assistidos/ })).toBeFocused();
  expect(await page.evaluate(() => window.scrollY)).toBe(listScrollY);

  const optionTwo = page.getByRole("button", { name: `Assistir ${primaryChannel.name} OPÇÃO 2` });
  const optionThree = page.getByRole("button", { name: `Assistir ${primaryChannel.name} OPÇÃO 3` });
  const refresh = page.getByRole("button", { name: "Atualizar player" });
  const player = page.getByTitle("Player do canal " + primaryChannel.name);
  await optionTwo.focus();
  await expect(player).toHaveAttribute("src", "https://player.canalmix.test/remote/option-1");
  await page.keyboard.press("ArrowRight");
  await expect(player).toHaveAttribute("src", "https://player.canalmix.test/remote/option-2");
  await expect(optionTwo).toHaveAttribute("aria-current", "true");
  await optionThree.focus();
  await page.keyboard.press("Enter");
  await expect(player).toHaveAttribute("src", "https://player.canalmix.test/remote/option-3");
  await optionTwo.focus();
  await page.keyboard.press("Enter");
  await expect(player).toHaveAttribute("src", "https://player.canalmix.test/remote/option-2");

  await page.keyboard.press("Enter");
  await expect.poll(() => page.evaluate(() => document.fullscreenElement === null)).toBe(true);
  const fullscreen = page.getByRole("button", { name: "Tela cheia", exact: true });
  await expect(fullscreen).toHaveCount(0);
  const controlsEntry = page.getByRole("button", { name: "Opções e controles do player" });
  await optionTwo.focus();
  await page.keyboard.press("ArrowDown");
  await expect(optionThree).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(controlsEntry).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(refresh).toBeFocused();
  await page.keyboard.press("ArrowDown");
  const channelFavorite = page.getByRole("button", { name: `Favoritar ${primaryChannel.name}`, exact: true });
  await expect(channelFavorite).toBeFocused();
  await page.keyboard.press("ArrowDown");
  const reportButton = page.getByRole("button", { name: "Reportar problema" });
  await expect(reportButton).toBeFocused();
  await page.keyboard.press("ArrowLeft");
  await expect(optionTwo).toBeFocused();

  const oldPlayer = await player.elementHandle();
  await refresh.click();
  expect(await oldPlayer?.evaluate((frame) => frame.isConnected)).toBe(false);
  await expect(player).toHaveAttribute("src", "https://player.canalmix.test/remote/option-2");
  await expect(optionTwo).toHaveAttribute("aria-current", "true");
  await expect(refresh).toBeFocused();
  await channelFavorite.click();
  await expect(page.getByRole("button", { name: `Remover ${primaryChannel.name} dos favoritos`, exact: true })).toHaveAttribute("aria-pressed", "true");

  await page.getByRole("searchbox", { name: "Buscar canal pelo nome" }).fill(secondChannel.name);
  await page.getByRole("button", { name: "Assistir " + secondChannel.name }).click();
  await expect(page.locator(".tv-shell__now-playing h2")).toHaveText(secondChannel.name);
  await expect(page.getByRole("button", { name: "Assistir " + secondChannel.name + ", em reprodução" })).toBeVisible();
  await page.getByRole("button", { name: /Meus canais/ }).click();
  await expect(page.getByRole("button", { name: "Assistir " + primaryChannel.name + ", em reprodução" })).toHaveCount(0);
  await expect(page.locator(".tv-shell__now-playing h2")).toHaveText(secondChannel.name);

  await page.reload();
  await expect(page.locator(".tv-shell__now-playing h2")).toHaveText(secondChannel.name);
  await expect(page.locator(".tv-shell__recent")).toHaveCount(0);
  const preservedHistory = await page.evaluate(() =>
    JSON.parse(window.localStorage.getItem("canalmix.channel-library.v1") ?? "{}").history,
  );
  expect(preservedHistory).toEqual([secondChannel.id, primaryChannel.id]);

  await page.goto("/");
  await page.getByRole("button", { name: /Meus canais/ }).click();
  await expect(page.getByRole("link", { name: "Assistir " + primaryChannel.name })).toBeVisible();
  const favoriteCard = page.getByRole("link", { name: "Assistir " + primaryChannel.name });
  await favoriteCard.click();
  await page.getByRole("button", { name: "Remover dos favoritos" }).click();
  await page.locator(".channel-page__back").click();
  await expect(page.getByRole("link", { name: "Assistir " + primaryChannel.name })).toHaveCount(0);
  const retainedAfterUnfavorite = await page.evaluate(() =>
    JSON.parse(window.localStorage.getItem("canalmix.channel-library.v1") ?? "{}").history,
  );
  expect(retainedAfterUnfavorite).toEqual([primaryChannel.id, secondChannel.id]);
});

test("Modo TV alterna OK da reprodução à tela cheia sem recriar o player", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.addInitScript(() => {
    localStorage.removeItem("canalmix.channel-library.v1");
    localStorage.removeItem("canalmix.tv.selection.v1");
  });
  await page.route("https://player.canalmix.test/**", (route) =>
    route.fulfill({ status: 200, contentType: "text/html", body: "<!doctype html><title>Player local</title>" }),
  );
  await page.goto("/tv");
  await closeAutoDonationPanel(page);
  await page.getByRole("button", { name: /Canais Abertos/ }).click();
  await expect(page.locator(".tv-shell__section-heading h1")).toHaveText("Canais Abertos");

  const channelList = page.locator(".tv-shell__channel-list");
  const channelRow = page.locator(`[data-tv-iptv-key="channel:${primaryChannel.id}"]`);
  await channelRow.scrollIntoViewIfNeeded();
  await channelRow.focus();
  const channelListScrollTop = await channelList.evaluate((list) => list.scrollTop);
  await page.keyboard.down("Enter");
  await expect(page.locator(".tv-shell__now-playing h2")).toHaveText(primaryChannel.name);
  await expect(channelRow).toBeFocused();
  await page.evaluate(() => {
    document.activeElement?.dispatchEvent(new KeyboardEvent("keydown", {
      key: "Enter",
      repeat: true,
      bubbles: true,
      cancelable: true,
    }));
  });
  await page.waitForTimeout(150);
  await page.keyboard.up("Enter");
  await expect(page.locator(".channel-player--fullscreen-fallback")).toHaveCount(0);
  const frame = page.getByTitle("Player do canal " + primaryChannel.name);
  const originalFrame = await frame.elementHandle();
  const originalSource = await frame.getAttribute("src");

  await page.evaluate(() => {
    Object.defineProperty(document, "fullscreenEnabled", { configurable: true, value: false });
  });
  await page.keyboard.press("ArrowRight");
  const fallback = page.locator(".channel-player--fullscreen-fallback");
  await expect(fallback).toBeVisible();
  await expect(channelRow).toBeFocused();

  const fullscreenLayout = await fallback.evaluate((element) => {
    const style = getComputedStyle(element);
    const controls = element.querySelector<HTMLElement>(".channel-player__controls");
    const stage = element.querySelector<HTMLElement>(".channel-player__stage");
    const stageRect = stage?.getBoundingClientRect();
    return {
      position: style.position,
      left: element.getBoundingClientRect().left,
      top: element.getBoundingClientRect().top,
      width: element.getBoundingClientRect().width,
      height: element.getBoundingClientRect().height,
      controlsDisplay: controls ? getComputedStyle(controls).display : null,
      stageWidth: stageRect?.width,
      stageHeight: stageRect?.height,
      viewportWidth: window.innerWidth,
      viewportHeight: window.innerHeight,
      documentOverflow: document.documentElement.style.overflow,
      topLayerWithinPlayer: Boolean(
        document.elementFromPoint(window.innerWidth / 2, window.innerHeight / 2)
          ?.closest(".channel-player--fullscreen-fallback"),
      ),
    };
  });
  expect(fullscreenLayout.position).toBe("fixed");
  expect(fullscreenLayout.left).toBe(0);
  expect(fullscreenLayout.top).toBe(0);
  expect(fullscreenLayout.width).toBe(fullscreenLayout.viewportWidth);
  expect(fullscreenLayout.height).toBe(fullscreenLayout.viewportHeight);
  expect(fullscreenLayout.controlsDisplay).toBe("none");
  expect(fullscreenLayout.stageWidth).toBe(fullscreenLayout.viewportWidth);
  expect(fullscreenLayout.stageHeight).toBe(fullscreenLayout.viewportHeight);
  expect(fullscreenLayout.documentOverflow).toBe("hidden");
  expect(fullscreenLayout.topLayerWithinPlayer).toBe(true);

  await page.keyboard.press("ArrowUp");
  await page.keyboard.press("ArrowDown");
  await expect(channelRow).toBeFocused();
  await expect(page.locator(".tv-shell__now-playing h2")).toHaveText(primaryChannel.name);
  expect(await originalFrame?.evaluate((element) => element.isConnected)).toBe(true);
  await expect(frame).toHaveAttribute("src", originalSource ?? "");

  await page.keyboard.press("Enter");
  await expect(fallback).toHaveCount(0);
  await expect(channelRow).toBeFocused();
  await expect(page.locator(".tv-shell__section-heading h1")).toHaveText("Canais Abertos");
  expect(await channelList.evaluate((list) => list.scrollTop)).toBe(channelListScrollTop);
  for (let cycle = 0; cycle < 20; cycle += 1) {
    await page.keyboard.press("Enter");
    await expect(fallback).toBeVisible();
    await page.keyboard.press("Enter");
    await expect(fallback).toHaveCount(0);
  }

  await page.keyboard.press("ArrowRight");
  await expect(fallback).toBeVisible();
  await page.keyboard.press("ArrowLeft");
  await expect(fallback).toHaveCount(0);
  await expect(channelRow).toBeFocused();

  await page.keyboard.press("ArrowRight");
  await expect(fallback).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(fallback).toHaveCount(0);
  await expect(channelRow).toBeFocused();

  await page.keyboard.press("ArrowRight");
  await expect(fallback).toBeVisible();
  await page.evaluate(() => {
    document.activeElement?.dispatchEvent(new KeyboardEvent("keydown", {
      key: "Back",
      keyCode: 461,
      bubbles: true,
      cancelable: true,
    }));
  });
  await expect(fallback).toHaveCount(0);
  await expect(page).toHaveURL(/\/tv$/);

  await page.getByRole("searchbox", { name: "Buscar canal pelo nome" }).fill(secondChannel.name);
  const nextChannelRow = page.locator(`[data-tv-iptv-key="channel:${secondChannel.id}"]`);
  await nextChannelRow.focus();
  await page.keyboard.press("Enter");
  await expect(page.locator(".tv-shell__now-playing h2")).toHaveText(secondChannel.name);
  await expect(fallback).toHaveCount(0);
  expect(await originalFrame?.evaluate((element) => element.isConnected)).toBe(false);
  await expect(nextChannelRow).toBeFocused();
});

test("Modo TV oferece entrada vertical nos controles e restaura o foco após sair da Fullscreen API", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.addInitScript(() => {
    localStorage.removeItem("canalmix.channel-library.v1");
    localStorage.removeItem("canalmix.tv.selection.v1");
  });
  await page.route("https://player.canalmix.test/**", (route) =>
    route.fulfill({ status: 200, contentType: "text/html", body: "<!doctype html><title>Player local</title>" }),
  );
  await page.goto("/tv");
  await closeAutoDonationPanel(page);
  await page.getByRole("searchbox", { name: "Buscar canal pelo nome" }).fill(primaryChannel.name);

  const channelRow = page.locator(`[data-tv-iptv-key="channel:${primaryChannel.id}"]`);
  const optionEntry = page.locator('[data-tv-iptv-key="player:options"]');
  await channelRow.focus();
  await page.keyboard.press("Enter");
  await expect(channelRow).toBeFocused();
  for (const key of [
    `favorite:${primaryChannel.id}`,
    `source:${primaryChannel.id}:1`,
    `source:${primaryChannel.id}:2`,
  ]) {
    await page.keyboard.press("ArrowDown");
    await expect(page.locator(`[data-tv-iptv-key="${key}"]`)).toBeFocused();
  }
  await page.keyboard.press("ArrowDown");
  await expect(optionEntry).toBeFocused();
  await page.keyboard.press("Enter");
  const refresh = page.getByRole("button", { name: "Atualizar player" });
  await expect(refresh).toBeFocused();
  await expect(page.getByRole("button", { name: "Tela cheia", exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Mudo", exact: true })).toHaveCount(0);

  await page.evaluate(() => {
    const player = document.querySelector<HTMLElement>(".channel-player");
    if (!player) throw new Error("Player não encontrado para a verificação da Fullscreen API.");
    let fullscreenElement: Element | null = null;
    Object.defineProperty(document, "fullscreenEnabled", { configurable: true, value: true });
    Object.defineProperty(document, "fullscreenElement", { configurable: true, get: () => fullscreenElement });
    Object.defineProperty(player, "requestFullscreen", {
      configurable: true,
      value: () => {
        fullscreenElement = player;
        document.dispatchEvent(new Event("fullscreenchange"));
        return Promise.resolve();
      },
    });
    Object.defineProperty(document, "exitFullscreen", {
      configurable: true,
      value: () => {
        fullscreenElement = null;
        document.dispatchEvent(new Event("fullscreenchange"));
        return Promise.resolve();
      },
    });
  });

  const frame = await page.getByTitle("Player do canal " + primaryChannel.name).elementHandle();
  await channelRow.focus();
  await page.keyboard.press("Enter");
  await expect.poll(() => page.evaluate(() => document.fullscreenElement?.className ?? "")).toContain("channel-player");
  expect(await frame?.evaluate((element) => element.isConnected)).toBe(true);
  await page.keyboard.press("Enter");
  await expect.poll(() => page.evaluate(() => document.fullscreenElement === null)).toBe(true);
  await expect(channelRow).toBeFocused();
  await expect(page.getByTitle("Player do canal " + primaryChannel.name)).toHaveAttribute(
    "src",
    "https://player.canalmix.test/remote/option-1",
  );
  expect(await frame?.evaluate((element) => element.isConnected)).toBe(true);

  await page.keyboard.press("Enter");
  await expect.poll(() => page.evaluate(() => Boolean(document.fullscreenElement))).toBe(true);
  await page.evaluate(() => { void document.exitFullscreen(); });
  await expect.poll(() => page.evaluate(() => document.fullscreenElement === null)).toBe(true);
  await expect(channelRow).toBeFocused();
});

test("admin testa, reordena, oculta e reativa fontes mantendo relatos no ID permanente", async ({ page }) => {
  await page.route("https://player.canalmix.test/**", (route) =>
    route.fulfill({
      status: 200,
      contentType: "text/html",
      body: "<!doctype html><title>Player local</title>",
    }),
  );
  await page.goto("/canais/" + primaryChannel.slug);
  await page.getByRole("button", { name: "Reportar problema" }).click();
  await page.getByRole("checkbox").nth(2).check();
  await page.getByRole("button", { name: "Enviar relato" }).click();
  await expect(page.getByRole("heading", { name: "Relato recebido" })).toBeVisible();
  const { data: reportOptions, error: reportReadError } = await adminClient
    .from("stream_issue_report_options")
    .select("source_id, source_label")
    .eq("channel_id", primaryChannel.id);
  expect(reportReadError).toBeNull();
  expect(reportOptions).toEqual([
    { source_id: primarySourceIds[0], source_label: "Opção 1" },
    { source_id: primarySourceIds[2], source_label: "Opção 3" },
  ]);

  await signIn(page, adminUser);
  await page.getByRole("button", { name: "Editar " + primaryChannel.name }).click();
  await page.getByRole("button", { name: "Testar Opção 2" }).click();
  await expect(page.getByRole("dialog", { name: "Prévia" }).locator("iframe")).toHaveAttribute(
    "src",
    "https://player.canalmix.test/remote/option-2",
  );
  await page.getByRole("button", { name: "Fechar prévia" }).click();
  await page.getByRole("button", { name: "Ocultar Opção 2" }).click();
  await expect(page.getByText("Opção ocultada do catálogo público.")).toBeVisible();
  let { data: storedChannel } = await adminClient
    .from("channels")
    .select("embed_urls, embed_source_ids, embed_source_active")
    .eq("id", primaryChannel.id)
    .single();
  expect(storedChannel?.embed_source_active).toEqual([true, false, true]);
  expect(storedChannel?.embed_source_ids).toEqual(primarySourceIds);
  await page.getByRole("button", { name: "Testar Opção 2" }).click();
  await expect(page.getByRole("dialog").locator("iframe")).toHaveAttribute(
    "src",
    "https://player.canalmix.test/remote/option-2",
  );
  await page.getByRole("button", { name: "Fechar prévia" }).click();
  await page.goto("/canais/" + primaryChannel.slug);
  await expect(page.getByRole("button", { name: "Opção 1" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Opção 2" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Opção 3" })).toHaveCount(0);
  await expect(page.getByTitle("Player do canal " + primaryChannel.name)).toHaveAttribute(
    "src",
    "https://player.canalmix.test/remote/option-1",
  );

  await page.goto("/admin/canais");
  await page.getByRole("button", { name: "Editar " + primaryChannel.name }).click();
  await page.getByRole("button", { name: "Reativar Opção 2" }).click();
  await expect(page.getByText("Opção reativada no catálogo público.")).toBeVisible();
  await page.getByRole("button", { name: "Mover opção 3 para cima" }).click();
  await expect(page.getByText("Ordem da opção atualizada.")).toBeVisible();
  ({ data: storedChannel } = await adminClient
    .from("channels")
    .select("embed_urls, embed_source_ids, embed_source_active")
    .eq("id", primaryChannel.id)
    .single());
  expect(storedChannel?.embed_source_ids).toEqual([
    primarySourceIds[0],
    primarySourceIds[2],
    primarySourceIds[1],
  ]);
  expect(storedChannel?.embed_source_active).toEqual([true, true, true]);
  const { data: preservedReport } = await adminClient
    .from("stream_issue_report_options")
    .select("source_id, source_label, status")
    .eq("channel_id", primaryChannel.id)
    .eq("source_id", primarySourceIds[2])
    .single();
  expect(preservedReport).toEqual({
    source_id: primarySourceIds[2],
    source_label: "Opção 3",
    status: "pending",
  });

  for (const optionNumber of [1, 2, 3]) {
    await page.getByRole("button", { name: "Ocultar Opção " + optionNumber }).click();
    await expect(page.getByText("Opção ocultada do catálogo público.")).toBeVisible();
    await expect(page.getByRole("button", { name: "Reativar Opção " + optionNumber })).toBeVisible();
  }
  const { data: allSourcesHidden } = await adminClient
    .from("channels")
    .select("embed_source_active")
    .eq("id", primaryChannel.id)
    .single();
  expect(allSourcesHidden?.embed_source_active).toEqual([false, false, false]);
  await page.goto("/canais/" + primaryChannel.slug);
  await expect(page.locator(".channel-player__unavailable")).toHaveText("Nenhuma opção disponível");
  await expect(page.locator("iframe.channel-player__frame")).toHaveCount(0);
  await adminClient
    .from("channels")
    .update({ embed_source_active: [true, true, true] })
    .eq("id", primaryChannel.id);

  await page.goto("/admin/login");
  await page.getByLabel("E-mail").fill(nonAdminUser.email);
  await page.getByLabel("Senha").fill(nonAdminUser.password);
  await page.getByRole("button", { name: "Entrar no painel" }).click();
  await expect(page.locator(".form-error")).toContainText("não tem permissão");
  await page.goto("/admin/canais");
  await expect(page).toHaveURL(/\/admin\/login/);
});
