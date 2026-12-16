import { readFile } from "node:fs/promises";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { expect, test, type Page, type Route } from "@playwright/test";
import localSupabase from "../../scripts/local-supabase.cjs";

const { readLocalSupabaseStatus } = localSupabase;

type TestUser = { id: string; email: string; password: string };
type TestChannel = { id: string; slug: string; name: string };
type PremiereChannel = TestChannel & { embedUrls: string[] };

let adminClient: SupabaseClient;
let anonymousKey = "";
let adminUser: TestUser;
let nonAdminUser: TestUser;
let navigationChannel: TestChannel;
let premiereChannel: PremiereChannel;
let nativeVideoChannel: TestChannel;
let hlsFullscreenChannel: TestChannel;
let youtubeChannel: TestChannel;
let premiereOptionTwoUrl = "";
let crudChannelName = "";
let crudChannelSlug = "";
let nativeMultiVideoChannel: TestChannel;
const channelIds: string[] = [];
const hlsFullscreenUrl =
  "https://jmp2.uk/plu-64d626ac9b414d000820e2fc.m3u8?canalmix_test=screen&token=keep%2Bvalue";
const embedTestDocument = `<!doctype html>
<html><body>
  <button id="play">Play</button>
  <output id="playback-state">Parado</output>
  <button id="popup">Abrir nova aba</button>
  <button id="top-navigation">Redirecionar página</button>
  <script>
    document.getElementById("play").addEventListener("click", () => {
      document.getElementById("playback-state").textContent = "Reproduzindo";
    });
    document.getElementById("popup").addEventListener("click", () => {
      let popup = null;
      try { popup = window.open("https://sandbox-escape.test/pop-up", "_blank"); } catch {}
      document.body.dataset.popupOpened = String(popup !== null);
    });
    document.getElementById("top-navigation").addEventListener("click", () => {
      try { window.top?.location.assign("https://sandbox-escape.test/escape"); } catch {}
      document.body.dataset.topNavigationAttempted = "true";
    });
  </script>
</body></html>`;

async function fulfillEmbedDocument(route: Route) {
  await route.fulfill({
    status: 200,
    contentType: "text/html",
    body: embedTestDocument,
  });
}

async function signIn(page: Page, user: TestUser) {
  await page.goto("/admin/login");
  await page.getByLabel("E-mail").fill(user.email);
  await page.getByLabel("Senha").fill(user.password);
  await page.getByRole("button", { name: "Entrar no painel" }).click();
  await page.waitForURL("**/admin/canais");
}

async function insertTestChannel(
  channel: TestChannel,
  categoryId: number,
  embedUrls: string[],
) {
  const { data, error } = await adminClient
    .from("channels")
    .insert({
      slug: channel.slug,
      name: channel.name,
      category_id: categoryId,
      embed_urls: embedUrls,
      is_published: true,
      published_at: new Date().toISOString(),
      created_by: adminUser.id,
    })
    .select("id")
    .single();

  if (error || !data) {
    throw new Error("Não foi possível criar o canal temporário " + channel.name + ".");
  }

  channel.id = data.id;
  channelIds.push(data.id);
}

async function mockVideoAutoplay(page: Page, rejectWithAudio: boolean) {
  await page.addInitScript((shouldRejectAudiblePlayback) => {
    type PlayAttempt = { muted: boolean };
    type TestWindow = Window & {
      __mediaPlayAttempts?: PlayAttempt[];
      __rejectAudiblePlayback?: boolean;
    };

    const testWindow = window as TestWindow;
    testWindow.__mediaPlayAttempts = [];
    testWindow.__rejectAudiblePlayback = shouldRejectAudiblePlayback;
    HTMLMediaElement.prototype.play = function () {
      const activeWindow = window as TestWindow;
      activeWindow.__mediaPlayAttempts?.push({ muted: this.muted });
      if (!this.muted && activeWindow.__rejectAudiblePlayback) {
        return Promise.reject(
          new DOMException("Autoplay with audio is blocked.", "NotAllowedError"),
        );
      }
      return Promise.resolve();
    };
  }, rejectWithAudio);
}

