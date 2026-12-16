// Ce que la commande dessine : les règles qui coupent la couleur (une par essai), les signes convenus avec la
// commande python, la conversation, les étapes, le clavier. Aucun terminal réel, aucun réseau.
import assert from "node:assert/strict";
import { test } from "node:test";

import * as tui from "../src/tui.js";
import { sink, typist } from "./helpers.mjs";

const tty = { isTTY: true };
const pipe = { isTTY: false };
const ESC = "\u001b";

// ---- Quand la couleur est écrite : une règle, un essai ---------------------------------------------

test("colour: written on a terminal", () => {
  assert.equal(tui.colorEnabled({ stream: tty, env: {}, platform: "darwin" }), true);
});

test("colour: never when the output is not a terminal (a pipe, a file, a program)", () => {
  assert.equal(tui.colorEnabled({ stream: pipe, env: {} }), false);
  assert.equal(tui.colorEnabled({ stream: undefined, env: {} }), false);
});

test("colour: NO_COLOR cuts it, whatever its value; an empty one does not", () => {
  assert.equal(tui.colorEnabled({ stream: tty, env: { NO_COLOR: "1" }, platform: "linux" }), false);
  assert.equal(tui.colorEnabled({ stream: tty, env: { NO_COLOR: "0" }, platform: "linux" }), false);
  assert.equal(tui.colorEnabled({ stream: tty, env: { NO_COLOR: "" }, platform: "linux" }), true);
});

test("colour: --no-color cuts it", () => {
  assert.equal(tui.colorEnabled({ stream: tty, env: {}, noColor: true, platform: "linux" }), false);
});

test("colour: TERM=dumb cuts it", () => {
  assert.equal(tui.colorEnabled({ stream: tty, env: { TERM: "dumb" }, platform: "linux" }), false);
});

test("colour: CI cuts it", () => {
  assert.equal(tui.colorEnabled({ stream: tty, env: { CI: "true" }, platform: "linux" }), false);
});

test("colour: never with --json, even forced", () => {
  assert.equal(tui.colorEnabled({ stream: tty, env: { FORCE_COLOR: "1" }, json: true, platform: "linux" }), false);
});

test("colour: FORCE_COLOR=1 forces it in a pipe, in CI and with TERM=dumb, but not against NO_COLOR or --no-color", () => {
  assert.equal(tui.colorEnabled({ stream: pipe, env: { FORCE_COLOR: "1" } }), true);
  assert.equal(tui.colorEnabled({ stream: pipe, env: { FORCE_COLOR: "1", CI: "true", TERM: "dumb" } }), true);
  assert.equal(tui.colorEnabled({ stream: pipe, env: { FORCE_COLOR: "0" } }), false);
  assert.equal(tui.colorEnabled({ stream: tty, env: { FORCE_COLOR: "1", NO_COLOR: "1" } }), false);
  assert.equal(tui.colorEnabled({ stream: tty, env: { FORCE_COLOR: "1" }, noColor: true }), false);
});

test("colour: TECHNAS_PLAIN=1 cuts colour, animation and the closing line, even forced", () => {
  const env = { TECHNAS_PLAIN: "1", FORCE_COLOR: "1" };
  assert.equal(tui.colorEnabled({ stream: tty, env, platform: "linux" }), false);
  assert.equal(tui.animationEnabled({ stream: tty, env, platform: "linux" }), false);
  assert.equal(tui.humorEnabled({ env }), false);
  assert.equal(tui.humorEnabled({ env: {} }), true);
  assert.equal(tui.humorEnabled({ env: {}, json: true }), false);
});

test("colour: on Windows only in a terminal that reads ANSI", () => {
  assert.equal(tui.colorEnabled({ stream: tty, env: {}, platform: "win32" }), false);
  assert.equal(tui.colorEnabled({ stream: tty, env: { WT_SESSION: "x" }, platform: "win32" }), true);
  assert.equal(tui.animationEnabled({ stream: tty, env: {}, platform: "win32" }), false);
});

