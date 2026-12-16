import assert from "node:assert/strict";
import test from "node:test";
import {
  EMBED_SOURCE_TYPE_LABELS,
  inferEmbedSourceTypeFromUrl,
  toChannelEmbedSourceDraft,
  type ChannelEmbedSource,
} from "@/lib/channel-embed-sources";
import {
  getChannelPlayerMode,
  isMixedContentSource,
} from "@/lib/channel-player-mode";

test("MPEG-DASH uses its saved type even without an .mpd path", () => {
  const source: ChannelEmbedSource = {
    id: "f8c914a0-f423-4f65-b71a-7d264a95a76c",
    type: "mpeg-dash",
    content: { url: "https://cdn.example.test/live?id=123&token=private" },
    active: true,
  };

  assert.equal(
    getChannelPlayerMode(source.type, "https://cdn.example.test/live?id=123&token=private"),
    "mpeg-dash",
  );
  assert.equal(toChannelEmbedSourceDraft(source).type, "mpeg-dash");
  assert.equal(EMBED_SOURCE_TYPE_LABELS["mpeg-dash"], "MPEG-DASH (MPD)");
});

test("MPEG-TS uses its own player and URL inference ignores query strings", () => {
  const sourceUrl = "https://cdn.example.test/live/channel.ts?token=private";
  const source: ChannelEmbedSource = {
    id: "96d2f748-f81f-4abe-950b-cc830253a402",
    type: "mpeg-ts",
    content: { url: sourceUrl },
    active: true,
  };

  assert.equal(getChannelPlayerMode(source.type, sourceUrl), "mpeg-ts");
  assert.equal(getChannelPlayerMode("direct-url", sourceUrl), "native-video");
  assert.equal(inferEmbedSourceTypeFromUrl(sourceUrl), "mpeg-ts");
  assert.equal(EMBED_SOURCE_TYPE_LABELS["mpeg-ts"], "MPEG-TS ao vivo (.ts)");
});

test("legacy source types keep their current playback paths", () => {
  assert.equal(
    getChannelPlayerMode("direct-url", "https://cdn.example.test/live.m3u8?token=x"),
    "hls",
  );
  assert.equal(
    getChannelPlayerMode("direct-url", "https://cdn.example.test/video.mp4"),
    "native-video",
  );
  assert.equal(
    getChannelPlayerMode("direct-url", "https://cdn.example.test/manifest.mpd"),
    "mpeg-dash",
  );
  assert.equal(
    getChannelPlayerMode("iframe-url", "https://cdn.example.test/live.m3u8"),
    "hls",
  );
  assert.equal(
    getChannelPlayerMode(
      "iframe-url",
      "https://jmp2.uk/plu-64d626ac9b414d000820e2fc.m3u8?token=kept",
    ),
    "hls",
  );
  assert.equal(
    getChannelPlayerMode(
      "iframe-code",
      "https://cdn.example.test/live.m3u8?token=kept",
    ),
    "hls",
  );
  assert.equal(
    getChannelPlayerMode("iframe-code", "https://cdn.example.test/manifest.mpd"),
    "embed",
  );
  assert.equal(
    getChannelPlayerMode("iframe-url", "https://cdn.example.test/segments/0001.ts"),
    "embed",
  );
});

test("HTTP and HTTPS video URLs select the player for each source type", () => {
  assert.equal(
    getChannelPlayerMode("direct-url", "http://cdn.example.test/video.mp4"),
    "native-video",
  );
  assert.equal(
    getChannelPlayerMode("direct-url", "http://cdn.example.test/live.m3u8?token=x"),
    "hls",
  );
  assert.equal(
    getChannelPlayerMode("direct-url", "https://cdn.example.test/live.mpd?token=x"),
    "mpeg-dash",
  );
  assert.equal(
    getChannelPlayerMode("iframe-url", "http://player.example.test/watch"),
    "embed",
  );
  assert.equal(inferEmbedSourceTypeFromUrl("http://cdn.example.test/live.mpd?token=x"), "mpeg-dash");
});

test("mixed-content warning is limited to HTTP sources on HTTPS pages", () => {
  assert.equal(isMixedContentSource("http://cdn.example.test/video.mp4", "https:"), true);
  assert.equal(isMixedContentSource("https://cdn.example.test/video.mp4", "https:"), false);
  assert.equal(isMixedContentSource("http://cdn.example.test/video.mp4", "http:"), false);
});

test("external pages do not select an internal player mode", () => {
  assert.equal(
    getChannelPlayerMode(
      "external-page",
      "https://player.example.test/live.php?token=preserved",
    ),
    "external",
  );
});
