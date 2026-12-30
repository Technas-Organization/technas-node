// 0.42.0: connect an Instagram account or a Facebook page to a bot with a link.
import test from "node:test";
import assert from "node:assert/strict";
import { Bot, BotError, Channel, ChannelConnected, Reply, ReplyError } from "../src/bot.mjs";
import { ChannelLinkResult, TechnasError, channelConnectedEvent, createTechnasFunctions, parseChannelReturn, responseDefects } from "../src/functions.js";

const RETURN = "https://example.com/connected";
function client(answer, status = 200) {
  const seen = [];
  const functions = createTechnasFunctions({ secret: "tps_test_pk_demo12345678.whsec_demo", fetch: async (url, init) => {
    seen.push({ method: init.method, path: new URL(url).pathname, body: init.body === undefined ? undefined : JSON.parse(init.body) });
    return new Response(JSON.stringify(answer), { status, headers: { "content-type": "application/json" } });
  } });
  return { functions, seen };
}
const refused = (said) => (error) => error instanceof TechnasError && error.code === "invalid_request" && error.message.includes(said);

test("the link: what is sent, what comes back", async () => {
  const { functions, seen } = client({ url: "https://www.instagram.com/oauth/authorize?x", expires_in: 1800, channel: "instagram", function: "accueil" });
  const link = await functions.channels.link("accueil", Channel.INSTAGRAM, { returnUrl: RETURN, expiresIn: 600 });
  assert.deepEqual({ ...link }, { url: "https://www.instagram.com/oauth/authorize?x", expiresIn: 1800, channel: "instagram", function: "accueil" });
  assert.deepEqual(seen, [{ method: "POST", path: "/v1/functions/accueil/channels/instagram/link", body: { return_url: RETURN, expires_in: 600 } }]);
  await functions.channels.link("accueil", Channel.MESSENGER, { returnUrl: "http://localhost:3000/ok" });
  assert.deepEqual(seen[1].body, { return_url: "http://localhost:3000/ok" });
});

test("a wrong call is refused before leaving", async () => {
  const { functions, seen } = client({});
  for (const [channel, said] of [["call", "no account to connect"], ["telegram", "Channel.INSTAGRAM or Channel.MESSENGER"], [undefined, "Channel.INSTAGRAM"]]) {
    await assert.rejects(() => functions.channels.link("accueil", channel, { returnUrl: RETURN }), refused(said));
  }
  for (const returnUrl of [undefined, "", "http://example.com/a", "https://example.com/a?b=1", "https://example.com/a#b", "https://u:p@example.com/", "https://u@example.com/", "https://exa mple.com", "/connected", "javascript:alert(1)"]) {
    await assert.rejects(() => functions.channels.link("accueil", "instagram", { returnUrl }), refused("returnUrl"), String(returnUrl));
  }
  for (const expiresIn of [299, 86_401, 600.5, "600", null]) {
    await assert.rejects(() => functions.channels.link("accueil", "instagram", { returnUrl: RETURN, expiresIn }), refused("expiresIn"));
  }
  assert.equal(seen.length, 0);
});

test("the refusals of Technas say what to do", async () => {
  for (const [code, said] of [["return_url_not_allowed", "Technas Console"], ["channel_link_unavailable", "account by account"]]) {
    const { functions } = client({ error: { code, message: "x" }, code, message: "x" }, code === "channel_link_unavailable" ? 503 : 422);
    await assert.rejects(() => functions.channels.link("accueil", "instagram", { returnUrl: RETURN }), (error) => error.code === code && error.message.includes(said));
  }
});

test("the accounts connected", async () => {
  const { functions, seen } = client({ accounts: [{ channel: "instagram", account: "1784", name: "salon.awa", function: "accueil", open: true, connected_at: 1766500000, quiet_after_team_reply_min: 30 },
    { channel: "messenger", account: "100", name: "", function: "accueil" }, null] });
  assert.deepEqual((await functions.channels.list("accueil")).map((x) => ({ ...x })), [
    { channel: "instagram", account: "1784", name: "salon.awa", function: "accueil", open: true, connectedAt: 1766500000, quietAfterTeamReplyMin: 30 },
    { channel: "messenger", account: "100", name: null, function: "accueil", open: false, connectedAt: null, quietAfterTeamReplyMin: null }]);
  assert.equal(seen[0].path, "/v1/functions/accueil/channels");
});

