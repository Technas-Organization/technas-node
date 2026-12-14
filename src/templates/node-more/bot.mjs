// A complete WhatsApp bot hosted by Technas: one example of every case. Keep what you need.
//
//   technas chat .                            talk to it on this machine, live
//   technas run . --message "livraison"       play one message; the memory is kept between two runs
//   technas run . --choice oui                play a button
//   technas run . --tool etat_commande --arg numero=42 --secret CLE_API=test
//   technas run . --message "payer"           uses ctx.technas with the TECHNAS_SECRET of this machine (a tps_test_ one)
//   technas run . --call-start                a person calls the number: the greeting
//   technas run . --call-speech "Où est la commande 42 ?"          one turn of the call
//   technas run . --call-end --reason silence                     the call is over
//   technas run . --before-reply "horaires"   in a flow where our AI answers: before it does
//   technas run . --tool-call frais_livraison --arg colis=12      our AI is about to ask your code something
//   technas run . --after-reply "Elle part demain." --message "Où est ma commande ?"
//   technas run . --unknown "Vous livrez sur Mars ?"              our AI has no answer
//   node --test                               its tests (bot.test.mjs), on this machine
//   technas check .                           everything deploy checks, nothing sent
//   technas deploy .                          put it in service
//   technas guide                             every class, command, limit and error
import { Bot, Choice, Language, MissingSecret, Model, Reply, Say, Timezone, ToolResult, t } from "technas/bot";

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
/** Why a voice call ended: what call.reason holds in bot.onCallEnd. */
export const CallReason = Object.freeze({ Hangup: "hangup", Silence: "silence", Bot: "bot", Handoff: "handoff", Limit: "limit", Error: "error" });
/** Why our AI has no answer: what message.reason holds in bot.onUnknown. */
export const NoAnswer = Object.freeze({ Unknown: "unknown", Unavailable: "unavailable", NoCredits: "no_credits", Off: "off" });
/** The most parcels our AI may quote alone; above, a person of the team writes the quote. */
export const MOST_PARCELS = 10;
/** The words a person may write, or say in a call, to reach one part of the bot. */
const Word = Object.freeze({ Delivery: "livraison", Hours: "horaires", Pay: "payer", Adviser: "conseiller", Question: "question ", Goodbye: "au revoir", Order: "commande" });
const HOURS = `Nous ouvrons du lundi au samedi, de ${OPENS} h à ${CLOSES} h.`;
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
  // conversation. The same limit of 6 holds for a bot that answers voice calls or steps in around our
  // AI, as this one does further down.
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
      .text(HOURS);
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

// ---- A person calls the number ----------------------------------------------------------------------
// The same bot answers when a person CALLS the WhatsApp number instead of writing. A voice speaks for
// the bot: each time the caller says something, your function gives back the sentence the voice says.
// Voice calls are opened account by account by Technas; until yours is open, play them here:
//   technas run . --call-speech "Où est la commande 42 ?"
// The voice is a model: it says your sentence, and may change a word. Do not count on a word-for-word
// reading.

// The call starts: this function gives the first sentence the voice says, and nothing else (3 to 400
// characters). Without it, the voice says the greeting of Technas.
bot.onCallStart((call, ctx) => new Say("Bonjour, ici la boutique. Dites-moi le numéro de votre commande."));

// The caller said something: this function gives what the voice answers. turn.text is what was said.
// It must give back a Say (or simply a text) every time: a call is never left silent.
bot.onCallSpeech((turn, ctx) => {
  const said = turn.text.toLowerCase();
  ctx.log("call", turn.id, "turn", turn.turn, "after", turn.elapsed, "s");   // turn.turn counts from 1; turn.elapsed is in seconds

  // Give the call to your team: the voice says the sentence, the call ends, your team is told.
  // The call is NOT passed to another phone.
  if (said.includes(Word.Adviser)) return new Say("Je préviens l'équipe, on vous rappelle très vite.").handoff();

  // End the call: the voice says the sentence, then hangs up.
  if (said.includes(Word.Goodbye)) return new Say("Merci de votre appel, à bientôt.").hangup();

  const number = said.match(/\d+/)?.[0];
  if (number) {
    ctx.state.order = number;                               // the SAME memory as the written messages of this person
    // Say it, AND write it: .text and .link send WhatsApp messages to the caller during the call
    // (3 at most, 2 links at most). A phone number or an address is better read than heard.
    return new Say(`La commande ${number} est en préparation. Je vous envoie le suivi sur WhatsApp.`)
      .text(`Le suivi de la commande ${number} :`)
      .link("Suivre ma commande", { button: "Ouvrir", url: `https://example.com/c/${number}` });
  }

  // A simple text is enough: it is the same as new Say("…").
  return `Je n'ai pas compris. Dites le numéro de votre commande, ou demandez un ${Word.Adviser}.`;
});