test("animation: a real terminal only; forcing colours does not animate a pipe", () => {
  assert.equal(tui.animationEnabled({ stream: tty, env: {}, platform: "linux" }), true);
  assert.equal(tui.animationEnabled({ stream: tty, env: { NO_COLOR: "1" }, platform: "linux" }), true, "without colour a terminal is still a terminal");
  for (const [stream, env, json] of [[pipe, { FORCE_COLOR: "1" }, false], [tty, { CI: "1" }, false], [tty, { TERM: "dumb" }, false], [tty, {}, true]]) {
    assert.equal(tui.animationEnabled({ stream, env, json, platform: "linux" }), false);
  }
});

test("createTui: questions need a terminal on both sides", () => {
  const stdin = typist([]);
  assert.equal(tui.createTui({ stdout: tty, stderr: tty, stdin, env: {}, platform: "linux" }).interactive, true);
  assert.equal(tui.createTui({ stdout: pipe, stderr: tty, stdin, env: {}, platform: "linux" }).interactive, false);
  assert.equal(tui.createTui({ stdout: tty, stderr: tty, stdin: { isTTY: false }, env: {}, platform: "linux" }).interactive, false);
  assert.equal(tui.createTui({ stdout: tty, stderr: tty, stdin, env: {}, json: true, platform: "linux" }).interactive, false);
  const mixed = tui.createTui({ stdout: pipe, stderr: tty, env: {}, platform: "linux" });
  assert.deepEqual([mixed.paint.on, mixed.paintError.on], [false, true], "each stream decides for itself");
});

// ---- Les signes et les codes convenus ----------------------------------------------------------------

test("the conventions shared with the python command: signs, separator, spinner, bar, ANSI codes", () => {
  assert.deepEqual([tui.CHECK, tui.CROSS, tui.WARNING, tui.SEPARATOR, tui.SAYS, tui.FRAMES, tui.FULL, tui.EMPTY, tui.BAR_CELLS],
    ["✓", "✗", "!", " · ", "›", "⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏", "█", "░", 8]);
  assert.deepEqual({ ...tui.ANSI }, { green: 32, red: 31, yellow: 33, dim: 2, bold: 1, reset: 0 });
  const paint = tui.painter(true);
  assert.deepEqual([paint.green("a"), paint.red("a"), paint.yellow("a"), paint.dim("a"), paint.bold("a")],
    [32, 31, 33, 2, 1].map((code) => `${ESC}[${code}ma${ESC}[0m`));
  assert.equal(paint.green(""), "", "nothing to colour, nothing written");
  const plain = tui.painter(false);
  assert.deepEqual([plain.green("a"), plain.red("a"), plain.yellow("a"), plain.dim("a"), plain.bold("a")], ["a", "a", "a", "a", "a"]);
  assert.equal(tui.strip(`${paint.bold("Test")} ${paint.dim("›")} 42`), "Test › 42");
  assert.equal(tui.width(paint.green("✓ été")), 5);
});

test("state, duration, bar, outcome", () => {
  assert.equal(tui.state("ok", "v1", "470 ms"), "ok · v1 · 470 ms");
  assert.equal(tui.state("crash", "local", "", null, undefined), "crash · local");
  assert.deepEqual([tui.duration(470.4), tui.duration(999), tui.duration(3210)], ["470 ms", "999 ms", "3.2 s"]);
  assert.deepEqual([tui.bar(0, 10), tui.bar(1, 1000), tui.bar(5, 10), tui.bar(10, 10), tui.bar(99, 10)], ["░░░░░░░░", "█░░░░░░░", "████░░░░", "████████", "████████"]);
  const paint = tui.painter(true);
  assert.deepEqual([tui.outcome("ok", paint), tui.outcome("crash", paint), tui.outcome("timeout", paint), tui.outcome("unavailable", paint), tui.outcome("suspended", paint)],
    [paint.green("ok"), paint.red("crash"), paint.red("timeout"), paint.yellow("unavailable"), paint.yellow("suspended")]);
  assert.equal(tui.outcome(null), "-");
});

