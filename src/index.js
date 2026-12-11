// Technas: every Technas product behind one client and one secret.
//
//   import { createTechnas } from "technas";
//   const t = createTechnas();                              // reads TECHNAS_SECRET
//   await t.pay.payments.create({ amount: 5000, reference: "order-42", customer, returnUrl });
//   await t.accounts.users.resolve({ phone: "+22890123456", proof: "verified" });
//   await t.whatsapp.flows.put(phoneNumberId, flow);
//   const { content } = await t.llm.chat({ model, messages: [{ role: "user", content: "Bonjour" }] });
//
// The FULL package: it depends on the thin ones (@technas/pay, @technas/accounts) and adds only
// this entry point. Want one product in your bundle? Import "technas/pay", "technas/accounts" or
// "technas/whatsapp" or "technas/llm".
import { createTechnasAccounts } from "@technas/accounts";

import { createPay } from "./pay.js";
import { resolveSecret } from "./secret.js";
import { createTechnasLlm } from "./llm.js";
import { createTechnasWhatsApp } from "./whatsapp.js";

export const VERSION = "0.1.0";

/** @param {{ secret?: string, baseUrl?: string, fetch?: typeof fetch }} [options] */
export function createTechnas(options = {}) {
  let pay;
  let accounts;
  let whatsapp;
  let llm;
  // Each product is created the first time you touch it, with the same secret.
  const shared = () => ({ ...options, secret: resolveSecret(options.secret) });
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
    get llm() {
      return (llm ??= createTechnasLlm(shared()));
    },
  };
}
