// `technas/pay`: the payment client of @technas/pay, grouped by resource.
// Nothing is reimplemented: `payments.create` IS `askForPayment`, and the whole thin client stays
// reachable as `.client`.
import { createTechnasPay } from "@technas/pay";

import { resolveSecret } from "./secret.js";

export * from "@technas/pay";

/** @param {{ secret?: string, baseUrl?: string, fetch?: typeof fetch }} [options] */
export function createPay(options = {}) {
  const client = createTechnasPay({ ...options, secret: resolveSecret(options.secret) ?? "" });
  return {
    client,
    payments: {
      create: (input) => client.askForPayment(input),
      get: (id) => client.getPayment(id),
      getByReference: (reference) => client.getPaymentByReference(reference),
      cancel: (id) => client.cancelPayment(id),
      refund: (id, input) => client.refund(id, input),
      list: (input) => client.listTransactions(input),
    },
    refunds: { get: (id) => client.getRefund(id) },
    balance: { get: () => client.getBalance(), topUp: (input) => client.topUpBalance(input) },
    webhooks: {
      verify: (rawBody, signatureHeader) => client.verifyWebhook(rawBody, signatureHeader),
      handle: (rawBody, signatureHeader, handlers) => client.handleWebhook(rawBody, signatureHeader, handlers),
    },
  };
}