test.beforeAll(async () => {
  const status = readLocalSupabaseStatus();
  if (!status.serviceRoleKey || !status.publishableKey) {
    throw new Error("Inicie o Supabase local antes dos testes de ponta a ponta.");
  }

  anonymousKey = status.publishableKey;
  adminClient = createClient(status.url, status.serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  const suffix = crypto.randomUUID().slice(0, 8);
  adminUser = {
    id: "",
    email: "canalmix-teste-admin-" + suffix + "@local.test",
    password: "CanalMix-Teste-" + crypto.randomUUID().slice(0, 10),
  };
  nonAdminUser = {
    id: "",
    email: "canalmix-teste-sem-permissao-" + suffix + "@local.test",
    password: "CanalMix-Teste-" + crypto.randomUUID().slice(0, 10),
  };

  const { data: createdAdmin, error: adminError } =
    await adminClient.auth.admin.createUser({
      email: adminUser.email,
      password: adminUser.password,
      email_confirm: true,
    });
  if (adminError || !createdAdmin.user) {
    throw new Error("Não foi possível criar o administrador temporário de teste.");
  }
  adminUser.id = createdAdmin.user.id;

  const { error: membershipError } = await adminClient
    .from("catalog_admins")
    .insert({ user_id: adminUser.id });
  if (membershipError) {
    throw new Error("Não foi possível autorizar o administrador de teste.");
  }

  const { data: createdNonAdmin, error: nonAdminError } =
    await adminClient.auth.admin.createUser({
      email: nonAdminUser.email,
      password: nonAdminUser.password,
      email_confirm: true,
    });
  if (nonAdminError || !createdNonAdmin.user) {
    throw new Error("Não foi possível criar a conta sem permissão para o teste.");
  }
  nonAdminUser.id = createdNonAdmin.user.id;

  const { data: category } = await adminClient
    .from("categories")
    .select("id")
    .eq("slug", "esporte")
    .single();
  if (!category) {
    throw new Error("A migration local não carregou as categorias.");
  }

  navigationChannel = {
    id: "",
    slug: "canalmix-teste-navegacao-" + suffix,
    name: "TESTE Navegação CanalMix",
  };
  const { data: navData, error: navError } = await adminClient
    .from("channels")
    .insert({
      slug: navigationChannel.slug,
      name: navigationChannel.name,
      category_id: category.id,
      embed_urls: ["https://v1.rdembed.lat/globomg"],
      official_url: "https://canalmix.test/navegacao",
      is_published: true,
      published_at: new Date().toISOString(),
      created_by: adminUser.id,
    })
    .select("id")
    .single();
  if (navError || !navData) {
    throw new Error("Não foi possível criar o cartão temporário de navegação.");
  }
  navigationChannel.id = navData.id;
  channelIds.push(navData.id);

  const { data: publishedPremiere, error: premiereLookupError } = await adminClient
    .from("channels")
    .select("id, slug, name, embed_urls, is_published")
    .eq("slug", "premiere-1")
    .maybeSingle();
  if (premiereLookupError) {
    throw new Error("Não foi possível consultar o canal Premiere 1 local.");
  }

  if (publishedPremiere?.is_published && publishedPremiere.embed_urls.length > 1) {
    premiereChannel = {
      id: publishedPremiere.id,
      slug: publishedPremiere.slug,
      name: publishedPremiere.name,
      embedUrls: publishedPremiere.embed_urls,
    };
  } else {
    const premiereFixture: TestChannel = {
      id: "",
      slug: "canalmix-teste-premiere-1-" + suffix,
      name: "Premiere 1",
    };
    premiereChannel = {
      ...premiereFixture,
      embedUrls: [
        "https://ww0.embedtv.cc/premiere",
        "https://la18hd.su/vivo/canales.php?stream=premiere1",
      ],
    };
    await insertTestChannel(
      premiereFixture,
      category.id,
      premiereChannel.embedUrls,
    );
    premiereChannel.id = premiereFixture.id;
    premiereChannel.slug = premiereFixture.slug;
  }
  premiereOptionTwoUrl = premiereChannel.embedUrls[1];

  nativeVideoChannel = {
    id: "",
    slug: "canalmix-teste-audio-nativo-" + suffix,
    name: "TESTE Vídeo próprio CanalMix",
  };
  await insertTestChannel(nativeVideoChannel, category.id, [
    "https://media.canalmix.test/audio-test.mp4",
  ]);

  hlsFullscreenChannel = {
    id: "",
    slug: "canalmix-teste-hls-fullscreen-" + suffix,
    name: "TESTE Tela cheia HLS CanalMix",
  };
  await insertTestChannel(hlsFullscreenChannel, category.id, [hlsFullscreenUrl]);

  nativeMultiVideoChannel = {
    id: "",
    slug: "canalmix-teste-autoplay-opcoes-" + suffix,
    name: "TESTE Autoplay com opções CanalMix",
  };
  await insertTestChannel(nativeMultiVideoChannel, category.id, [
    "https://media.canalmix.test/audio-option-one.mp4",
    "https://media.canalmix.test/audio-option-two.mp4",
  ]);

  youtubeChannel = {
    id: "",
    slug: "canalmix-teste-youtube-audio-" + suffix,
    name: "TESTE YouTube áudio CanalMix",
  };
  await insertTestChannel(youtubeChannel, category.id, [
    "https://www.youtube.com/embed/M7lc1UVf-VE",
  ]);
});

test.afterAll(async () => {
  if (adminClient) {
    if (channelIds.length > 0) {
      await adminClient.from("channels").delete().in("id", channelIds);
    }
    await adminClient
      .from("channels")
      .delete()
      .like("slug", "teste-canalmix-crud-%");
    if (nonAdminUser?.id) {
      await adminClient.auth.admin.deleteUser(nonAdminUser.id);
    }
    if (adminUser?.id) {
      await adminClient.auth.admin.deleteUser(adminUser.id);
    }
  }
});

test("salva e reproduz uma fonte de vídeo HTTP no player nativo", async ({ page }) => {
  await signIn(page, adminUser);

  const channelName = "TESTE Vídeo HTTP CanalMix " + crypto.randomUUID().slice(0, 8);
  const videoUrl = "http://video.canalmix.test/clip.mp4";
  await page.route(videoUrl, (route) => route.abort());
  await page.getByRole("button", { name: "Adicionar canal" }).click();
  await page.getByLabel("Nome do canal").fill(channelName);
  await page.getByLabel("Categoria", { exact: true }).selectOption("canais-abertos");
  await page.getByLabel("Tipo da opção 1", { exact: true }).selectOption("direct-url");
  await page.getByLabel("Opção 1", { exact: true }).fill(videoUrl);
  await page.getByRole("button", { name: "Salvar canal" }).click();
  await expect(page.getByText(channelName)).toBeVisible();

  const { data: savedChannel, error } = await adminClient
    .from("channels")
    .select("id, slug, embed_urls, embed_sources")
    .eq("name", channelName)
    .maybeSingle();
  expect(error).toBeNull();
  expect(savedChannel).not.toBeNull();
  if (!savedChannel) return;
  channelIds.push(savedChannel.id);
  expect(savedChannel.embed_urls).toEqual([videoUrl]);
  const source = (savedChannel.embed_sources as { type: string; content: { url: string } }[])[0];
  expect(source).toMatchObject({ type: "direct-url", content: { url: videoUrl } });

  await page.getByRole("button", { name: "Publicar " + channelName }).click();
  await expect(
    page.getByRole("article").filter({ hasText: channelName }).locator(".status-pill"),
  ).toHaveText("Publicado");
  await page.goto("/canais/" + savedChannel.slug);
  await expect(page.getByLabel("Vídeo do canal " + channelName)).toHaveAttribute(
    "src",
    videoUrl,
  );
});

test("players externos podem abrir pop-ups necessários", async ({
  page,
  context,
}) => {
  await page.route("https://v1.rdembed.lat/**", fulfillEmbedDocument);
  await context.route("https://sandbox-escape.test/**", (route) =>
    route.fulfill({
      status: 200,
      contentType: "text/html",
      body: "<!doctype html><title>Pop-up do player</title>",
    }),
  );
  await page.goto("/canais/" + navigationChannel.slug);

  const player = page.locator("iframe.channel-player__frame");
  const embeddedPage = page.frameLocator("iframe.channel-player__frame");
  await expect(player).not.toHaveAttribute("sandbox");
  const popupPromise = page.waitForEvent("popup");
  await embeddedPage.getByRole("button", { name: "Abrir nova aba" }).click();
  const popup = await popupPromise;
  await expect(embeddedPage.locator("body")).toHaveAttribute(
    "data-popup-opened",
    "true",
  );
  await expect(popup).toHaveTitle("Pop-up do player");
  await popup.close();
  await expect.poll(() => context.pages().length).toBe(1);
});

test("bloqueia acesso administrativo sem permissão", async ({ page }) => {
  await page.goto("/admin/canais");
  await expect(page).toHaveURL(/\/admin\/login/);

  const nonAdminClient = createClient(
    readLocalSupabaseStatus().url,
    anonymousKey,
    { auth: { autoRefreshToken: false, persistSession: false } },
  );
  await nonAdminClient.auth.signInWithPassword({
    email: nonAdminUser.email,
    password: nonAdminUser.password,
  });
  const { error: insertError } = await nonAdminClient.from("channels").insert({
    slug: "canalmix-teste-sem-permissao",
    name: "TESTE Sem permissão",
    category_id: 1,
    embed_urls: ["https://player.canalmix.test/embed/sem-permissao"],
    created_by: nonAdminUser.id,
  });
  expect(insertError).not.toBeNull();

  await page.goto("/admin/login");
  await page.getByLabel("E-mail").fill(nonAdminUser.email);
  await page.getByLabel("Senha").fill(nonAdminUser.password);
  await page.getByRole("button", { name: "Entrar no painel" }).click();
  await expect(
    page.getByRole("alert").getByText(
      "Esta conta não tem permissão para acessar o painel.",
    ),
  ).toBeVisible();
  await page.goto("/admin/canais");
  await expect(page).toHaveURL(/\/admin\/login/);
});

test("Modo TV navega fontes na lista e usa tela cheia pelo controle dedicado", async ({ page }) => {
  const manifestRequests: string[] = [];
  page.on("request", (request) => {
    try {
      if (new URL(request.url()).pathname.toLowerCase().endsWith(".m3u8")) {
        manifestRequests.push(request.url());
      }
    } catch {
      // Ignore non-URL requests.
    }
  });
  await page.route("https://la18hd.su/**", (route) => route.abort());
  await page.route("https://ww0.embedtv.cc/**", (route) => route.abort());
  await page.route("https://v1.rdembed.lat/**", (route) => route.abort());
  await page.goto("/tv");
  const continueWatching = page.getByRole("button", { name: "Continuar assistindo" });
  if (await continueWatching.isVisible().catch(() => false)) await continueWatching.click();
  await page.getByRole("searchbox", { name: "Buscar canal pelo nome" }).fill(premiereChannel.name);
  const originCard = page.getByRole("button", { name: "Assistir " + premiereChannel.name, exact: true });
  await originCard.focus();
  const listScrollY = await page.evaluate(() => window.scrollY);
  await page.keyboard.press("Enter");
  await expect(page.locator(`[data-tv-iptv-key="channel:${premiereChannel.id}"]`)).toBeFocused();

  const optionTwo = page.getByRole("button", { name: `Assistir ${premiereChannel.name} OPÇÃO 2` });
  const player = page.locator("video.channel-player__video");
  await expect(optionTwo).toBeVisible();
  await expect(page.locator(".channel-player__options, .channel-player__favorite")).toHaveCount(0);
  const fullscreen = page.getByRole("button", { name: "Tela cheia" });
  await expect(fullscreen).toBeVisible();
  await optionTwo.focus();
  await page.keyboard.press("Enter");
  await expect(optionTwo).toHaveAttribute("aria-current", "true");
  await expect(player).toHaveAttribute("data-hls-mode", "hls.js");
  await expect.poll(() => manifestRequests.filter((url) => url === premiereOptionTwoUrl).length).toBeGreaterThan(0);

  await page.evaluate(() => {
    const playerElement = document.querySelector<HTMLElement>(".channel-player");
    let fullscreenElement: Element | null = null;
    Object.defineProperty(document, "fullscreenEnabled", { configurable: true, value: true });
    Object.defineProperty(document, "fullscreenElement", { configurable: true, get: () => fullscreenElement });
    Object.defineProperty(playerElement, "requestFullscreen", {
      configurable: true,
      value: () => {
        fullscreenElement = playerElement;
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
  await page.locator(`[data-tv-iptv-key="channel:${premiereChannel.id}"]`).focus();
  await page.keyboard.press("Enter");
  await expect.poll(() => page.evaluate(() => Boolean(document.fullscreenElement))).toBe(true);
  await page.keyboard.press("Enter");
  await expect.poll(() => page.evaluate(() => document.fullscreenElement === null)).toBe(true);
  await expect(page.locator(`[data-tv-iptv-key="channel:${premiereChannel.id}"]`)).toBeFocused();
  await fullscreen.focus();
  await page.keyboard.press("Enter");
  await expect.poll(() => page.evaluate(() => Boolean(document.fullscreenElement))).toBe(true);
  await page.keyboard.press("Escape");
  await expect.poll(() => page.evaluate(() => document.fullscreenElement === null)).toBe(true);
  await expect(fullscreen).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(optionTwo).toBeFocused();

  const channelUrl = page.url();
  await page.keyboard.press("Escape");
  await expect(page).toHaveURL(/\/tv$/);
  await expect(page.locator('[data-tv-iptv-key^="category:"]').first()).toBeFocused();
  expect(page.url()).toBe(channelUrl);
  expect(await page.evaluate(() => window.scrollY)).toBe(listScrollY);
});

test("Modo TV troca controles nativos por controles próprios de som e tela cheia", async ({ page }) => {
  await page.route("https://media.canalmix.test/**", (route) => route.abort());
  await page.goto("/tv");
  const continueWatching = page.getByRole("button", { name: "Continuar assistindo" });
  if (await continueWatching.isVisible().catch(() => false)) await continueWatching.click();
  await page.getByRole("searchbox", { name: "Buscar canal pelo nome" }).fill(nativeVideoChannel.name);
  await page.getByRole("button", { name: "Assistir " + nativeVideoChannel.name, exact: true }).click();
  const tvVideo = page.locator("video.channel-player__video");
  await expect(tvVideo).toBeVisible();
  await expect(tvVideo).not.toHaveAttribute("controls");
  await tvVideo.evaluate((element) => {
    const video = element as HTMLVideoElement;
    const state = { paused: false, playCalls: 0, pauseCalls: 0 };
    Object.defineProperty(video, "paused", { configurable: true, get: () => state.paused });
    video.play = () => {
      state.playCalls += 1;
      state.paused = false;
      return Promise.resolve();
    };
    video.pause = () => {
      state.pauseCalls += 1;
      state.paused = true;
    };
    (window as Window & { __canalmixPlaybackState?: typeof state }).__canalmixPlaybackState = state;
  });
  const mute = page.getByRole("button", { name: "Mudo" });
  await expect(mute).toBeVisible();
  await expect(page.getByRole("button", { name: "Tela cheia" })).toBeVisible();
  await expect(page.locator(".channel-player__options")).toHaveCount(0);
  await mute.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("button", { name: "Ativar som" })).toHaveAttribute("aria-pressed", "true");
  await expect(tvVideo).toHaveJSProperty("muted", true);

  const originalVideo = await tvVideo.elementHandle();
  await page.evaluate(() => {
    Object.defineProperty(document, "fullscreenEnabled", { configurable: true, value: false });
  });
  await page.locator(".tv-shell__channel-select").focus();
  await page.keyboard.press("Enter");
  await expect(page.locator(".channel-player--fullscreen-fallback")).toBeVisible();
  await expect.poll(() => tvVideo.evaluate((video) => getComputedStyle(video).objectFit)).toBe("contain");
  await page.keyboard.press("Enter");
  await expect(page.locator(".channel-player--fullscreen-fallback")).toHaveCount(0);
  await expect(tvVideo).toHaveJSProperty("muted", true);
  expect(await originalVideo?.evaluate((element) => element.isConnected)).toBe(true);
  expect(await tvVideo.evaluate((element) => (element as HTMLVideoElement).paused)).toBe(false);
  expect(await page.evaluate(() => {
    const state = (window as Window & { __canalmixPlaybackState?: { playCalls: number; pauseCalls: number } }).__canalmixPlaybackState;
    return state ? { playCalls: state.playCalls, pauseCalls: state.pauseCalls } : null;
  })).toEqual({ playCalls: 0, pauseCalls: 0 });
});

test("player de vídeo próprio mantém autoplay sem controles extras de áudio ou tela cheia", async ({ page }) => {
  await page.route("https://media.canalmix.test/**", (route) => route.abort());
  await mockVideoAutoplay(page, true);
  await page.goto("/canais/" + nativeVideoChannel.slug);
  const video = page.locator("video.channel-player__video");
  const refresh = page.getByRole("button", { name: "Atualizar player" });
  await video.evaluate((element) => element.dispatchEvent(new Event("canplay", { bubbles: true })));
  await expect(video).toHaveJSProperty("muted", true);
  await expect(video).toHaveAttribute("controls", "");
  await expect(page.locator(".channel-player__audio, .channel-player__fullscreen")).toHaveCount(0);
  const firstVideo = await video.elementHandle();
  await refresh.click();
  expect(await firstVideo?.evaluate((element) => element.isConnected)).toBe(false);
  await video.evaluate((element) => element.dispatchEvent(new Event("canplay", { bubbles: true })));
  await expect(video).toHaveJSProperty("muted", true);
});
for (const [viewportName, viewport] of [
  ["desktop", { width: 1280, height: 720 }],
  ["celular", { width: 390, height: 844 }],
] as const) {
  test(`HLS usa o URL M3U8 original e expande o player inteiro em tela cheia no ${viewportName}`, async ({ page }) => {
    await page.setViewportSize(viewport);
    const hlsRequests: string[] = [];
    page.on("request", (request) => {
      if (request.url().startsWith(hlsFullscreenUrl)) {
        hlsRequests.push(request.url());
      }
    });
    await page.route("https://jmp2.uk/**", (route) => route.abort());
    await page.goto("/canais/" + hlsFullscreenChannel.slug);

    const player = page.locator(".channel-player");
    const stage = page.locator(".channel-player__stage");
    const video = page.locator("video.channel-player__video");
    await expect(video).toHaveAttribute("data-hls-mode", /^(hls\.js|native)$/);
    await expect.poll(() => hlsRequests.includes(hlsFullscreenUrl)).toBe(true);

    await page.getByRole("button", { name: "Tela cheia" }).click();
    await expect
      .poll(() =>
        page.evaluate(
          () => document.fullscreenElement === document.querySelector(".channel-player"),
        ),
      )
      .toBe(true);
    await expect(page.getByRole("button", { name: "Sair da tela cheia" })).toBeVisible();

    const fullscreenLayout = await player.evaluate((container) => {
      const stageElement = container.querySelector(".channel-player__stage");
      const videoElement = container.querySelector("video");
      const containerRect = container.getBoundingClientRect();
      const stageRect = stageElement?.getBoundingClientRect();
      const videoRect = videoElement?.getBoundingClientRect();

      return {
        viewportWidth: window.innerWidth,
        viewportHeight: window.innerHeight,
        containerWidth: containerRect.width,
        containerHeight: containerRect.height,
        stageWidth: stageRect?.width ?? 0,
        stageHeight: stageRect?.height ?? 0,
        videoWidth: videoRect?.width ?? 0,
        videoHeight: videoRect?.height ?? 0,
        objectFit: videoElement ? getComputedStyle(videoElement).objectFit : "",
      };
    });
    expect(Math.abs(fullscreenLayout.containerWidth - fullscreenLayout.viewportWidth)).toBeLessThan(2);
    expect(Math.abs(fullscreenLayout.containerHeight - fullscreenLayout.viewportHeight)).toBeLessThan(2);
    expect(fullscreenLayout.stageWidth).toBeGreaterThan(0);
    expect(fullscreenLayout.stageHeight).toBeGreaterThan(0);
    expect(fullscreenLayout.videoWidth).toBe(fullscreenLayout.stageWidth);
    expect(fullscreenLayout.videoHeight).toBe(fullscreenLayout.stageHeight);
    expect(fullscreenLayout.objectFit).toBe("contain");

    await page.getByRole("button", { name: "Sair da tela cheia" }).click();
    await expect.poll(() => page.evaluate(() => document.fullscreenElement)).toBe(null);
    await expect(stage).toBeVisible();
  });
}

test("cadastra, publica, edita, oculta, republica e exclui um canal", async ({
  page,
}) => {
  await signIn(page, adminUser);
  await page.route("https://rdcanais.org/**", fulfillEmbedDocument);
  await page.route("https://v1.rdembed.lat/**", fulfillEmbedDocument);
  await page.route("https://player.canalmix.test/**", fulfillEmbedDocument);
  await expect(page.getByRole("heading", { name: "Canais" })).toBeVisible();

  const suffix = crypto.randomUUID().slice(0, 6);
  crudChannelName = "TESTE CanalMix CRUD " + suffix;
  crudChannelSlug = "teste-canalmix-crud-" + suffix;

  await page.getByRole("button", { name: "Adicionar canal" }).click();
  await page.getByLabel("Nome do canal").fill(crudChannelName);
  await page.getByLabel("Categoria", { exact: true }).selectOption("canais-abertos");
  const optionOneUrl = "https://player.canalmix.test/embed/crud";
  const optionTwoUrl = "https://v1.rdembed.lat/globomg";
  const optionThreeUrl = "https://rdcanais.org/globomg";
  const optionFourUrl = "https://player.canalmix.test/embed/crud-4";
  const editedOptionFourUrl = "https://player.canalmix.test/embed/crud-4-atualizado";
  const sourceUrlInput = (index: number) =>
    page.locator(".channel-form__stream-option").nth(index).locator('input[type="url"]');
  await sourceUrlInput(0).fill(optionOneUrl);
  await page.getByRole("button", { name: "Adicionar opção de player" }).click();
  await sourceUrlInput(1).fill(optionTwoUrl);
  await page.getByRole("button", { name: "Adicionar opção de player" }).click();
  await sourceUrlInput(2).fill(optionThreeUrl);
  await page.getByRole("button", { name: "Adicionar opção de player" }).click();
  await sourceUrlInput(3).fill(optionFourUrl);
  await sourceUrlInput(1).fill("http://player.canalmix.test/embed/inseguro");
  await page.getByRole("button", { name: "Salvar canal" }).click();
  await expect(page.locator(".form-error")).toContainText("HTTPS válida");
  await sourceUrlInput(1).fill(optionTwoUrl);
  await page.getByLabel("Logo ou miniatura (opcional)").fill(
    "https://canalmix.test/logo.png",
  );
  await page.getByLabel("Link oficial (opcional)").fill(
    "https://canalmix.test/oficial",
  );
  await page.getByRole("button", { name: "Testar Opção 4" }).click();
  await expect(page.getByRole("dialog", { name: "Prévia" })).toBeVisible();
  await expect(
    page.getByTitle("Prévia do player do canal novo"),
  ).toHaveAttribute("src", optionFourUrl);
  await expect(page.getByTitle("Prévia do player do canal novo")).not.toHaveAttribute("sandbox");
  await page.getByRole("button", { name: "Fechar prévia" }).click();
  await page.getByLabel("Tipo da opção 4", { exact: true }).selectOption("iframe-code");
  const hostileEmbedCode = `<iframe src="${optionFourUrl}" allow="autoplay; popups; top-navigation" allowfullscreen></iframe>`;
  await page.locator(".channel-form__stream-option").nth(3).locator("textarea").fill(hostileEmbedCode);
  await page.getByRole("button", { name: "Testar Opção 4" }).click();
  const codePreview = page.getByRole("dialog").locator("iframe");
  await expect(codePreview).toHaveAttribute("src", optionFourUrl);
  await expect(codePreview).not.toHaveAttribute("sandbox");
  await expect(codePreview).toHaveAttribute(
    "allow",
    "autoplay; encrypted-media; picture-in-picture; fullscreen",
  );
  await expect(codePreview).toHaveAttribute("allowfullscreen", "");
  await page.getByRole("button", { name: "Fechar prévia" }).click();
  await page.getByLabel("Tipo da opção 4", { exact: true }).selectOption("iframe-url");
  await page.locator('button[aria-label^="Testar Opção "]').nth(1).click();
  const rdEmbedPreview = page.getByRole("dialog").locator("iframe");
  await expect(rdEmbedPreview).toHaveAttribute(
    "referrerpolicy",
    "no-referrer",
  );
  await page.getByRole("button", { name: "Fechar prévia" }).click();
  await page.locator('button[aria-label^="Testar Opção "]').nth(2).click();
  const providerPreview = page.getByRole("dialog").locator("iframe");
  await expect(providerPreview).toHaveAttribute("src", optionThreeUrl);
  await expect(providerPreview).not.toHaveAttribute("sandbox");
  await page.getByRole("button", { name: "Fechar prévia" }).click();
  await page.getByRole("button", { name: "Salvar canal" }).click();
  await expect(page.getByText(crudChannelName)).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Publicar " + crudChannelName }),
  ).toBeVisible();

  const hiddenResult = await page.goto("/canais/" + crudChannelSlug);
  expect(hiddenResult?.status()).toBe(404);
  await page.goto("/");
  await page.getByRole("searchbox", { name: "Buscar canal pelo nome" }).fill(
    crudChannelName,
  );
  await expect(page.getByRole("link", { name: "Assistir " + crudChannelName })).toHaveCount(0);
  await page.goto("/tv");
  await page.getByRole("searchbox", { name: "Buscar canal pelo nome" }).fill(
    crudChannelName,
  );
  await expect(page.getByRole("link", { name: "Assistir " + crudChannelName })).toHaveCount(0);

  await page.goto("/admin/canais");
  await page.getByRole("button", { name: "Publicar " + crudChannelName }).click();
  await expect(
    page.getByRole("article").filter({ hasText: crudChannelName }).locator(".status-pill"),
  ).toHaveText("Publicado");

  await page.goto("/");
  await page.getByRole("searchbox", { name: "Buscar canal pelo nome" }).fill(
    crudChannelName,
  );
  const publicCard = page.getByRole("link", {
    name: "Assistir " + crudChannelName,
  });
  await expect(publicCard).toBeVisible();
  await publicCard.click();
  await expect(page.getByRole("heading", { name: crudChannelName })).toBeVisible();
  await expect(page.getByTitle("Player do canal " + crudChannelName)).toHaveAttribute(
    "allowfullscreen",
    "",
  );
  await expect(page.getByTitle("Player do canal " + crudChannelName)).not.toHaveAttribute("sandbox");
  await expect(page.getByTitle("Player do canal " + crudChannelName)).toHaveAttribute(
    "src",
    optionOneUrl,
  );
  const firstEmbedDocument = page.frameLocator("iframe.channel-player__frame");
  await expect(firstEmbedDocument.getByRole("button", { name: "Play" })).toBeVisible();
  await firstEmbedDocument.getByRole("button", { name: "Play" }).click();
  await expect(firstEmbedDocument.locator("#playback-state")).toHaveText(
    "Reproduzindo",
  );
  const secondPlayerOption = page.getByRole("button", { name: "Opção 2" });
  await page.getByRole("button", { name: "Opção 1" }).focus();
  await page.keyboard.press("ArrowRight");
  await expect(secondPlayerOption).toBeFocused();
  await expect(page.getByTitle("Player do canal " + crudChannelName)).toHaveAttribute(
    "src",
    optionTwoUrl,
  );
  await expect(page.getByTitle("Player do canal " + crudChannelName)).not.toHaveAttribute("sandbox");
  const secondEmbedDocument = page.frameLocator("iframe.channel-player__frame");
  await expect(secondEmbedDocument.locator("#playback-state")).toHaveText("Parado");
  await secondEmbedDocument.getByRole("button", { name: "Play" }).click();
  await expect(secondEmbedDocument.locator("#playback-state")).toHaveText(
    "Reproduzindo",
  );
  const multiOptionPlayer = page.getByTitle("Player do canal " + crudChannelName);
  const optionTwoButton = secondPlayerOption;
  const multiOptionFrameBeforeRefresh = await multiOptionPlayer.elementHandle();
  const optionTwoButtonBeforeRefresh = await optionTwoButton.elementHandle();
  const siteChannelUrlBeforeRefresh = page.url();
  const siteScrollBeforeRefresh = await page.evaluate(() => window.scrollY);
  await page.getByRole("button", { name: "Atualizar player" }).click();
  expect(
    await multiOptionFrameBeforeRefresh?.evaluate((frame) => frame.isConnected),
  ).toBe(false);
  expect(
    await optionTwoButtonBeforeRefresh?.evaluate((button) => button.isConnected),
  ).toBe(true);
  await expect(multiOptionPlayer).toHaveAttribute("src", optionTwoUrl);
  await expect(optionTwoButton).toHaveAttribute("aria-pressed", "true");
  await expect(multiOptionPlayer).not.toHaveAttribute("sandbox");
  await expect(
    page.frameLocator("iframe.channel-player__frame").locator("#playback-state"),
  ).toHaveText("Parado");
  expect(page.url()).toBe(siteChannelUrlBeforeRefresh);
  expect(await page.evaluate(() => window.scrollY)).toBe(siteScrollBeforeRefresh);
  await expect(page.getByTitle("Player do canal " + crudChannelName)).toHaveAttribute(
    "referrerpolicy",
    "no-referrer",
  );
  await expect(page.getByTitle("Player do canal " + crudChannelName)).not.toHaveAttribute("sandbox");
  await page.locator(".channel-player__options button").nth(2).click();
  const providerPlayer = page.getByTitle("Player do canal " + crudChannelName);
  await expect(providerPlayer).toHaveAttribute("src", optionThreeUrl);
  await expect(providerPlayer).not.toHaveAttribute("sandbox");
  await page.getByRole("button", { name: "Opção 4" }).click();
  const fourthProviderPlayer = page.getByTitle("Player do canal " + crudChannelName);
  await expect(fourthProviderPlayer).toHaveAttribute(
    "src",
    optionFourUrl,
  );
  await expect(fourthProviderPlayer).not.toHaveAttribute("sandbox");
  await expect(page.getByRole("link", { name: "Abrir no site oficial" })).toHaveAttribute(
    "href",
    "https://canalmix.test/oficial",
  );

  await page.goto("/canais/" + crudChannelSlug + "?from=tv");
  const tvOptionOne = page.getByRole("button", { name: "Opção 1" });
  const tvOptionTwo = page.getByRole("button", { name: "Opção 2" });
  await expect(tvOptionOne).toBeFocused();
  await page.keyboard.press("ArrowRight");
  await expect(tvOptionTwo).toBeFocused();
  const tvPlayer = page.getByTitle("Player do canal " + crudChannelName);
  await expect(tvPlayer).not.toHaveAttribute("sandbox");
  const tvMultiOptionFrame = await tvPlayer.elementHandle();
  const tvChannelUrlBeforeRefresh = page.url();
  const tvScrollBeforeRefresh = await page.evaluate(() => window.scrollY);
  const tvRefreshButton = page.getByRole("button", { name: "Atualizar player" });
  await page.keyboard.press("ArrowDown");
  await expect(tvRefreshButton).toBeFocused();
  await page.keyboard.press("Enter");
  expect(await tvMultiOptionFrame?.evaluate((frame) => frame.isConnected)).toBe(false);
  await expect(tvPlayer).toHaveAttribute("src", optionTwoUrl);
  await expect(tvPlayer).not.toHaveAttribute("sandbox");
  await expect(tvOptionTwo).toHaveAttribute("aria-pressed", "true");
  expect(page.url()).toBe(tvChannelUrlBeforeRefresh);
  expect(await page.evaluate(() => window.scrollY)).toBe(tvScrollBeforeRefresh);

  await page.goto("/admin/canais");
  await page.getByRole("button", { name: "Editar " + crudChannelName }).click();
  const editedName = crudChannelName + " Editado";
  await page.getByLabel("Nome do canal").fill(editedName);
  await page.getByLabel("Categoria", { exact: true }).selectOption("esporte");
  await sourceUrlInput(3).fill(editedOptionFourUrl);
  await page.getByRole("button", { name: "Salvar alterações" }).click();
  await expect(page.getByText(editedName)).toBeVisible();

  await page.goto("/");
  await page.getByRole("searchbox", { name: "Buscar canal pelo nome" }).fill(
    editedName,
  );
  await expect(
    page.getByRole("link", { name: "Assistir " + editedName }),
  ).toBeVisible();
  await page.goto("/canais/" + crudChannelSlug);
  await page.getByRole("button", { name: "Opção 4" }).click();
  await expect(page.getByTitle("Player do canal " + editedName)).toHaveAttribute(
    "src",
    editedOptionFourUrl,
  );

  await page.goto("/");
  await page.getByRole("searchbox", { name: "Buscar canal pelo nome" }).fill("");
  await page.getByRole("button", { name: "Esporte" }).click();
  await expect(page.getByRole("heading", { name: "Esporte" })).toBeVisible();
  const categorySearch = page.getByRole("searchbox", {
    name: "Buscar canal pelo nome",
  });
  await expect(categorySearch).toHaveAttribute(
    "placeholder",
    "Buscar nesta categoria",
  );
  await categorySearch.fill(editedName);
  await expect(
    page.getByRole("link", { name: "Assistir " + editedName }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Categorias" }).click();
  await expect(page.getByRole("button", { name: "Esporte" })).toBeVisible();

  await page.goto("/admin/canais");
  await page.getByRole("button", { name: "Ocultar " + editedName }).click();
  await expect(
    page.getByRole("article").filter({ hasText: editedName }).locator(".status-pill"),
  ).toHaveText("Oculto");
  const hiddenAfterPublish = await page.goto("/canais/" + crudChannelSlug);
  expect(hiddenAfterPublish?.status()).toBe(404);
  await page.goto("/tv");
  await page.getByRole("searchbox", { name: "Buscar canal pelo nome" }).fill(
    editedName,
  );
  await expect(
    page.getByRole("link", { name: "Assistir " + editedName }),
  ).toHaveCount(0);

  await page.goto("/admin/canais");
  await page.getByRole("button", { name: "Republicar " + editedName }).click();
  await expect(
    page.getByRole("article").filter({ hasText: editedName }).locator(".status-pill"),
  ).toHaveText("Publicado");
  await page.goto("/tv");
  await page.getByRole("searchbox", { name: "Buscar canal pelo nome" }).fill(
    editedName,
  );
  await expect(
    page.getByRole("link", { name: "Assistir " + editedName }),
  ).toBeVisible();

  await page.goto("/tv");
  const sportCategory = page.getByRole("button", { name: "Esporte" });
  await sportCategory.click();
  const categoryCards = page.locator("[data-catalog-card]");
  const secondCard = page.locator("[data-slug='" + navigationChannel.slug + "']");
  await page.keyboard.press("Escape");
  await expect(sportCategory).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(categoryCards.first()).toBeFocused();
  await page.keyboard.press("ArrowRight");
  await expect(categoryCards.nth(1)).toBeFocused();
  await secondCard.focus();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(new RegExp("/canais/" + navigationChannel.slug));
  const singleOptionPlayer = page.getByTitle(
    "Player do canal " + navigationChannel.name,
  );
  const singleOptionFrameBeforeRefresh = await singleOptionPlayer.elementHandle();
  const singleOptionUrlBeforeRefresh = page.url();
  const singleOptionRefreshButton = page.getByRole("button", {
    name: "Atualizar player",
  });
  await expect(singleOptionRefreshButton).toBeFocused();
  await expect(page.locator(".channel-player__options")).toHaveCount(0);
  await page.keyboard.press("Enter");
  expect(
    await singleOptionFrameBeforeRefresh?.evaluate((frame) => frame.isConnected),
  ).toBe(false);
  await expect(singleOptionPlayer).toHaveAttribute(
    "src",
    "https://v1.rdembed.lat/globomg",
  );
  expect(page.url()).toBe(singleOptionUrlBeforeRefresh);
  await expect(page.getByTitle("Player do canal " + navigationChannel.name)).not.toHaveAttribute("sandbox");
  await expect(
    page.getByTitle("Player do canal " + navigationChannel.name),
  ).toHaveAttribute("referrerpolicy", "no-referrer");
  await page.locator(".channel-page__back").click();
  await expect(page).toHaveURL(/\/tv\?categoria=esporte&foco=/);
  await expect(secondCard).toBeFocused();

  await page.goto("/admin/canais");
  page.once("dialog", (dialog) => dialog.accept());
  await page.getByRole("button", { name: "Excluir " + editedName }).click();
  await expect(page.getByText(editedName)).toHaveCount(0);
  const deletedResponse = await page.goto("/canais/" + crudChannelSlug);
  expect(deletedResponse?.status()).toBe(404);
});

test("salva uma opção MPEG-TS e limita a reconexão a uma tentativa", async ({ page }) => {
  await signIn(page, adminUser);

  const channelName = "TESTE MPEG-TS CanalMix " + crypto.randomUUID().slice(0, 8);
  const streamUrl = "http://mpegts-test.canalmix.test/live/channel.ts";
  const hlsUrl = "https://mpegts-test.canalmix.test/live/channel.m3u8";
  const dashUrl = "https://mpegts-test.canalmix.test/live/channel.mpd";
  const iframeUrl = "https://mpegts-test.canalmix.test/embed/channel";
  const mpegTsFixture = await readFile(
    "tests/fixtures/mpegts-test-pattern.bin",
  );
  let shouldFailStream = false;
  let failedRequestCount = 0;
  await page.route(streamUrl, async (route) => {
    if (shouldFailStream) {
      failedRequestCount += 1;
      await route.fulfill({
        status: 503,
        headers: {
          "Content-Type": "video/mp2t",
        },
        body: "",
      });
      return;
    }
    await route.fulfill({
      status: 200,
      headers: {
        "Access-Control-Allow-Origin": "http://127.0.0.1:3000",
        "Content-Type": "video/mp2t",
      },
      body: mpegTsFixture,
    });
  });
  await page.route(hlsUrl, (route) => route.abort());
  await page.route(dashUrl, (route) => route.abort());
  await page.route(iframeUrl, (route) => route.fulfill({
    status: 200,
    contentType: "text/html",
    body: "<!doctype html><title>CanalMix iframe test</title>",
  }));

  await page.getByRole("button", { name: "Adicionar canal" }).click();
  await page.getByLabel("Nome do canal").fill(channelName);
  await page.getByLabel("Categoria", { exact: true }).selectOption("canais-abertos");
  await page.getByLabel("Tipo da opção 1", { exact: true }).selectOption("mpeg-ts");
  await page.getByLabel("Opção 1", { exact: true }).fill(streamUrl);
  await page.getByRole("button", { name: "Adicionar opção de player" }).click();
  await page.getByLabel("Opção 2", { exact: true }).fill(hlsUrl);
  await page.getByRole("button", { name: "Detectar tipo da opção 2" }).click();
  await expect(page.getByLabel("Tipo da opção 2", { exact: true })).toHaveValue("direct-url");
  await page.getByRole("button", { name: "Adicionar opção de player" }).click();
  await page.getByLabel("Tipo da opção 3", { exact: true }).selectOption("mpeg-dash");
  await page.getByLabel("Opção 3", { exact: true }).fill(dashUrl);
  await page.getByRole("button", { name: "Adicionar opção de player" }).click();
  await page.getByLabel("Tipo da opção 4", { exact: true }).selectOption("iframe-url");
  await page.getByLabel("Opção 4", { exact: true }).fill(iframeUrl);
  await page.getByRole("button", { name: "Salvar canal" }).click();
  await expect(page.getByText(channelName)).toBeVisible();

  const { data: savedChannel, error } = await adminClient
    .from("channels")
    .select("id, slug, embed_urls, embed_sources")
    .eq("name", channelName)
    .maybeSingle();
  expect(error).toBeNull();
  expect(savedChannel).not.toBeNull();
  if (!savedChannel) return;
  channelIds.push(savedChannel.id);
  expect(savedChannel.embed_urls).toEqual([streamUrl, hlsUrl, dashUrl, iframeUrl]);
  expect(savedChannel.embed_sources).toMatchObject([
    { type: "mpeg-ts", content: { url: streamUrl } },
    { type: "direct-url", content: { url: hlsUrl } },
    { type: "mpeg-dash", content: { url: dashUrl } },
    { type: "iframe-url", content: { url: iframeUrl } },
  ]);

  await page.getByRole("button", { name: "Publicar " + channelName }).click();
  await page.addInitScript(() => {
    const originalPlay = HTMLMediaElement.prototype.play;
    HTMLMediaElement.prototype.play = function () {
      this.muted = true;
      return originalPlay.call(this);
    };
  });
  await page.goto("/canais/" + savedChannel.slug);
  const video = page.locator("video[data-mpegts-status]");
  await expect(video).toBeVisible();
  await expect(video).toHaveAttribute("data-mpegts-status", "playing", {
    timeout: 20_000,
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(video).toBeVisible();
  await page.setViewportSize({ width: 1280, height: 800 });
  await expect(page.getByRole("button", { name: "Tela cheia" })).toBeVisible();
  await page.getByRole("button", { name: "Tela cheia" }).click();
  await expect.poll(() => page.evaluate(() => Boolean(document.fullscreenElement))).toBe(true);
  await page.getByRole("button", { name: "Sair da tela cheia" }).click();
  await expect.poll(() => page.evaluate(() => Boolean(document.fullscreenElement))).toBe(false);
  await expect(video).toHaveAttribute("data-mpegts-status", "error", {
    timeout: 12_000,
  });
  await expect(page.locator(".channel-player__mpegts-error")).toContainText(
    "playlist HLS (.m3u8)",
  );

  await page.getByRole("button", { name: "Opção 2", exact: true }).click();
  await expect(page.locator("video[data-hls-status]")).toBeVisible();
  await page.getByRole("button", { name: "Opção 3", exact: true }).click();
  await expect(page.locator("video[data-dash-status]")).toBeVisible();
  await page.getByRole("button", { name: "Opção 4", exact: true }).click();
  await expect(page.locator("iframe.channel-player__frame")).toHaveAttribute("src", iframeUrl);

  shouldFailStream = true;
  await page.getByRole("button", { name: "Opção 1", exact: true }).click();
  await expect(video).toHaveAttribute("data-mpegts-status", "error", {
    timeout: 20_000,
  });
  await expect.poll(() => failedRequestCount).toBe(2);
  await expect(page.locator(".channel-player__mpegts-error")).toContainText(
    "transmissão está indisponível",
  );
  const pageUrl = page.url();
  await page.getByRole("button", { name: "Atualizar player" }).click();
  await expect(video).toHaveAttribute("data-mpegts-status", "error", {
    timeout: 20_000,
  });
  await expect.poll(() => failedRequestCount).toBe(4);
  expect(page.url()).toBe(pageUrl);

  shouldFailStream = false;
  await page.goto("/tv");
  await page.getByRole("searchbox", { name: "Buscar canal pelo nome" }).fill(channelName);
  const tvChannel = page.locator(".tv-shell__channels-column").getByRole("button", { name: "Assistir " + channelName, exact: true });
  await tvChannel.focus();
  await page.keyboard.press("Enter");
  const tvMpegTsOptionTwo = page.getByRole("button", { name: `Assistir ${channelName} OPÇÃO 2` });
  await expect(page.locator(".channel-player__options")).toHaveCount(0);
  await expect(page.locator("video[data-mpegts-status]")).toHaveAttribute(
    "data-mpegts-status",
    "playing",
    { timeout: 20_000 },
  );
  await tvMpegTsOptionTwo.focus();
  await page.keyboard.press("Enter");
  await expect(page.locator("video[data-hls-status]")).toBeVisible();
});

test("cadastra, edita e abre uma fonte externa sem interromper o player interno", async ({ page, context }) => {
  await signIn(page, adminUser);

  const suffix = crypto.randomUUID().slice(0, 8);
  const channelName = "TESTE Fonte Externa CanalMix " + suffix;
  const internalUrlOne = "https://player.canalmix.test/external-flow/one";
  const internalUrlTwo = "https://player.canalmix.test/external-flow/two";
  const externalUrl = "https://external-canalmix.test/live/channel.php?token=a%2fb&session=A+B&next=%2Fplay";
  const editedExternalUrl = "https://external-canalmix.test/live/channel.php?token=edited%2fToken&session=C+D";

  await page.route("https://player.canalmix.test/external-flow/**", fulfillEmbedDocument);
  await context.route("https://external-canalmix.test/**", (route) => route.fulfill({
    status: 200,
    contentType: "text/html",
    body: "<!doctype html><title>CanalMix external source test</title>",
  }));

  await page.getByRole("button", { name: "Adicionar canal" }).click();
  await page.getByLabel("Nome do canal").fill(channelName);
  await page.getByLabel("Categoria", { exact: true }).selectOption("canais-abertos");
  const sourceRows = page.locator(".channel-form__stream-option");
  await sourceRows.nth(0).locator('input[type="url"]').fill(internalUrlOne);
  await page.locator(".channel-form__add-option").click();
  await sourceRows.nth(1).locator('input[type="url"]').fill(internalUrlTwo);
  await page.locator(".channel-form__add-option").click();
  await sourceRows.nth(2).locator('select[aria-label^="Tipo da op"]').selectOption("external-page");
  await sourceRows.nth(2).locator('input[type="url"]').fill(externalUrl);
  await page.locator(".channel-form button[type=submit]").click();
  await expect(page.getByText(channelName)).toBeVisible();

  const { data: savedChannel, error: saveError } = await adminClient
    .from("channels")
    .select("id, slug, embed_sources")
    .eq("name", channelName)
    .single();
  if (saveError || !savedChannel) {
    throw new Error("The external source channel was not saved.");
  }
  channelIds.push(savedChannel.id);
  const savedSources = savedChannel.embed_sources as Array<{
    id: string;
    type: string;
    content: { url?: string; src?: string };
    active: boolean;
  }>;
  expect(savedSources.map((source) => source.type)).toEqual([
    "iframe-url",
    "iframe-url",
    "external-page",
  ]);
  expect(savedSources[2].content).toEqual({ url: externalUrl });

  await page.getByRole("button", { name: "Publicar " + channelName }).click();
  await page.goto("/canais/" + savedChannel.slug);
  await expect(page.locator("iframe.channel-player__frame")).toHaveAttribute("src", internalUrlOne);
  await expect(page.locator('iframe[src^="https://external-canalmix.test/"]')).toHaveCount(0);
  await page.getByRole("button", { name: "Opção 2" }).click();
  await expect(page.locator("iframe.channel-player__frame")).toHaveAttribute("src", internalUrlTwo);
  await expect(page.locator(".channel-player__option")).toHaveCount(3);
  const pageUrlBeforeExternalOpen = page.url();
  const popupPromise = page.waitForEvent("popup");
  await page.locator('.channel-player__option[data-external="true"]').click();
  const externalPage = await popupPromise;
  await externalPage.waitForLoadState("domcontentloaded");
  expect(externalPage.url()).toBe(externalUrl);
  await expect(page).toHaveURL(pageUrlBeforeExternalOpen);
  await expect(page.locator("iframe.channel-player__frame")).toHaveAttribute("src", internalUrlTwo);
  await expect(page.getByRole("link", { name: "Abrir transmissão" })).toHaveAttribute("href", externalUrl);
  await expect(page.getByText(/site externo/)).toBeVisible();
  await externalPage.close();

  const blockedPage = await context.newPage();
  await blockedPage.addInitScript(() => {
    Object.defineProperty(window, "open", { configurable: true, value: () => null });
  });
  await blockedPage.goto("/canais/" + savedChannel.slug);
  await blockedPage.locator('.channel-player__option[data-external="true"]').click();
  await expect(blockedPage.getByRole("link", { name: "Abrir transmissão" })).toHaveAttribute("href", externalUrl);
  await blockedPage.close();

  await page.goto("/admin/canais");
  await page.getByRole("button", { name: "Editar " + channelName }).click();
  const editRows = page.locator(".channel-form__stream-option");
  await expect(editRows.nth(2).locator('select[aria-label^="Tipo da op"]')).toHaveValue("external-page");
  await editRows.nth(2).locator('input[type="url"]').fill(editedExternalUrl);
  const submittedSources = JSON.parse(await page.locator('input[name="embedSources"]').inputValue()) as Array<{ url: string }>;
  expect(submittedSources[2].url).toBe(editedExternalUrl);
  await page.locator(".channel-form button[type=submit]").click();
  await expect(page.locator(".channel-form")).toHaveCount(0);

  const { data: editedChannel, error: editError } = await adminClient
    .from("channels")
    .select("slug, embed_sources")
    .eq("id", savedChannel.id)
    .single();
  if (editError || !editedChannel) {
    throw new Error("The external source edit was not saved.");
  }
  const editedSources = editedChannel.embed_sources as typeof savedSources;
  expect(editedSources.slice(0, 2)).toEqual(savedSources.slice(0, 2));
  expect(editedSources[2]).toEqual({
    ...savedSources[2],
    content: { url: editedExternalUrl },
  });

  await page.goto("/canais/" + editedChannel.slug);
  await expect(page.locator("iframe.channel-player__frame")).toHaveAttribute("src", internalUrlOne);
  const editedPopupPromise = page.waitForEvent("popup");
  await page.locator('.channel-player__option[data-external="true"]').click();
  const editedExternalPage = await editedPopupPromise;
  await editedExternalPage.waitForLoadState("domcontentloaded");
  expect(editedExternalPage.url()).toBe(editedExternalUrl);
  await expect(page.locator("iframe.channel-player__frame")).toHaveAttribute("src", internalUrlOne);
  await editedExternalPage.close();
});
