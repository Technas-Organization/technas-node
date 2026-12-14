// A complete WhatsApp bot hosted by Technas: one example of every case. Keep what you need.
//
//   technas chat .                            talk to it on this machine, live
//   technas run . --message "livraison"       play one message; the memory is kept between two runs
//   technas run . --choice oui                play a button
//   technas run . --tool etat_commande --arg numero=42 --secret CLE_API=test
//   technas run . --message "payer"           uses ctx.technas with the TECHNAS_SECRET of this machine (a tps_test_ one)
//   node --test                               its tests (bot.test.mjs), on this machine
//   technas check .                           everything deploy checks, nothing sent
//   technas deploy .                          put it in service
//   technas guide                             every class, command, limit and error
import { Bot, Choice, Language, MissingSecret, Model, Reply, Timezone, ToolResult, t } from "technas/bot";

// A bot may be split over several files and folders: the whole folder travels with it.
// Import your own files with a relative path and their extension, as here.
import { deliveryFees, isOpen, OPENS, CLOSES } from "./boutique/livraison.mjs";

// ---- The names this bot uses, written once ----------------------------------------------------------
// A name typed twice is a mistake waiting to happen: give each one a constant, and use the constant.

/** Where a conversation is. Kept in ctx.state between two messages of the same person. */
export const Step = Object.freeze({ WaitingNumber: "waiting_number", WaitingConfirmation: "waiting_confirmation" });
/** The buttons the bot offers: what Reply.choices shows, and what bot.onChoice answers. */
export const Pick = Object.freeze({ Yes: "oui", No: "non" });
/** The secrets the bot reads. Set each one with: technas secrets set <name of the bot> <SECRET> */
export const Secret = Object.freeze({ OrdersApiKey: "CLE_API" });
/** The tools the AI may call. */
export const Tool = Object.freeze({ OrderState: "etat_commande", DeliveryFees: "frais_livraison" });
/** How much one tool tells. */
export const Detail = Object.freeze({ Short: "court", Full: "complet" });
/** The words a person may write to reach one part of the bot. */
const Word = Object.freeze({ Delivery: "livraison", Hours: "horaires", Pay: "payer", Adviser: "conseiller", Question: "question " });
const GREETINGS = Object.freeze(["bonjour", "salut", "hello"]);
const MENU = `Écrivez votre numéro de commande, « ${Word.Delivery} », « ${Word.Hours} », « ${Word.Pay} » ou « ${Word.Adviser} ».`;

// ---- The bot ----------------------------------------------------------------------------------------

// "__NAME__", the first thing given to Bot, is its name: how YOU call this bot on your Technas account.
// It is the name you give to `technas deploy`, `technas invoke`, `technas logs` and `technas remove`,
// and the one you write in a WhatsApp flow ("fonction": "__NAME__"). The people who write to the bot
// never see it. If you change it and deploy again, you get ANOTHER bot: the old one stays in service,
// with its secrets and its memory.
export const bot = new Bot("__NAME__", {
  // fallback: the sentence the person receives if this code fails or answers too late.
  fallback: "Un conseiller vous répond dans un instant.",

  // timeout: how long one answer may take, in seconds: you choose, from 1 to 30. Past it, the person
  // gets the fallback. If this bot has at least one tool called by our AI (bot.tool), the most you can
  // choose is 6, for the whole bot (messages included): the AI is waiting for the tool during a live
  // conversation.
  timeout: 5,

  // timezone: where your customers are, to tell them the right time (ctx.now()). Prefer a city: it
  // follows daylight saving time. Timezone.offset(1) is a fixed offset from universal time: it does not.
  timezone: Timezone.AfricaLome,

  // language: the language the bot writes dates and times in.
  language: Language.Fr,

  // network: the addresses this code calls on the internet (your own API, for example). Names only.
  network: ["api.example.com"],

  // sdk: true puts the whole Technas package next to your code, so that ctx.technas can take a
  // payment or ask our AI. Leave it out if you use neither: the bot is lighter.
  sdk: true,
});

// ---- A person wrote ---------------------------------------------------------------------------------
// This function receives each message. It gives back a Reply, or simply a text.
// If it fails, the person receives the fallback above.

