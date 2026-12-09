// Technas: every Technas product behind one client and one secret.
//
//   import { createTechnas } from "technas";
//   const t = createTechnas();                              // reads TECHNAS_SECRET
//   await t.pay.payments.create({ amount: 5000, reference: "order-42", customer, returnUrl });
//   await t.accounts.users.resolve({ phone: "+22890123456", proof: "verified" });
//
//   await t.beautygo.site({ key }).site();                  // BeautyGo: see technas/beautygo
//
// The FULL package: it depends on the thin ones (@technas/pay, @technas/accounts, @beautygo/site) and adds
// this entry point, plus the BeautyGo white-label client (src/beautygo.js). Want one product in your bundle? Import "technas/pay" or "technas/accounts".
import { createTechnasAccounts } from "@technas/accounts";

import { createBeautygo } from "./beautygo.js";
import { createPay } from "./pay.js";
import { resolveSecret } from "./secret.js";

export const VERSION = "0.2.0";

/** @param {{ secret?: string, baseUrl?: string, fetch?: typeof fetch }} [options] */
export function createTechnas(options = {}) {
  let pay;
  let accounts;
  let beautygo;
  // Each product is created the first time you touch it, with the same secret.
  const shared = () => ({ ...options, secret: resolveSecret(options.secret) });
  return {
    get pay() {
      return (pay ??= createPay(shared()));
    },
    get accounts() {
      return (accounts ??= createTechnasAccounts(shared()));
    },
    get beautygo() {
      return (beautygo ??= createBeautygo(shared()));
    },
  };
}
