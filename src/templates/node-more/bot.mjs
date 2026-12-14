// A complete WhatsApp bot hosted by Technas: one example of every case. Keep what you need.
//
//   node --test                               its tests (bot.test.mjs), on this machine
//   technas run . --message "livraison"       play one message; the memory is kept between two runs
//   technas run . --choice oui                play a button
//   technas run . --tool etat_commande --arg numero=42 --secret CLE_API=test
//   technas run . --message "payer"           uses ctx.technas with the TECHNAS_SECRET of this machine (a tps_test_ one)
//   technas run . --call-start                a voice call: the greeting
//   technas run . --call-speech "Où est la commande 42 ?"          one turn of the call
//   technas run . --call-end --reason silence                     the call is over
//   technas run . --before-reply "horaires"   around the Technas AI: before it answers
//   technas run . --tool-call frais_livraison --arg colis=12      the AI is about to call a tool
//   technas run . --after-reply "Elle part demain." --message "Où est ma commande ?"
//   technas run . --unknown "Vous livrez sur Mars ?"              the AI does not answer
//   technas check .                           everything deploy checks, nothing sent
//   technas deploy .                          put it in service
//   technas guide                             every class, command, limit and error
import { Bot, MissingSecret, Reply, Say, ToolResult, t } from "technas/bot";

export const bot = new Bot("__NAME__", {
  fallback: "Un conseiller vous répond dans un instant.",   // sent if this code crashes or is too slow
  timeout: 5,                                               // seconds for one run: 1 to 30; 6 at most with tools, calls or the AI steps
  timezone: "Africa/Lome",                                  // what ctx.now() reads in
  language: "fr",
  network: ["api.example.com"],                             // the hosts this code calls
  sdk: true,                                                // the Technas SDK travels with the code: ctx.technas
});

const OPENS = 8;
const CLOSES = 18;

// ---- A person wrote ---------------------------------------------------------------------------------
// Return a Reply, or a string (the same as Reply.text). Throwing sends the fallback.

bot.onMessage(async (message, ctx) => {
  const text = message.text.trim();
  const word = text.toLowerCase();
  ctx.log("message from", message.sender, text);            // a line in `technas logs`. Never log a secret.

  // A conversation in two turns. First turn below ("livraison"): the bot asks and REMEMBERS where it is.
  // Second turn here: the next message of the same person finds ctx.state as it was left.
  if (ctx.state.step === "waiting_number") {
    if (!/^\d+$/.test(text)) return "Je n'ai pas reconnu ce numéro. Écrivez seulement les chiffres de la commande.";
    ctx.state = { step: "waiting_confirmation", order: text };
    // Buttons: 1 to 3 choices, always the last action. The pick reaches bot.onChoice below.
    return Reply.choices(`On vous livre la commande ${text} ?`, { oui: "Oui, livrez-moi", non: "Non merci" });
  }

  // One text.
  if (["bonjour", "salut", "hello"].includes(word)) {
    return `Bonjour ${message.name} ! Écrivez votre numéro de commande, « livraison », « horaires », « payer » ou « conseiller ».`;
  }

  // First turn of the conversation: ask, and remember the step.
  if (word === "livraison") {
    ctx.state.step = "waiting_number";
    return Reply.text("Quel est le numéro de la commande à livrer ?");
  }

  // The local time of the conversation (the clock of the server is universal time).
  if (word === "horaires") {
    const now = ctx.now();                                  // .hour, .minute, .weekday (1 Monday to 7 Sunday), .format()
    const open = now.weekday <= 6 && now.hour >= OPENS && now.hour < CLOSES;
    return Reply.text(`Il est ${now.format({ timeStyle: "short" })}. La boutique est ${open ? "ouverte" : "fermée"}.`)
      .text(`Nous ouvrons du lundi au samedi, de ${OPENS} h à ${CLOSES} h.`);   // several messages: chain .text
  }

  // Hand the conversation to a person of your team. Ends the reply.
  if (word === "conseiller") return Reply.handoff("Je préviens l'équipe : un conseiller vous répond ici.");

  try {
    // The Technas SDK inside the bot: ctx.technas is the client of createTechnas(), already connected
    // (the bot is built with sdk: true; `technas deploy` stores the key). Here, a payment link…
    if (word === "payer") {
      const payment = await ctx.technas.pay.payments.create({
        amount: 5000,                                       // 5 000 FCFA
        reference: `commande-${message.sender}-${ctx.now().isoDate}`,
        customer: { email: "client@example.com", name: message.name || "Client", phone: `+${message.sender}` },
        returnUrl: "https://example.com/merci",
      });
      return Reply.text("Votre commande : 5 000 FCFA.").link("Régler en ligne", { button: "Payer", url: payment.checkoutUrl });
    }

    // … and an answer written by the Technas AI (paid with your AI credits, like any call of your account).
    if (word.startsWith("question ")) {
      const { content } = await ctx.technas.llm.chat({ messages: [
        { role: "system", content: "Tu réponds en une phrase, en français, aux questions sur une boutique en ligne." },
        { role: "user", content: text.slice("question ".length) },
      ] });
      return content;
    }

    // An order number: read it at your own API, with a secret, in the time that is left.
    if (/^\d+$/.test(text)) {
      const order = await fetchOrder(text, ctx);
      return Reply.text(`Commande ${order.numero} : ${order.etat}.`)
        .link("Suivre ma commande", { button: "Ouvrir", url: order.url });   // 2 links at most, https only
    }
  } catch (error) {
    // An error you catch lets YOU choose what the person reads, instead of the fallback.
    if (error instanceof MissingSecret) ctx.log("a secret is missing, run:", error.command);
    else ctx.log("a call failed:", error.message);
    return Reply.text("Je n'y arrive pas pour le moment.").handoff("Un conseiller prend le relais.");
  }

  return "Écrivez votre numéro de commande, « livraison », « horaires », « payer » ou « conseiller ».";
});

