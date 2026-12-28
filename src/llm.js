// `technas/llm` : l'IA de Technas, seule, payée en crédits IA prépayés (solde lisible dans la Console, recharge auprès de Technas).
// Même secret que les paiements, les comptes et WhatsApp. Aucune dépendance : le fetch de la plateforme.
//
//   import { createTechnasLlm } from "technas/llm";
//   const llm = createTechnasLlm();                        // reads TECHNAS_SECRET
//   const out = await llm.chat({ messages: [{ role: "user", content: "Bonjour" }] });      // Model.FAST
//   console.log(out.content, out.creditsCharged);
//   for await (const chunk of llm.stream({ model: Model.BALANCED, messages })) process.stdout.write(chunk.content);
//
// `Model.FAST`, `Model.BALANCED`, `Model.EXPERT` disent votre besoin : le modèle derrière peut changer, votre code non.
// `Model.CLAUDE_SONNET_4_6` nomme un modèle précis : il répond, ou TechnasError `model_unavailable` (503, rien n'est
// débité), jamais un autre à sa place. Le prix en crédits est attaché au nom : `llm.models()`.
//
// Côté serveur seulement : le secret ne va jamais dans un navigateur ni dans une app mobile.
// Un solde trop bas : TechnasError `insufficient_credits` (402), rien n'est appelé ni débité.
import { resolveSecret } from "./secret.js";
import { LimitReached, TechnasError, errorOf } from "./whatsapp.js";
import { ErrorCode, FinishReason, Model, ResponseFormat, Role } from "./names.js";

export { ErrorCode, FinishReason, LimitReached, Model, ResponseFormat, Role, TechnasError };

export const DEFAULT_BASE_URL = "https://pay-api.technas.fr";
export const VERSION = "0.5.0";
const SECRET_RE = /^tps_(live|test)_([^.\s]+)\.([^.\s]+)$/;
const ROLES = new Set(["system", "user", "assistant"]);
const RESPONSE_FORMATS = new Set(["text", "json_object"]);
const CHAT_KEYS = new Set(["model", "messages", "maxTokens", "temperature", "responseFormat", "label"]);
const MAX_MESSAGES = 100;
const MAX_TOKENS = 4096;

function parseSecret(secret) {
  const match = SECRET_RE.exec(resolveSecret(secret) ?? "");
  // Ne jamais citer la valeur reçue : elle finirait dans les journaux.
  if (!match) throw new TechnasError("invalid_secret", "Technas secret missing or malformed. Run `technas login <code>` (the line is in the Console), or check the TECHNAS_SECRET variable.");
  return { mode: match[1], apiKey: match[2] };
}

function refuse(field, message) {
  return new TechnasError("invalid_request", `${field}: ${message}`, 0, [{ field, message }]);
}

function checkModel(model) {
  if (model !== undefined && (typeof model !== "string" || model.trim() === "")) {
    throw refuse("model", "is a Model (Model.FAST, Model.CLAUDE_SONNET_4_6…) or an id from llm.models()");
  }
}