test("what the return page received", () => {
  const expected = { channel: "instagram", result: ChannelLinkResult.CHOOSE_ONE_PAGE };
  const query = "channel=instagram&result=choose_one_page";
  for (const given of [`${RETURN}?${query}`, `/connected?${query}#x`, `?${query}`, query, new URL(`${RETURN}?${query}`), new URLSearchParams(query), { channel: "instagram", result: ["choose_one_page"] }]) {
    assert.deepEqual({ ...parseChannelReturn(given) }, expected);
  }
  for (const [given, said] of [[RETURN, "channel=nothing"], ["channel=telegram&result=connected", "channel="], ["channel=instagram&result=ok", "result="], ["channel=instagram", "result=nothing"], [42, "takes the address"]]) {
    assert.throws(() => parseChannelReturn(given), refused(said));
  }
});

test("the bot hears it, and answers nobody", async () => {
  const bot = new Bot("accueil", { channels: [Channel.WHATSAPP, Channel.INSTAGRAM] });
  bot.onMessage(() => Reply.text("ok"));
  bot.onChannelConnected((connected, ctx) => { ctx.log(`${connected.channel} ${connected.accountName}`); ctx.state.vu = connected.accountId; });
  assert.deepEqual(bot.manifest().evenements, ["whatsapp.message", "instagram.message", "channel.connected"]);
  const seen = await bot.testChannelConnected();
  assert.ok(seen.connected instanceof ChannelConnected);
  assert.deepEqual([seen.logs, seen.wire], [["instagram salon.awa"], { etat: { vu: "17841400000000001" } }]);
  assert.deepEqual(await bot.handle(channelConnectedEvent("instagram"), {}), { etat: { vu: "17841400000000001" } });
  await assert.rejects(() => bot.testChannelConnected(Channel.MESSENGER), (error) => error instanceof BotError && error.message.includes("Channel.MESSENGER"));
  await assert.rejects(() => bot.testChannelConnected(Channel.TELEGRAM), BotError);
  assert.throws(() => bot.onChannelConnected(() => {}), /already set/);
  const talker = new Bot("accueil", { channels: [Channel.INSTAGRAM] });
  talker.onMessage(() => "ok").onChannelConnected(() => Reply.text("Bonjour"));
  await assert.rejects(() => talker.testChannelConnected(), (error) => error instanceof ReplyError && error.message.includes("nobody wrote"));
  const alone = new Bot("accueil", { channels: [Channel.TELEGRAM] });
  alone.onMessage(() => "ok").onChannelConnected(() => {});
  assert.throws(() => alone.manifest(), /none of Channel.WHATSAPP, Channel.INSTAGRAM and Channel.MESSENGER/);
});

test("the answer to channel.connected is the memory or nothing", () => {
  assert.deepEqual([responseDefects("channel.connected", {}), responseDefects("channel.connected", { etat: {} })], [[], []]);
  assert.equal(responseDefects("channel.connected", { actions: [] }).length, 1);
});