// ---- The person picked a button ---------------------------------------------------------------------
// One handler per choice: no `if` on message.choice. A choice without a handler reaches onMessage.

bot.onChoice("oui", (message, ctx) => {
  const { order } = ctx.state;
  ctx.clearState();                                         // the conversation is over: forget it
  return order ? `C'est noté : la commande ${order} part en livraison.` : "Quelle commande ? Écrivez « livraison ».";
});

bot.onChoice("non", (message, ctx) => {
  ctx.clearState();
  return "Très bien, la commande vous attend en boutique.";
});

// ---- Tools the AI of a flow may call ----------------------------------------------------------------
// The arguments arrive checked and typed. Return a text, an object, a list, or a ToolResult.

bot.tool("etat_commande", {
  description: "L'état d'une commande, par son numéro. À appeler dès qu'une personne demande où en est sa commande.",
  params: {
    numero: t.string("Le numéro de la commande, en chiffres"),
    detail: t.enum(["court", "complet"], "Le niveau de détail attendu").default("court"),   // one text among these
  },
}, async ({ numero, detail }, ctx) => {
  try {
    const order = await fetchOrder(numero, ctx);
    const content = detail === "complet" ? order : { numero: order.numero, etat: order.etat };
    // A ToolResult adds links, sent to the person as buttons under the AI's answer.
    return new ToolResult(content).link("Suivre ma commande", { button: "Ouvrir", url: order.url });
  } catch (error) {
    ctx.log("order lookup failed:", error.message);
    return { erreur: "La commande est illisible pour le moment : proposer un conseiller." };
  }
});

bot.tool("frais_livraison", {
  description: "Les frais de livraison vers une ville, en francs CFA.",
  params: {
    ville: t.string("La ville de livraison"),
    express: t.boolean("Livraison dans la journée").optional(),     // may be left out: undefined
    colis: t.integer("Le nombre de colis").default(1),              // may be left out: 1
  },
}, ({ ville, express, colis }) => ({ ville, frais: (express ? 2000 : 1000) * colis, devise: "XOF" }));

// ---- A voice call -----------------------------------------------------------------------------------
// A person calls the number. The voice says what you return, turn by turn. Voice calls are opened
// account by account by Technas; until then, play them here with `technas run . --call-speech "..."`.
// The voice is a model: it says your sentence, and may rephrase a word.

// The greeting: one sentence, 3 to 400 characters. Without this handler, the greeting of Technas.
bot.onCallStart((call, ctx) => new Say("Bonjour, ici la boutique. Dites-moi le numéro de votre commande."));