test("table, tree and box: the same lines with and without colour", () => {
  const rows = [["runtime", "node (bot.mjs)"], ["tools", "none"], ["a longer label", "x"]];
  assert.deepEqual(tui.table(rows.slice(0, 2)), ["  runtime   node (bot.mjs)", "  tools     none"]);
  assert.deepEqual(tui.table(rows), ["  runtime        node (bot.mjs)", "  tools          none", "  a longer label x"]);
  const files = [{ path: "technas.json" }, { path: "bot.mjs", note: "kept (already there)" }, { path: "boutique/livraison.mjs" }, { path: "boutique/data/villes.json" }, { path: "package.json" }];
  const drawn = ["essai/", "├─ technas.json", "├─ bot.mjs   kept (already there)", "├─ boutique/", "│  ├─ livraison.mjs", "│  └─ data/", "│     └─ villes.json", "└─ package.json"];
  assert.deepEqual(tui.tree("essai", files), drawn);
  assert.deepEqual(tui.tree("essai/", files, tui.painter(true)).map(tui.strip), drawn);
  assert.deepEqual(tui.box("Next", ["technas run .", "technas check ."]), ["Next", "│ technas run .", "│ technas check ."]);
  assert.deepEqual(tui.table(rows, tui.painter(true)).map(tui.strip), tui.table(rows));
});

// ---- Une conversation --------------------------------------------------------------------------------

test("a conversation: the person, each message of the bot, a link, choices, a hand-off, the memory", () => {
  assert.deepEqual(tui.asked({ type: "whatsapp.message", text: "livraison", name: "Test" }), ["Test › livraison"]);
  assert.deepEqual(tui.asked({ type: "whatsapp.message", text: "", choice: "oui" }), ["Test › [ oui ]"]);
  assert.deepEqual(tui.asked({ type: "whatsapp.message", text: "Oui, livrez-moi", choice: "oui", name: "Awa" }), ["Awa › Oui, livrez-moi  [ oui ]"]);
  assert.deepEqual(tui.asked({ type: "connector.tool", outil: "etat_commande", arguments: { numero: "42", colis: 3 } }), ["AI › etat_commande(numero=42, colis=3)"]);

  const answer = { actions: [{ type: "texte", texte: "Commande 42 : expédiée.\nElle arrive demain." },
    { type: "lien", texte: "Suivre ma commande", bouton: "Ouvrir", url: "https://example.com/c/42" },
    { type: "choix", texte: "On vous la livre ?", options: [{ id: "oui", titre: "Oui, livrez-moi" }, { id: "non", titre: "Non merci" }] }],
  etat: { step: "waiting_confirmation", order: "42", tries: 2 } };
  const drawn = ["Bot › Commande 42 : expédiée.", "      Elle arrive demain.", "Bot › Suivre ma commande", "      [Ouvrir] https://example.com/c/42",
    "Bot › On vous la livre ?", "      [ Oui, livrez-moi ]  [ Non merci ]", "memory · step=waiting_confirmation, order=42, tries=2"];
  assert.deepEqual(tui.answered(answer), drawn);
  const paint = tui.painter(true);
  assert.deepEqual(tui.answered(answer, paint).map(tui.strip), drawn, "the coloured answer is the plain one plus the sequences");
  assert.equal(tui.answered(answer, paint).at(-1), paint.dim(drawn.at(-1)), "the memory is one dim line");

  assert.deepEqual(tui.answered({ actions: [{ type: "humain", texte: "Je préviens l'équipe." }], etat: null }),
    ["Bot › Je préviens l'équipe.", "      handed over to a person of your team", "memory · forgotten"]);
  assert.deepEqual(tui.answered({ actions: [{ type: "texte", texte: "Bonjour" }] }), ["Bot › Bonjour"], "no memory said when the answer carries none");
  assert.deepEqual(tui.answered(null), []);
});

