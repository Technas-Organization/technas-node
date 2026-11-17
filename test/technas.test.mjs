// One secret, two products, each speaking to its own routes.
import assert from "node:assert/strict";
import { test } from "node:test";

import { createTechnas } from "../src/index.js";
import { createTechnasAccounts } from "../src/accounts.js";
import { createPay } from "../src/pay.js";

const SECRET = "tps_test_pk_demo12345678.whsec_demo";
const UID = "7d3f2a10-1111-4222-8333-444455556666";

function server(seen) {
  return async (url, init) => {
    const path = new URL(url).pathname;
    seen.push({ path, auth: init.headers.Authorization });
    if (path === "/v1/payments") {
      const body = JSON.parse(init.body);
      return new Response(JSON.stringify({ id: "9c1f0a10-2222-4333-8444-555566667777", status: "pending", reference: body.reference,
        amount: body.amount, currency: "XOF", mode: "test", checkout_url: "https://pay-api.technas.fr/test-checkout/x" }), { status: 200 });
    }
    if (path === "/v1/accounts/users/resolve") {
      return new Response(JSON.stringify({ id: UID, created: true, phone: "+22890000002", phone_verified: true, email: null, email_verified: false }), { status: 200 });
    }
    return new Response(JSON.stringify({ code: "not_found", message: "Not found" }), { status: 404 });
  };
}

test("pay and accounts share the secret and speak to their own routes", async () => {
  const seen = [];
  const t = createTechnas({ secret: SECRET, fetch: server(seen) });
  const payment = await t.pay.payments.create({ amount: 5000, reference: "order-42", currency: "XOF",
    customer: { email: "awa@example.com", name: "Awa Mensah" }, returnUrl: "https://shop.example/thanks" });
  const user = await t.accounts.users.resolve({ phone: "+22890000002", proof: "verified" });
  assert.equal(payment.reference, "order-42");
  assert.equal(user.id, UID);
  assert.deepEqual(seen.map((r) => r.path), ["/v1/payments", "/v1/accounts/users/resolve"]);
  assert.deepEqual([...new Set(seen.map((r) => r.auth))], ["Bearer pk_demo12345678"]);
  assert.equal(t.pay, t.pay, "a product is created once");
  assert.equal(t.accounts.testMode, true);
});

test("the secret comes from TECHNAS_SECRET", async () => {
  const before = process.env.TECHNAS_SECRET;
  process.env.TECHNAS_SECRET = SECRET;
  try {
    const seen = [];
    const t = createTechnas({ fetch: server(seen) });
    await t.accounts.users.resolve({ phone: "+22890000002", proof: "verified" });
    assert.equal(seen[0].auth, "Bearer pk_demo12345678");
  } finally {
    before === undefined ? delete process.env.TECHNAS_SECRET : (process.env.TECHNAS_SECRET = before);
  }
});

test("the thin entry points work on their own", async () => {
  const seen = [];
  const pay = createPay({ secret: SECRET, fetch: server(seen) });
  const accounts = createTechnasAccounts({ secret: SECRET, fetch: server(seen) });
  assert.equal(typeof pay.client.askForPayment, "function");
  assert.equal((await accounts.users.resolve({ phone: "+22890000002", proof: "verified" })).created, true);
});