// Each turn: what the caller said is turn.text. Return a Say (or a string) on EVERY path: never silence.
bot.onCallSpeech((turn, ctx) => {
  const said = turn.text.toLowerCase();
  ctx.log("call", turn.id, "turn", turn.turn, "after", turn.elapsed, "s");

  // Hand over: the voice says the sentence, the call ends, your team is told. No transfer to a phone.
  if (said.includes("conseiller")) return new Say("Je préviens l'équipe, on vous rappelle très vite.").handoff();

  // Hang up: the voice says the sentence, then ends the call.
  if (said.includes("au revoir")) return new Say("Merci de votre appel, à bientôt.").hangup();

  const number = said.match(/\d+/)?.[0];
  if (number) {
    ctx.state.order = number;                               // the SAME memory as the written messages of this person
    // Say it, and send it: .text and .link go to the caller on WhatsApp during the call (3 at most).
    return new Say(`La commande ${number} est en préparation. Je vous envoie le suivi sur WhatsApp.`)
      .text(`Le suivi de la commande ${number} :`)
      .link("Suivre ma commande", { button: "Ouvrir", url: `https://example.com/c/${number}` });
  }

  return "Je n'ai pas compris. Dites le numéro de votre commande, ou demandez un conseiller.";   // a string is a Say
});

// The call is over. call.reason: "hangup", "silence", "bot", "handoff", "limit" or "error".
// Silence is not an event during the call: a long silence ends it, and arrives here.
// Return up to 3 texts and links, sent on WhatsApp after the call. Return nothing to send nothing.
bot.onCallEnd((call, ctx) => {
  if (call.reason === "silence") return "Nous ne vous avons pas entendu. Écrivez-nous ici, nous vous répondons.";
  if (call.reason === "handoff") return undefined;         // the team already knows
  const order = ctx.state.order ? ` Votre commande ${ctx.state.order} est suivie ici.` : "";
  return Reply.text(`Merci pour votre appel (${call.duration} s).${order}`);
});

// ---- Around the Technas AI --------------------------------------------------------------------------
// In a flow step that uses aiWithFunctions(bot), the Technas AI answers and this code steps in.

// Your instructions, ADDED after the rules of Technas. They never replace them: the rules of Technas
// are not shown and cannot be changed. Once, 2,000 characters at most.
bot.instructions("Vouvoie toujours. Réponds en deux phrases au plus. Ne parle jamais de la concurrence.");

// Before the AI answers. Return a Reply: the bot answers, the AI is not called, no AI credit is spent.
// Return nothing: the AI answers.
bot.beforeReply((message, ctx) => {
  if (message.text.trim().toLowerCase() === "horaires") return Reply.text(`Nous ouvrons du lundi au samedi, de ${OPENS} h à ${CLOSES} h.`);
  return undefined;
});

// The AI is about to call a tool (one of this bot, or of a Technas connector). You decide.
// When this code crashes or is too slow, the tool is NOT called.
bot.onToolCall((call, ctx) => {
  if (call.tool === "frais_livraison" && call.arguments.colis > 10) {
    return call.deny("Au-delà de 10 colis, un conseiller établit le devis.");   // the AI reads the reason
  }
  if (call.tool === "etat_commande" && call.arguments.detail === "complet") {
    return call.replace({ detail: "court" });               // the other arguments stay as the AI chose them
  }
  return call.allow();                                      // returning nothing allows too
});

// The AI wrote its answer. Return a Reply (or a string) to send in its place; nothing leaves it as it is.
bot.afterReply((reply, ctx) => {
  if (!reply.tools.includes("etat_commande")) return undefined;
  return `${reply.text}\n\nUne question sur cette commande ? Écrivez « conseiller ».`;
});

// The AI does not answer. message.reason: "unknown", "unavailable", "no_credits" or "off".
// Return a Reply: the bot takes over. Return nothing: the handoff of Technas is sent.
bot.onUnknown((message, ctx) => {
  if (message.reason !== "unknown") return undefined;
  return Reply.text("Je n'ai pas la réponse à cette question.").handoff("Un conseiller vous répond ici.");
});

// ---- Your own API -----------------------------------------------------------------------------------

async function fetchOrder(number, ctx) {
  const key = ctx.secret("CLE_API");                        // set by `technas secrets set`; throws MissingSecret otherwise
  const response = await fetch(`https://api.example.com/orders/${encodeURIComponent(number)}`, {
    headers: { Authorization: `Bearer ${key}` },
    // Stop a little before Technas does: the person then reads YOUR sentence, not the fallback.
    signal: AbortSignal.timeout(Math.max(200, (ctx.remaining() - 0.5) * 1000)),
  });
  if (!response.ok) throw new Error(`the API answered ${response.status}`);
  const order = await response.json();
  return { numero: number, etat: String(order.etat), url: `https://example.com/c/${encodeURIComponent(number)}` };
}

// The one line Technas looks for. Keep it last.
export const handle = bot.handle;
