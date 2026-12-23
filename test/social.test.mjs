// 0.37.0: `t.social`, a person's own Instagram account, read with their agreement (same wire as technas-python 0.57.0).
import { test } from "node:test";
import assert from "node:assert/strict";

import { createTechnas } from "../src/index.js";
import { MediaType, NotLinked, SocialOutcome, SocialProvider, TechnasError } from "../src/social.js";

const PROFILE = { provider: "instagram", username: "awa", name: "Awa", bio: "Braids", website: "", posts_count: 2,
  picture_url: "https://cdn.example/p.jpg", url: "https://www.instagram.com/awa/", posts: [
    { id: "1", type: "video", caption: "Before / after", url: "https://www.instagram.com/reel/1/", published_at: "2026-12-20T10:00:00+0000",
      media: [{ type: "video", url: "https://cdn.example/v.mp4", thumbnail_url: "https://cdn.example/t.jpg" }] },
    { id: "2", type: "album", caption: "", url: "https://www.instagram.com/p/2/", published_at: "?",
      media: [{ type: "image", url: "javascript:alert(1)" }, { type: "image", url: "https://cdn.example/2.jpg" }] }] };

function account(status, body, seen = []) {
  return createTechnas({ secret: "tps_test_pk_key.ws_signs", baseUrl: "https://api.example.com", fetch: async (url, init) => {
    seen.push({ url: String(url), init });
    return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
  } }).social.account("user-42");
}

test("connect gives a link that never prints", async () => {
  const seen = [];
  const link = await account(200, { url: "https://www.instagram.com/oauth/authorize?state=once", expires_in: 900 }, seen)
    .connect({ returnUrl: "https://example.com/back" });
  assert.ok(link.url.endsWith("state=once") && link.expiresIn === 900 && !JSON.stringify(link).includes("once"));
  assert.deepEqual(JSON.parse(seen[0].init.body), { provider: "instagram", name: "user-42", return_url: "https://example.com/back" });
  assert.equal(seen[0].init.headers.Authorization, "Bearer pk_key");
  assert.ok(!seen[0].url.includes("pk_key"));
});

test("a profile reads as objects", async () => {
  const seen = [];
  const profile = await account(200, PROFILE, seen).profile({ limit: 12 });
  assert.ok(seen[0].url.endsWith("/v1/social/links/instagram/user-42/profile?limit=12"));
  assert.deepEqual([profile.username, profile.website, profile.postsCount], ["awa", null, 2]);
  const [video, album] = profile.posts;
  assert.deepEqual([video.type, video.coverUrl, video.publishedAt.getUTCFullYear()], [MediaType.VIDEO, "https://cdn.example/t.jpg", 2026]);
  assert.deepEqual([album.coverUrl, album.media.length, album.publishedAt], ["https://cdn.example/2.jpg", 1, null]);
});

for (const [code, status, expired] of [["not_linked", 404, false], ["relink_required", 409, true]]) {
  test(`no usable access has its own error (${code})`, async () => {
    const awa = account(status, { code, message: "no" });
    await assert.rejects(awa.profile(), (e) => e instanceof NotLinked && e instanceof TechnasError && e.expired === expired);
    assert.equal(await awa.disconnect(), false);
  });
}

test("an expired access is not linked; other refusals stay themselves", async () => {
  const s = await account(200, { linked: true, available: true, username: "awa", since: 1797000000, needs_relink: true }).status();
  assert.deepEqual([s.linked, s.needsRelink, s.available, s.username, s.since.getUTCFullYear()], [false, true, true, "awa", 2026]);
  await assert.rejects(account(403, { code: "service_disabled", message: "off" }).status(),
    (e) => e.code === "service_disabled" && !(e instanceof NotLinked));
});

test("a mistake is said before the network", async () => {
  const seen = [];
  const { social } = createTechnas({ secret: "tps_test_pk_key.ws_signs", fetch: async () => seen.push(1) });
  const invalid = { code: "invalid_request" };
  assert.throws(() => social.account("Awa Mensah"), invalid);
  assert.throws(() => social.account("../x"), invalid);
  await assert.rejects(social.account("a").profile({ limit: 51 }), invalid);
  await assert.rejects(social.account("a").connect({ returnUrl: "http://example.com" }), invalid);
  assert.equal(seen.length, 0);
});

test("the return page reads how the person came back", () => {
  assert.equal(SocialOutcome.of(new URLSearchParams("social=linked")), SocialOutcome.LINKED);
  assert.deepEqual([SocialOutcome.of({ social: "of" }), SocialOutcome.of({}), SocialOutcome.of(null)], [null, null, null]);
});

test("TikTok has the same gestures", async () => {
  const seen = [];
  const { social } = createTechnas({ secret: "tps_test_pk_key.ws_signs", baseUrl: "https://api.example.com", fetch: async (url) => {
    seen.push(String(url));
    return Response.json({ provider: "tiktok", username: "awa", posts: [{ id: "7", type: "video", caption: "Before / after",
      url: "https://www.tiktok.com/@awa/video/7", published_at: "2026-12-20T10:00:00+0000",
      media: [{ type: "image", url: "https://p16.tiktokcdn.com/7.jpg" }] }] });
  } });
  const { provider, posts } = await social.account("user-42", SocialProvider.TIKTOK).profile({ limit: 3 });
  assert.ok(seen[0].includes("/v1/social/links/tiktok/user-42/profile"));
  assert.deepEqual([provider, posts[0].type, posts[0].coverUrl], ["tiktok", MediaType.VIDEO, "https://p16.tiktokcdn.com/7.jpg"]);
});