test("one person of another channel: handBack and profiles take the id", async () => {
  const { functions, seen } = client({ returned: true, profile: {} });
  assert.equal(await functions.handBack("instagram-17841400000000000"), true);
  await functions.profiles.get("accueil", "telegram-5550001234");
  assert.equal(await functions.handBack("tc-0b6e4f1a-2c3d-4e5f-8a9b-0c1d2e3f4a5b"), true);
  await functions.profiles.get("accueil", "tc-0b6e4f1a-2c3d-4e5f-8a9b-0c1d2e3f4a5b");
  assert.deepEqual(seen.map((x) => x.path), ["/v1/handoffs/instagram-17841400000000000", "/v1/functions/accueil/profiles/telegram-5550001234",
    "/v1/handoffs/tc-0b6e4f1a-2c3d-4e5f-8a9b-0c1d2e3f4a5b", "/v1/functions/accueil/profiles/tc-0b6e4f1a-2c3d-4e5f-8a9b-0c1d2e3f4a5b"]);
  for (const wrong of ["technas_chat-17841400000000000", "tc-17841400000000000", "tc-0b6e4f1a-2c3d-4e5f-8a9b-0c1d2e3f4a5b/x", "tc-0b6e4f1a2c3d4e5f8a9b0c1d2e3f4a5b", "tc-"]) {
    await assert.rejects(() => functions.handBack(wrong), TechnasError, wrong);
    await assert.rejects(() => functions.profiles.get("accueil", wrong), TechnasError, wrong);
  }
  await assert.rejects(() => functions.handBack("signal-17841400000000000"), TechnasError);
  await assert.rejects(() => functions.handBack("instagram-12/../x"), TechnasError);
});

test("the command line: connect, list, and what is refused before any call", async () => {
  const { main } = await import("../src/cli.js").then((m) => ({ main: m.main ?? m.default }));
  const run = async (argv, answer = {}) => {
    const [out, err, seen] = [[], [], []];
    const functions = createTechnasFunctions({ secret: "tps_test_pk_demo12345678.whsec_demo",
      fetch: async (url, init) => { seen.push([init.method, new URL(url).pathname, init.body && JSON.parse(init.body)]); return new Response(JSON.stringify(answer), { status: 200 }); } });
    const code = await main(argv, { functions, env: { NO_COLOR: "1" }, stdout: { write: (x) => out.push(x) }, stderr: { write: (x) => err.push(x) } });
    return { code, out: out.join(""), err: err.join(""), seen };
  };
  let r = await run(["channels", "connect", "accueil", "instagram", "--return-url", RETURN], { url: "https://meta.example/x", expires_in: 1800, channel: "instagram", function: "accueil" });
  assert.deepEqual([r.code, r.seen], [0, [["POST", "/v1/functions/accueil/channels/instagram/link", { return_url: RETURN }]]], r.err);
  assert.ok(r.out.includes("https://meta.example/x") && r.out.includes("choose_one_page"), r.out);
  r = await run(["channels", "list", "accueil"], { accounts: [{ channel: "messenger", account: "100", name: "Salon Awa", open: false }] });
  assert.ok(r.code === 0 && r.out.includes("Salon Awa (100)  not open"), r.out + r.err);
  for (const [argv, said] of [[["channels"], "a command is missing"], [["channels", "connect", "accueil"], "instagram, messenger or whatsapp"], [["channels", "connect", "accueil", "instagram"], "--return-url is missing"],
    [["channels", "connect", "accueil", "telegram", "--return-url", RETURN], "instagram, messenger or whatsapp"], [["invoke", "accueil", "--channel-connected", "instagram"], "played here only"]]) {
    r = await run(argv);
    assert.ok(r.code === 2 && r.err.includes(said) && !r.seen.length, `${argv.join(" ")}: ${r.err}`);
  }
});

test("a WhatsApp number of the customer is connected like the others (0.78.0)", async () => {
  const { functions, seen } = client({ url: "https://x.example/l", expires_in: 1800, channel: "whatsapp", function: "accueil" });
  await functions.channels.link("accueil", Channel.WHATSAPP, { returnUrl: RETURN });
  assert.equal(seen[0].path, "/v1/functions/accueil/channels/whatsapp/link");
  assert.deepEqual({ ...parseChannelReturn("channel=whatsapp&result=already_has_number") },
    { channel: Channel.WHATSAPP, result: ChannelLinkResult.ALREADY_HAS_NUMBER });
  const bot = new Bot("accueil");
  bot.onMessage(() => "ok").onChannelConnected((connected, ctx) => { ctx.log(`${connected.channel} ${connected.accountId}`); });
  assert.deepEqual(bot.manifest().evenements, ["whatsapp.message", "channel.connected"]);
  assert.deepEqual((await bot.testChannelConnected(Channel.WHATSAPP, { accountId: "555000111222333" })).logs, ["whatsapp 555000111222333"]);
});