test("a conversation: the result of a tool as key: value, its links as buttons; an unknown shape stays JSON", () => {
  assert.deepEqual(tui.answered({ contenu: { numero: "42", etat: "expédiée", colis: 2, detail: { a: 1 } }, liens: [{ texte: "Suivre", bouton: "Ouvrir", url: "https://example.com/c/42" }] }),
    ["  numero: 42", "  etat: expédiée", "  colis: 2", '  detail: {"a":1}', "Bot › Suivre", "      [Ouvrir] https://example.com/c/42"]);
  assert.deepEqual(tui.answered({ contenu: "Deux lignes\nici" }), ["  Deux lignes", "  ici"]);
  assert.deepEqual(tui.answered({ contenu: ["a", { b: 1 }] }), ["  - a", '  - {"b":1}']);
  assert.deepEqual(tui.answered({ autre: 1 }), ["{", '  "autre": 1', "}"]);
  assert.deepEqual(tui.answered({ actions: [{ type: "video" }] }), JSON.stringify({ actions: [{ type: "video" }] }, null, 2).split("\n"));
  assert.equal(tui.link("Ouvrir", "https://example.com"), "[Ouvrir] https://example.com");
  assert.equal(tui.choices(["Oui", "Non"]), "[ Oui ]  [ Non ]");
  // 0.14.0: beyond 3 choices WhatsApp shows a list, and so does the terminal
  const liste = { actions: [{ type: "choix", texte: "Laquelle ?", options: [..."ABCD"].map((t, i) => ({ id: `c${i}`, titre: t })) }] };
  assert.deepEqual(tui.answered(liste).slice(0, 6), ["Bot › Laquelle ?", "      list:", "        1. A", "        2. B", "        3. C", "        4. D"]);
  assert.equal(tui.choices(["Oui", "Non"], tui.PLAIN, 1), "[ Oui ]  [▸Non ]");
});

// ---- Les étapes ---------------------------------------------------------------------------------------

test("steps outside a terminal: no control character, the lines are held until the command has worked", () => {
  const out = sink();
  let clock = 0;
  const steps = tui.progress({ stream: out, live: false, now: () => clock });
  let step = steps.start("Read the bot");
  clock = 212;
  step.done("suivi_commande");
  step = steps.start("Pack");
  step.done("12.3 KB", { timed: false });
  step = steps.start("Send");
  step.fail();
  assert.equal(out.text, "", "nothing yet: a command that fails writes its error and nothing else");
  steps.flush();
  assert.equal(out.text, "✓ Read the bot · suivi_commande · 212 ms\n✓ Pack · 12.3 KB\n");
  steps.flush();
  assert.equal(out.text.split("\n").length, 3, "written once");
});

test("steps on a terminal: a spinner turns, then the check and the duration; a failed step stays, in red", async () => {
  const out = sink();
  let clock = 0;
  const paint = tui.painter(true);
  const steps = tui.progress({ stream: out, live: true, paint, now: () => clock });
  let step = steps.start("Install the packages");
  step.note("dayjs");
  await new Promise((resolve) => { setTimeout(resolve, tui.FRAME_MS * 2 + 40); });
  clock = 3200;
  step.done("dayjs, zod");
  const frames = out.text.split("\r").filter((part) => part.includes("Install the packages"));
  assert.ok(frames.length >= 3, "drawn again while it runs");
  assert.ok(out.text.startsWith(`\r${ESC}[2K⠋ Install the packages`) && out.text.includes("⠙ Install the packages · ") && out.text.includes("dayjs"));
  assert.ok(out.text.endsWith(`\r${ESC}[2K${paint.green("✓")} Install the packages · dayjs, zod · ${paint.dim("3.2 s")}\n`));

  step = steps.start("Send");
  step.fail();
  assert.ok(out.text.endsWith(`${paint.red("✗")} Send · ${paint.dim("0 ms")}\n`));
  step = steps.start("Wait");
  steps.stop();
  assert.ok(out.text.endsWith(`\r${ESC}[2K`), "a spinner that is stopped erases its line");

  const quiet = sink();
  const silent = tui.progress({ stream: quiet, live: true, quiet: true });
  silent.start("Read the bot").done("x");
  silent.flush();
  assert.equal(quiet.text, "", "--json: no step at all");
});

// ---- Le clavier ---------------------------------------------------------------------------------------