bot.onMessage(async (message, ctx) => {
  const text = message.text.trim();
  const word = text.toLowerCase();
  ctx.log("message from", message.sender, text);            // a line you read with `technas logs`. Never write a secret in it.

  // A conversation in two messages. First message below (« livraison »): the bot asks a question and
  // REMEMBERS where it is. Second message here: ctx.state is found as it was left.
  if (ctx.state.step === Step.WaitingNumber) {
    if (!/^\d+$/.test(text)) return "Je n'ai pas reconnu ce numéro. Écrivez seulement les chiffres de la commande.";
    ctx.state = { step: Step.WaitingConfirmation, order: text };
    // Buttons: 1 to 3, always last in the reply. The one the person picks arrives in bot.onChoice below.
    return Reply.choices(`On vous livre la commande ${text} ?`, new Choice(Pick.Yes, "Oui, livrez-moi"), new Choice(Pick.No, "Non merci"));
  }

  // One text.
  if (GREETINGS.includes(word)) return `Bonjour ${message.name} ! ${MENU}`;

  // First message of the conversation: ask, and remember where we are.
  if (word === Word.Delivery) {
    ctx.state.step = Step.WaitingNumber;
    return Reply.text("Quel est le numéro de la commande à livrer ?");
  }

  // The time it is for your customers (the server itself lives in universal time).
  if (word === Word.Hours) {
    const now = ctx.now();                                  // .hour, .minute, .weekday (1 Monday to 7 Sunday), .format()
    // Each .text(…) is a SEPARATE WhatsApp message: the person receives two here, in this order.
    // For ONE message on two lines, write one Reply.text with a line break: Reply.text("Line one\nLine two").
    // Each call gives back a NEW Reply and leaves the one before untouched: keep what it returns.
    return Reply.text(`Il est ${now.format({ timeStyle: "short" })}. La boutique est ${isOpen(now) ? "ouverte" : "fermée"}.`)
      .text(`Nous ouvrons du lundi au samedi, de ${OPENS} h à ${CLOSES} h.`);
  }

  // Give the conversation to a person of your team. Nothing can follow in the reply.
  if (word === Word.Adviser) return Reply.handoff("Je préviens l'équipe : un conseiller vous répond ici.");

  try {
    // Technas inside the bot: ctx.technas is the Technas client, already connected with your account
    // (the bot is built with sdk: true; `technas deploy` stores the key). Here, a payment link…
    if (word === Word.Pay) {
      const payment = await ctx.technas.pay.payments.create({
        amount: 5000,                                       // 5 000 FCFA
        reference: `commande-${message.sender}-${ctx.now().isoDate}`,
        customer: { email: "client@example.com", name: message.name || "Client", phone: `+${message.sender}` },
        returnUrl: "https://example.com/merci",
      });
      return Reply.text("Votre commande : 5 000 FCFA.").link("Régler en ligne", { button: "Payer", url: payment.checkoutUrl });
    }

    // … and an answer written by the Technas AI (paid with your AI credits, like any call of your account).
    if (word.startsWith(Word.Question)) {
      const { content } = await ctx.technas.llm.chat({
        model: Model.FAST,                                  // Model.FAST, Model.BALANCED or Model.EXPERT
        messages: [
          { role: "system", content: "Tu réponds en une phrase, en français, aux questions sur une boutique en ligne." },
          { role: "user", content: text.slice(Word.Question.length) },
        ],
      });
      return content;
    }

    // An order number: ask your own API, with a secret, in the time that is left.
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

  return MENU;
});

// ---- The person picked a button ---------------------------------------------------------------------
// One function per button: no `if` on message.choice. A button without a function arrives in onMessage.

bot.onChoice(Pick.Yes, (message, ctx) => {
  const { order } = ctx.state;
  ctx.clearState();                                         // the conversation is over: forget it
  return order ? `C'est noté : la commande ${order} part en livraison.` : `Quelle commande ? Écrivez « ${Word.Delivery} ».`;
});

bot.onChoice(Pick.No, (message, ctx) => {
  ctx.clearState();
  return "Très bien, la commande vous attend en boutique.";
});

// ---- What our AI may ask your code ------------------------------------------------------------------
// In a WhatsApp flow where our AI answers, it may call these functions to learn something. What it sends
// arrives checked, with the right type. Give back a text, an object, a list, or a ToolResult.

bot.tool(Tool.OrderState, {
  description: "L'état d'une commande, par son numéro. À appeler dès qu'une personne demande où en est sa commande.",
  params: {
    numero: t.string("Le numéro de la commande, en chiffres"),
    detail: t.enum(Object.values(Detail), "Le niveau de détail attendu").default(Detail.Short),   // one of these, Detail.Short when left out
  },
}, async ({ numero, detail }, ctx) => {
  try {
    const order = await fetchOrder(numero, ctx);
    const content = detail === Detail.Full ? order : { numero: order.numero, etat: order.etat };
    // A ToolResult adds links, sent to the person as buttons under the answer of the AI.
    return new ToolResult(content).link("Suivre ma commande", { button: "Ouvrir", url: order.url });
  } catch (error) {
    ctx.log("order lookup failed:", error.message);
    return { erreur: "La commande est illisible pour le moment : proposer un conseiller." };
  }
});

bot.tool(Tool.DeliveryFees, {
  description: "Les frais de livraison vers une ville, en francs CFA.",
  params: {
    ville: t.string("La ville de livraison"),
    express: t.boolean("Livraison dans la journée").optional(),     // may be left out: undefined
    colis: t.integer("Le nombre de colis").default(1),              // may be left out: 1
  },
}, ({ ville, express, colis }) => deliveryFees(ville, { express, parcels: colis }));

// ---- Your own API -----------------------------------------------------------------------------------

async function fetchOrder(number, ctx) {
  const key = ctx.secret(Secret.OrdersApiKey);              // set with `technas secrets set`; fails with MissingSecret otherwise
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
