import type { createTechnasPay } from "@technas/pay";

export * from "@technas/pay";

type Client = ReturnType<typeof createTechnasPay>;

export interface Pay {
  /** The whole thin @technas/pay client, for everything not grouped here. */
  client: Client;
  payments: {
    create: Client["askForPayment"];
    get: Client["getPayment"];
    getByReference: Client["getPaymentByReference"];
    cancel: Client["cancelPayment"];
    refund: Client["refund"];
    list: Client["listTransactions"];
  };
  refunds: { get: Client["getRefund"] };
  balance: { get: Client["getBalance"]; topUp: Client["topUpBalance"] };
  webhooks: { verify: Client["verifyWebhook"]; handle: Client["handleWebhook"] };
}

export declare function createPay(options?: { secret?: string; baseUrl?: string; fetch?: typeof fetch }): Pay;