test("the keyboard: characters, enter, backspace, arrows, Ctrl-C; other sequences are skipped", () => {
  assert.deepEqual(tui.readKeys("ab\r"), [{ text: "a" }, { text: "b" }, { name: "enter" }]);
  assert.deepEqual(tui.readKeys(`${ESC}[A${ESC}[B${ESC}[C${ESC}[D${ESC}OC`).map((key) => key.name), ["up", "down", "right", "left", "right"]);
  assert.deepEqual(tui.readKeys(`\u007f\t\u0003\u0004${ESC}[15~${ESC}[1;5Cé😀`), [{ name: "backspace" }, { name: "tab" }, { name: "ctrl-c" }, { name: "ctrl-d" }, { text: "é" }, { text: "😀" }]);
  assert.throws(() => tui.keyboard({ isTTY: false }), /terminal only/, "raw mode is never asked of something that is not a terminal");
});

test("the keyboard: raw mode while it listens, given back after; keys typed early are kept", async () => {
  const stdin = typist(["a", "b\r"]);
  const keys = tui.keyboard(stdin);
  assert.equal(stdin.raw, true);
  await new Promise((resolve) => { setTimeout(resolve, 20); });
  assert.deepEqual([await keys.next(), await keys.next(), await keys.next()], [{ text: "a" }, { text: "b" }, { name: "enter" }]);
  assert.deepEqual(await keys.next(), { name: "ctrl-d" }, "the end of the input leaves");
  keys.close();
  assert.equal(stdin.raw, false);
});

test("questions: a typed answer with its default and its check, a pick with the arrows, a line of a conversation", async () => {
  const out = sink();
  let keys = tui.keyboard(typist(["Mon Bot\r", "\r", "x\u007fstock\r"]));
  const check = (answer) => (/^[a-z_]+$/.test(answer) ? null : "lowercase letters");
  assert.equal(await tui.ask(keys, out, "Name of the bot", { fallback: "my_bot", check }), "my_bot", "refused once, then enter alone takes the default");
  assert.equal(await tui.ask(keys, out, "Name of the bot", { fallback: "my_bot", check }), "stock");
  assert.ok(out.text.includes("! lowercase letters") && out.text.includes("? Name of the bot (my_bot) ") && out.text.includes("✓ Name of the bot · my_bot\n") && out.text.includes("✓ Name of the bot · stock\n"));
  await assert.rejects(tui.ask(keys, out, "Name"), tui.Cancelled, "the end of the input cancels");
  keys.close();

  keys = tui.keyboard(typist([`${ESC}[C`, "\r", `${ESC}[C${ESC}[C${ESC}[D\r`, "2\r", "\u0003"]));
  assert.equal(await tui.pick(keys, out, "Language", ["node", "python"]), 1);
  assert.equal(await tui.pick(keys, out, "Model", ["simple", "complete", "other"]), 1, "right, right, left");
  assert.equal(await tui.pick(keys, out, "Model", ["simple", "complete"]), 1, "a digit picks");
  await assert.rejects(tui.pick(keys, out, "Model", ["simple", "complete"]), tui.Cancelled);
  assert.ok(out.text.includes("? Language  [▸node ]  [ python ]") && out.text.includes("? Language  [ node ]  [▸python ]") && out.text.includes("✓ Language · python\n"));
  keys.close();

  keys = tui.keyboard(typist(["\r", " 42 \r", "\t\r", `${ESC}[D\r`, "n\r", "\u0003"]));
  assert.deepEqual(await tui.line(keys, out, "Test", []), { text: "42" }, "enter alone sends nothing");
  assert.deepEqual(await tui.line(keys, out, "Test", ["Oui", "Non"]), { choice: 1 }, "tab moves to the second button");
  assert.deepEqual(await tui.line(keys, out, "Test", ["Oui", "Non"]), { choice: 1 }, "left from the first goes round");
  assert.deepEqual(await tui.line(keys, out, "Test", ["Oui", "Non"]), { text: "n" }, "writing answers instead of a button");
  assert.equal(await tui.line(keys, out, "Test", ["Oui", "Non"]), null, "Ctrl-C leaves");
  assert.ok(out.text.includes("Test › 42\n") && out.text.includes("Test › [ Non ]\n"));
  keys.close();
  assert.deepEqual(tui.margin(["memory · step=a", "log · x"]), ["  │ memory · step=a", "  │ log · x"]);
});
