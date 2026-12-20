// `technas/images` : FLUX, la liste des fournisseurs, les refus faits avant tout appel.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createTechnas, ImageProvider, Limit } from "../src/index.js";

const SECRET = "tps_test_pk_demo12345678.whsec_demo";
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47]);

function client(answer, seen = []) {
  return createTechnas({ secret: SECRET, fetch: async (url, init = {}) => { seen.push({ url: String(url), init }); return answer(String(url), init); } });
}
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

test("generate envoie la consigne et rend une image qu'on enregistre", async () => {
  const seen = [];
  const t = client((url) => url.startsWith("https://media.technas.fr") ? new Response(PNG) : json({
    id: "img-1", url: "https://media.technas.fr/x.png?sig", provider: "flux", model: "flux.1-schnell",
    width: 1024, height: 768, steps: 4, seed: 7, credits_charged: 2 }), seen);
  const image = await t.images.generate({ prompt: "A red bicycle", width: 1024, height: 768, seed: 7, provider: ImageProvider.FLUX });
  assert.equal(seen[0].url, "https://pay-api.technas.fr/v1/images");
  assert.deepEqual(JSON.parse(seen[0].init.body), { prompt: "A red bicycle", width: 1024, height: 768, steps: 4, provider: "flux", seed: 7 });
  assert.equal(image.creditsCharged, 2);
  assert.ok(!JSON.stringify(image).includes("media.technas.fr"));
  assert.deepEqual(await image.download(), PNG);
});

test("providers dit lesquels sont ouverts", async () => {
  const t = client(() => json({ providers: [{ id: "flux", model: "flux.1-schnell", enabled: true, credits_per_image_1024: 2 }],
    default: "flux", limits: { images_per_day: 200 } }));
  const out = await t.images.providers();
  assert.deepEqual(out.enabled, ["flux"]);
  assert.equal(out.imagesPerDay, 200);
});

test("une valeur fausse est refusée sans appel", async () => {
  const seen = [];
  const t = client(() => json({}), seen);
  for (const bad of [{ prompt: "" }, { prompt: "x", width: 100 }, { prompt: "x", width: 1536, height: 1536 }, { prompt: "x", steps: 9 }, { prompt: "x", nope: 1 }]) {
    await assert.rejects(t.images.generate(bad), (e) => e.code === "invalid_request");
  }
  assert.equal(seen.length, 0);
});

test("le plafond du jour est une limite", async () => {
  const t = client(() => json({ code: "images_per_day", message: "Daily image limit reached", limit_code: "images_per_day", limit: 200 }, 429));
  await assert.rejects(t.images.generate({ prompt: "x" }), (e) => e.code === "images_per_day" || e.limit === Limit.IMAGES_PER_DAY);
});