// Tout est vérifié ici, avant l'appel : une requête fausse ne coûte ni réseau ni crédits.
function chatBody(request, defaultModel) {
  if (request === null || typeof request !== "object" || Array.isArray(request)) {
    throw refuse("request", "is an object: { messages, model?, maxTokens?, temperature?, responseFormat? }");
  }
  for (const key of Object.keys(request)) {
    if (!CHAT_KEYS.has(key)) {
      throw refuse(key, key === "stream" ? "use llm.stream(request) to stream" : "unknown field");
    }
  }
  const { model = defaultModel, messages, maxTokens, temperature, responseFormat } = request;
  checkModel(model);
  if (!Array.isArray(messages) || messages.length < 1 || messages.length > MAX_MESSAGES) {
    throw refuse("messages", `is an array of 1 to ${MAX_MESSAGES} messages`);
  }
  const sent = messages.map((m, i) => {
    if (m === null || typeof m !== "object" || Array.isArray(m)) throw refuse(`messages[${i}]`, "is an object: { role, content }");
    if (!ROLES.has(m.role)) throw refuse(`messages[${i}].role`, "is system, user or assistant");
    if (typeof m.content !== "string") throw refuse(`messages[${i}].content`, "is a string");
    return { role: m.role, content: m.content };
  });
  // Sans modèle, rien n'est envoyé : c'est Technas qui choisit son défaut.
  const body = model === undefined ? { messages: sent } : { model, messages: sent };
  if (maxTokens !== undefined) {
    if (!Number.isInteger(maxTokens) || maxTokens < 1 || maxTokens > MAX_TOKENS) {
      throw refuse("maxTokens", `is an integer from 1 to ${MAX_TOKENS}`);
    }
    body.max_tokens = maxTokens;
  }
  if (temperature !== undefined) {
    if (typeof temperature !== "number" || !Number.isFinite(temperature) || temperature < 0 || temperature > 2) {
      throw refuse("temperature", "is a number from 0 to 2");
    }
    body.temperature = temperature;
  }
  if (responseFormat !== undefined) {
    const type = typeof responseFormat === "string" ? responseFormat : responseFormat?.type;
    if (!RESPONSE_FORMATS.has(type)) throw refuse("responseFormat", 'is "text" or "json_object"');
    body.response_format = { type };
  }
  return body;
}

// `label`: what this call is for ("answer correction"), on the movement of the AI credits in the Console; never sent
// to the model. In a bot, ctx.technas adds the bot, the person and the message by itself.
function labelHeaders(label) {
  if (label === null || label === undefined) return {};
  const text = String(label).split(/\s+/).filter(Boolean).join(" ").slice(0, 80);
  return text ? { "X-Technas-Label": encodeURIComponent(text) } : {};
}

const count = (n) => (typeof n === "number" && Number.isFinite(n) ? n : 0);

/**
 * @param {{ secret?: string, baseUrl?: string, fetch?: typeof fetch, model?: string }} [options]
 *   model: the model of every `chat` and `stream` that names none. Left out: `Model.FAST`
 */
