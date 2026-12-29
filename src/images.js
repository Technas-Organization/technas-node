// `technas/images` : générer des images avec le secret Technas, payées en crédits IA prépayés (comme `llm`).
//
//   import { createTechnas, ImageProvider } from "technas";
//   const t = createTechnas();                              // reads TECHNAS_SECRET
//   const image = await t.images.generate({ prompt: "A red bicycle against a blue wall", width: 1024, height: 768 });
//   await image.save("velo.png");                           // the URL expires: save or download it now
//
// Today the only provider is `ImageProvider.FLUX` (FLUX.1 [schnell], on Technas' own graphics card, open to
// every key by default). Others will be added to the same list, off by default: your environment opens them
// in the Technas Console (app › API access). `t.images.providers()` says which ones your key may use.
//
// Write prompts for FLUX: describe what you want to SEE — a negative instruction makes the thing appear
// ("no bicycle" draws a bicycle). FLUX renders text poorly and draws hands badly: add text afterwards, in code.
// Limits: one image at a time per environment and a daily cap (`Limit.IMAGES_CONCURRENT`,
// `Limit.IMAGES_PER_DAY`, thrown as `LimitReached`). Server side only.
import { resolveSecret } from "./secret.js";
import { LimitReached, TechnasError, errorOf } from "./whatsapp.js";
import { ImageProvider } from "./names.js";

export { LimitReached, TechnasError, ImageProvider };

export const DEFAULT_BASE_URL = "https://pay-api.technas.fr";
export const VERSION = "0.71.0";
const SECRET_RE = /^tps_(live|test)_([^.\s]+)\.([^.\s]+)$/;
const KEYS = new Set(["prompt", "width", "height", "steps", "seed", "provider"]);
const SIDE_MIN = 256, SIDE_MAX = 1536, PIXELS_MAX = 1024 * 1024, STEPS_MAX = 8, PROMPT_MAX = 2000;

function refuse(field, message) {
  return new TechnasError("invalid_request", `${field}: ${message}`, 0, [{ field, message }]);
}

const count = (n) => (typeof n === "number" && Number.isFinite(n) ? n : 0);
const whole = (v, min, max) => Number.isInteger(v) && v >= min && v <= max;

// Tout est vérifié ici, avant l'appel : une demande fausse ne coûte ni réseau ni crédits.
function checked(request) {
  if (request === null || typeof request !== "object" || Array.isArray(request)) {
    throw refuse("request", "is an object: { prompt, width?, height?, steps?, seed?, provider? }");
  }
  for (const key of Object.keys(request)) if (!KEYS.has(key)) throw refuse(key, "unknown field");
  const { prompt, width = 1024, height = 1024, steps = 4, seed, provider = ImageProvider.FLUX } = request;
  if (typeof prompt !== "string" || !prompt.trim() || prompt.length > PROMPT_MAX) throw refuse("prompt", `is a string of 1 to ${PROMPT_MAX} characters`);
  if (!whole(width, SIDE_MIN, SIDE_MAX)) throw refuse("width", `is a whole number from ${SIDE_MIN} to ${SIDE_MAX}`);
  if (!whole(height, SIDE_MIN, SIDE_MAX)) throw refuse("height", `is a whole number from ${SIDE_MIN} to ${SIDE_MAX}`);
  if (width * height > PIXELS_MAX) throw refuse("width", "× height is at most 1024 × 1024 pixels");
  if (!whole(steps, 1, STEPS_MAX)) throw refuse("steps", `is a whole number from 1 to ${STEPS_MAX}`);
  if (seed !== undefined && !whole(seed, 0, 2 ** 32 - 1)) throw refuse("seed", "is a whole number from 0 to 4294967295");
  if (typeof provider !== "string" || !provider) throw refuse("provider", "is an ImageProvider (ImageProvider.FLUX)");
  return { prompt, width, height, steps, provider, ...(seed !== undefined ? { seed } : {}) };
}

/**
 * @param {{ secret?: string, baseUrl?: string, fetch?: typeof fetch }} [options]
 */
export function createTechnasImages(options = {}) {
  const baseUrl = (options.baseUrl ?? DEFAULT_BASE_URL).replace(/\/+$/, "");
  let parsed;
  const secret = () => {
    if (parsed) return parsed;
    const match = SECRET_RE.exec(resolveSecret(options.secret) ?? "");
    if (!match) throw new TechnasError("invalid_secret", "Technas secret missing or malformed. Run `technas login <code>` (the line is in the Console), or check the TECHNAS_SECRET variable.");
    return (parsed = { mode: match[1], apiKey: match[2] });
  };
  const doFetch = (...args) => (options.fetch ?? fetch)(...args);

  async function call(method, path, body) {
    const { apiKey } = secret();
    let response;
    try {
      response = await doFetch(new URL(baseUrl + path), {
        method, body: body === undefined ? undefined : JSON.stringify(body),
        headers: { Authorization: `Bearer ${apiKey}`, "User-Agent": `technas-node/${VERSION}`,
                   ...(body === undefined ? {} : { "Content-Type": "application/json" }) },
      });
    } catch {
      throw new TechnasError("unavailable", "Technas could not be reached");
    }
    const data = await response.json().catch(() => null);
    if (!response.ok) throw errorOf(response, data);
    return data ?? {};
  }

  function image(d, asked) {
    const url = d.url;
    const out = {
      id: String(d.id ?? ""), provider: String(d.provider ?? asked.provider), model: String(d.model ?? ""),
      width: count(d.width) || asked.width, height: count(d.height) || asked.height,
      steps: count(d.steps) || asked.steps, seed: Number.isInteger(d.seed) ? d.seed : (asked.seed ?? null),
      creditsCharged: count(d.credits_charged),
      /** The PNG bytes. The URL expires within minutes. */
      async download() {
        let response;
        try { response = await doFetch(url); } catch { throw new TechnasError("unavailable", "The image could not be downloaded"); }
        if (!response.ok) {
          const gone = response.status === 403 || response.status === 404;
          throw new TechnasError(gone ? "image_expired" : "unavailable",
            gone ? "The image URL has expired: generate it again" : `HTTP ${response.status}`, response.status);
        }
        return new Uint8Array(await response.arrayBuffer());
      },
      /** Write the PNG to `path` (Node). */
      async save(path) {
        const bytes = await this.download();
        const { writeFile } = await import("node:fs/promises");
        await writeFile(path, bytes);
        return path;
      },
    };
    // The URL is a short-lived credential: kept out of logs and JSON.
    Object.defineProperty(out, "url", { value: url, enumerable: false });
    return Object.freeze(out);
  }

  return {
    /** One image (PNG), about 15 seconds. Charged only when an image comes back. */
    async generate(request) {
      const asked = checked(request);
      const d = await call("POST", "/v1/images", asked);
      if (typeof d.url !== "string" || !d.url) throw new TechnasError("image_failed", "The image could not be generated", 502);
      return image(d, asked);
    },
    /** The image providers, and which ones your environment may use. */
    async providers() {
      const d = await call("GET", "/v1/images/providers");
      const providers = (Array.isArray(d.providers) ? d.providers : []).filter((p) => p && p.id).map((p) => Object.freeze({
        provider: String(p.id), model: String(p.model ?? ""), enabled: p.enabled === true,
        creditsPerImage1024: count(p.credits_per_image_1024) }));
      return Object.freeze({ providers, default: typeof d.default === "string" ? d.default : null,
        imagesPerDay: count(d.limits?.images_per_day), enabled: providers.filter((p) => p.enabled).map((p) => p.provider) });
    },
  };
}
