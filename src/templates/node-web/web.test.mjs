// The tests of the app, on this machine: no network, no key, nothing sent.   node --test
import assert from "node:assert/strict";
import { test } from "node:test";

import { Method, Status } from "technas/web";

import { Path, app } from "./web.mjs";

const BOOKING = { service: "vidange", day: "2026-12-20", phone: "+22890000001" };

test("the list of prices", async () => {
  const answer = await app.testRequest(Method.Get, Path.Prices);
  assert.equal(answer.status, Status.Ok);
  assert.deepEqual(answer.value.map((one) => one.code), ["vidange", "pneus"]);
});

test("one price, by the parameter of the path", async () => {
  const answer = await app.testRequest(Method.Get, "/api/tarifs/vidange");
  assert.equal(answer.value.price, 15000);
});

test("a service that does not exist is a 404, said as JSON", async () => {
  const answer = await app.testRequest(Method.Get, "/api/tarifs/peinture");
  assert.equal(answer.status, Status.NotFound);
  assert.deepEqual(answer.value, { error: "not_found", message: "unknown service" });
});

test("a booking is created", async () => {
  const lines = [];
  const answer = await app.testRequest(Method.Post, Path.Bookings, { body: BOOKING, id: "r-1", log: (...values) => lines.push(values.join(" ")) });
  assert.equal(answer.status, Status.Created);
  assert.deepEqual(answer.value, { number: "r-1", service: "vidange", day: "2026-12-20" });
  assert.deepEqual(lines, ["booking vidange 2026-12-20"]);              // what `technas logs` would show
});

test("a body that does not fit is refused before the code runs", async () => {
  const { phone, ...missing } = BOOKING;
  const answer = await app.testRequest(Method.Post, Path.Bookings, { body: { ...missing, day: 20, colour: "red" } });
  assert.equal(answer.status, Status.Unprocessable);
  assert.equal(answer.value.error, "unprocessable");
  assert.deepEqual(answer.value.fields, ["day", "phone", "colour"]);     // wrong type, missing, not expected
});
