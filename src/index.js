// Technas: every Technas product behind one client and one secret.
//
//   import { createTechnas } from "technas";
//   const t = createTechnas();                              // reads TECHNAS_SECRET
//   await t.pay.payments.create({ amount: new Money(5000, Currency.XOF), reference: "order-42", customer, returnUrl });
//   await t.accounts.users.resolve({ phone: "+22890123456", proof: "verified" });
//   await t.whatsapp.flows.put(phoneNumberId, flow);
//   await t.functions.deploy("./my_bot");                   // your own code behind the bot, hosted by Technas
//   const { content } = await t.llm.chat({ model, messages: [{ role: "user", content: "Bonjour" }] });
//   const { text } = await t.speech.transcribe({ audio, language: "fr" });
//   const v = await t.identity.start({ person: "user-42", declaredName: "Awa Mensah" });   // the name on an ID document
//   const link = await t.social.account("user-42").connect({ returnUrl });                 // their Instagram, once they agree
//   const { numbers } = await t.phone.numbers.list();                                      // the real phone numbers your bot answers calls on
//
// The FULL package: it depends on the thin ones (@technas/pay, @technas/accounts) and adds only
// this entry point. Want one product in your bundle? Import "technas/pay", "technas/accounts" or
// "technas/whatsapp", "technas/functions", "technas/llm", "technas/speech", "technas/images", "technas/identity", "technas/social" or "technas/phone". The code of a hosted bot
// is written with "technas/bot" (Bot, Reply, t…): one file, which travels with the code you deploy.
// A hosted web app (a request comes in, JSON goes out) is written with "technas/web" (App, Json, Request…).
import { createTechnasAccounts } from "@technas/accounts";

import { createPay } from "./pay.js";
import { resolveSecret } from "./secret.js";
import { createTechnasLlm } from "./llm.js";
import { createTechnasSpeech } from "./speech.js";
import { createTechnasImages } from "./images.js";
import { createTechnasIdentity } from "./identity.js";
import { createTechnasSocial } from "./social.js";
import { createTechnasFunctions } from "./functions.js";
import { createTechnasWhatsApp } from "./whatsapp.js";
import { createTechnasPhone } from "./phone.js";

export const VERSION = "0.67.0";
export { AudioFormat, ErrorCode, FinishReason, ImageProvider, Model, ResponseFormat, Role, Voice } from "./names.js";
export { Limit, LimitReached, Period } from "./limits.js";

/**
 * @param {{ secret?: string, baseUrl?: string, fetch?: typeof fetch, WebSocket?: any, model?: string }} [options]
 *   model: the `Model` of every `t.llm.chat` and `t.llm.stream` that names none. Left out: `Model.FAST`
 */
export function createTechnas(options = {}) {
  let pay;
  let accounts;
  let whatsapp;
  let functions;
  let llm;
  let speech;
  let images;
  let identity;
  let social;
  let phone;
  // Each product is created the first time you touch it, with the same secret.
  const { model, ...common } = options;
  const shared = () => ({ ...common, secret: resolveSecret(options.secret) });
  return {
    get pay() {
      return (pay ??= createPay(shared()));
    },
    get accounts() {
      return (accounts ??= createTechnasAccounts(shared()));
    },
    get whatsapp() {
      return (whatsapp ??= createTechnasWhatsApp(shared()));
    },
    get functions() {
      return (functions ??= createTechnasFunctions(shared()));
    },
    get llm() {
      return (llm ??= createTechnasLlm({ ...shared(), model }));
    },
    get speech() {
      return (speech ??= createTechnasSpeech(shared()));
    },
    get images() {
      return (images ??= createTechnasImages(shared()));
    },
    get identity() {
      return (identity ??= createTechnasIdentity(shared()));
    },
    get social() {
      return (social ??= createTechnasSocial(shared()));
    },
    get phone() {
      return (phone ??= createTechnasPhone(shared()));
    },
  };
}