export function createTechnasLlm(options = {}) {
  checkModel(options.model);
  const baseUrl = (options.baseUrl ?? DEFAULT_BASE_URL).replace(/\/+$/, "");
  let parsed;
  // Le secret est lu au premier appel : importer sans variable d'environnement ne casse rien.
  const secret = () => (parsed ??= parseSecret(options.secret));

  async function call(method, path, { body, label } = {}) {
    const { apiKey } = secret();
    const doFetch = options.fetch ?? fetch;
    let response;
    try {
      response = await doFetch(new URL(baseUrl + path), {
        method,
        headers: { Authorization: `Bearer ${apiKey}`, "User-Agent": `technas-node/${VERSION}`, ...labelHeaders(label),
          ...(body === undefined ? {} : { "Content-Type": "application/json" }) },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
    } catch {
      throw new TechnasError("unavailable", "Technas could not be reached");
    }
    const data = await response.json().catch(() => null);
    if (!response.ok) {
      throw errorOf(response, data);
    }
    return data;
  }

  // Le flux de la passerelle : des événements SSE, le dernier porte usage et credits_charged.
  async function* technasStream(body, label) {
    const { apiKey } = secret();
    const doFetch = options.fetch ?? fetch;
    let response;
    try {
      response = await doFetch(new URL(baseUrl + "/v1/llm/chat/completions"), {
        method: "POST",
        headers: { Authorization: `Bearer ${apiKey}`, "User-Agent": `technas-node/${VERSION}`, ...labelHeaders(label),
          "Content-Type": "application/json" },
        body: JSON.stringify({ ...body, stream: true }),
      });
    } catch {
      throw new TechnasError("unavailable", "Technas could not be reached");
    }
    if (!response.ok) {
      const data = await response.json().catch(() => null);
      throw errorOf(response, data);
    }
    const decoder = new TextDecoder();
    let buffer = "";
    const events = [];
    const take = (final) => {
      const lines = buffer.split("\n");
      buffer = final ? "" : lines.pop();
      for (const line of lines) {
        if (!line.startsWith("data:")) continue;
        const raw = line.slice(5).trim();
        if (raw === "[DONE]") { events.push(null); continue; }
        try { events.push(JSON.parse(raw)); } catch { /* une ligne illisible ne casse pas le flux */ }
      }
    };
    try {
      for await (const piece of response.body) {
        buffer += decoder.decode(piece, { stream: true });
        take(false);
        while (events.length) {
          const event = events.shift();
          if (event === null) return;
          yield* chunks(event);
        }
      }
    } catch (error) {
      if (error instanceof TechnasError) throw error;
      throw new TechnasError("unavailable", "The stream was interrupted");
    }
    take(true);
    for (const event of events) {
      if (event === null) return;
      yield* chunks(event);
    }
  }

  function* chunks(event) {
    if (event === null || typeof event !== "object") return;
    if (event.error) throw new TechnasError(event.error.code ?? "unavailable", event.error.message ?? "", 503);
    if ("credits_charged" in event) {
      const usage = event.usage ?? {};
      yield { content: "", finishReason: null, creditsCharged: count(event.credits_charged),
        usage: { promptTokens: count(usage.prompt_tokens), completionTokens: count(usage.completion_tokens),
          totalTokens: count(usage.total_tokens) } };
      return;
    }
    for (const choice of event.choices ?? []) {
      yield { content: typeof choice?.delta?.content === "string" ? choice.delta.content : "",
        finishReason: choice?.finish_reason ?? null };
    }
  }

  return {
    /** True with a tps_test_ secret: the test-mode AI credits are used. */
    get testMode() {
      return secret().mode === "test";
    },

    /** The models your key may use, with the price of each in AI credits per 1,000 tokens. Their ids are the values of `Model`. */
    async models() {
      const d = await call("GET", "/v1/llm/models");
      return {
        models: (d?.models ?? []).map((m) => ({ id: String(m.id), creditsPer1kInput: count(m.credits_per_1k_input),
          creditsPer1kOutput: count(m.credits_per_1k_output) })),
        default: typeof d?.default === "string" ? d.default : null,
      };
    },

    /**
     * The models your key may use, with the price of each in AI credits per 1,000 tokens, one object per model:
     * `[{ id, creditsPer1kInput, creditsPer1kOutput, default }]`. `default`: the model Technas uses when you leave
     * `model` out. Credits are not money.
     */
    async catalog() {
      const d = await call("GET", "/v1/llm/models");
      return (Array.isArray(d?.models) ? d.models : []).filter((m) => m !== null && typeof m === "object" && "id" in m)
        .map((m) => Object.freeze({ id: String(m.id), creditsPer1kInput: count(m.credits_per_1k_input),
          creditsPer1kOutput: count(m.credits_per_1k_output), default: m.id === d.default }));
    },

    /** Your app's AI credits for this mode. `balance` can be negative. */
    async balance() {
      const d = await call("GET", "/v1/llm/balance");
      return { balance: count(d?.balance), unit: d?.unit ?? "ai_tokens" };
    },

    /**
     * One answer from the model, no streaming. Checked before any call (TechnasError `invalid_request`,
     * status 0). Too few credits: TechnasError `insufficient_credits` (402), nothing is called nor charged.
     */
    async chat(request) {
      const body = chatBody(request, options.model);
      const d = await call("POST", "/v1/llm/chat/completions", { body, label: request.label });
      const choice = d?.choices?.[0];
      const usage = d?.usage ?? {};
      return {
        id: d?.id ?? null,
        model: d?.model ?? body.model ?? null,
        content: typeof choice?.message?.content === "string" ? choice.message.content : "",
        finishReason: choice?.finish_reason ?? null,
        usage: { promptTokens: count(usage.prompt_tokens), completionTokens: count(usage.completion_tokens),
          totalTokens: count(usage.total_tokens) },
        creditsCharged: count(d?.credits_charged),
        raw: d,
      };
    },

    /**
     * The answer piece by piece: `for await (const chunk of llm.stream(request))`. Checked now, called when
     * you start iterating. Credits are charged at the end: the LAST chunk has `usage` and `creditsCharged`.
     */
    stream(request) {
      const body = chatBody(request, options.model);
      return technasStream(body, request.label);
    },
  };
}