// The call is over: this function may write to the caller on WhatsApp (up to 3 texts and links), or
// give back nothing to send nothing. call.reason says why it ended (the CallReason names above);
// call.duration is in seconds. A long silence does not arrive during the call: it ends it, and
// arrives here as CallReason.Silence.
bot.onCallEnd((call, ctx) => {
  if (call.reason === CallReason.Silence) return "Nous ne vous avons pas entendu. Écrivez-nous ici, nous vous répondons.";
  if (call.reason === CallReason.Handoff) return undefined; // the team already knows: nothing more to send
  const order = ctx.state.order ? ` Votre commande ${ctx.state.order} est suivie ici.` : "";
  return Reply.text(`Merci pour votre appel (${call.duration} s).${order}`);
});

// ---- When our AI answers, your code keeps a say -----------------------------------------------------
// In a WhatsApp flow where our AI answers and calls the functions above (aiWithFunctions(bot)), the
// four functions below let your code step in: before the AI, when it calls one of your functions,
// after it wrote its answer, and when it has no answer. Each one may give back nothing: then our AI
// goes on as if the function was not there.

// instructions: what you ask of our AI, in your words. They are ADDED after the rules of Technas.
// They never replace them: the rules of Technas are not shown and cannot be changed. Once per bot,
// 2,000 characters at most.
bot.instructions("Vouvoie toujours. Réponds en deux phrases au plus. Ne parle jamais de la concurrence.");

// Before our AI answers: this function may answer in its place. Give back a Reply (or a text): the
// person receives it, the AI is not asked, no AI credit is spent. Give back nothing: the AI answers.
bot.beforeReply((message, ctx) => {
  if (message.text.trim().toLowerCase() === Word.Hours) return Reply.text(HOURS);
  return undefined;                                         // everything else: our AI answers
});

// Our AI is about to call one of the functions above (call.tool is its name, call.arguments what the
// AI chose): this function allows it, refuses it, or changes what it is called with.
// If this function fails or is too slow, the call is NOT made: a guard that falls lets nothing through.
bot.onToolCall((call, ctx) => {
  if (call.tool === Tool.DeliveryFees && call.arguments.colis > MOST_PARCELS) {
    // Refused: the AI reads this sentence (300 characters at most) and answers the person with it in mind.
    return call.deny(`Au-delà de ${MOST_PARCELS} colis, un conseiller établit le devis.`);
  }
  if (call.tool === Tool.OrderState && call.arguments.detail === Detail.Full) {
    // Changed: what you give is laid OVER what the AI chose. Here `detail` changes and `numero` stays.
    return call.replace({ detail: Detail.Short });
  }
  return call.allow();                                      // allowed as the AI asked; giving back nothing allows too
});

// Our AI wrote its answer (reply.text): this function may send something else in its place.
// reply.question is what the person asked; reply.tools lists the functions the AI called to answer.
// Give back nothing: the answer is sent as it is.
bot.afterReply((reply, ctx) => {
  const aboutAnOrder = reply.tools.includes(Tool.OrderState) || reply.question.toLowerCase().includes(Word.Order);
  if (!aboutAnOrder) return undefined;
  return `${reply.text}\n\nUne question sur cette commande ? Écrivez « ${Word.Adviser} ».`;
});

// Our AI has no answer (message.reason says why: the NoAnswer names above). This function may take
// over with a Reply. Give back nothing: Technas hands the conversation to your team with its own sentence.
bot.onUnknown((message, ctx) => {
  if (message.reason !== NoAnswer.Unknown) return undefined; // the AI is off or out of credits: Technas hands over
  return Reply.text("Je n'ai pas la réponse à cette question.").handoff("Un conseiller vous répond ici.");
});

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
