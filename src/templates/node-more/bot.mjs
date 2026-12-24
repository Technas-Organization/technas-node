// A complete bot hosted by Technas: one example of every case. Keep what you need.
//
//   technas chat .                            talk to it on this machine, live
//   technas run . --message "livraison"       play one message; the memory is kept between two runs
//   technas run . --choice oui                play a button
//   technas run . --tool etat_commande --arg numero=42 --secret CLE_API=test
//   technas run . --message "payer"           uses ctx.technas with the TECHNAS_SECRET of this machine (a tps_test_ one)
//   technas run . --media ./photo.jpg --message "Ma facture"      a person sends a file, with its caption
//   technas run . --message "catalogue"       the bot sends an image and a document
//   technas run . --location 6.13,1.22        a person shares a place
//   technas run . --message "Oui" --reply-to wamid.1              a person answers one message in particular
//   technas run . --call-start                a person calls the number: the greeting
//   technas run . --call-speech "Où est la commande 42 ?"          one turn of the call
//   technas run . --call-keys 42              the caller presses 4, 2, then # on the phone
//   technas run . --call-end --reason silence                     the call is over
//   technas run . --before-reply "horaires"   in a flow where our AI answers: before it does
//   technas run . --tool-call frais_livraison --arg colis=12      our AI is about to ask your code something
//   technas run . --after-reply "Elle part demain." --message "Où est ma commande ?"
//   technas run . --unknown "Vous livrez sur Mars ?"              our AI has no answer
//   technas run . --message "bilan"           a long job: the bot answers now, and prints how to play its comeback (--due)
//   technas run . --message "annuler"         the person cancels that long job while it runs
//   technas run . --message "document"        a partner's server calls back when it is done (prints --callback)
//   technas run . --call-keys 42              the caller enters an order: the voice asks to stay on the line
//   technas run . --due '{"commande": "42"}' --channel call      ... and says the result, the person still on the call
//   technas run . --status read --key catalogue                   what became of the catalogue sent: delivered, read, failed
//   node --test                               its tests (bot.test.mjs), on this machine
//   technas check .                           everything deploy checks, nothing sent
//   technas deploy .                          put it in service
//   technas guide                             every class, command, limit and error
import { Bot, Choice, KeysEnd, Language, MediaKind, MediaRefused, MissingSecret, Model, Reply, Say, StatusKind, Team, Timezone, ToolResult, t } from "technas/bot";
import { Currency, Customer, Money } from "technas/pay";   // an amount with its currency, and the person who pays

// A bot may be split over several files and folders: the whole folder travels with it.
// Import your own files with a relative path and their extension, as here.
import { deliveryFees, isOpen, OPENS, CLOSES } from "./boutique/livraison.mjs";

// ---- The names this bot uses, written once ----------------------------------------------------------
// A name typed twice is a mistake waiting to happen: give each one a constant, and use the constant.

/** Where a conversation is. Kept in ctx.state between two messages of the same person. */
export const Step = Object.freeze({ WaitingNumber: "waiting_number", WaitingConfirmation: "waiting_confirmation" });
/** What else the bot keeps in ctx.state: a long job that ended when the bot could not write. Checking: in the
 * data of a reminder, an order entered during a call. Catalogue: what became of the catalogue sent (delivered, read, failed). */
export const Kept = Object.freeze({ Report: "report", Document: "document", Checking: "commande", Catalogue: "catalogue" });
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
/** The keys of the phone menu, said at the start of a call: what turn.keys holds in bot.onCallKeys. */
export const Key = Object.freeze({ Order: "1" });
/** The most parcels our AI may quote alone; above, a person of the team writes the quote. */
export const MOST_PARCELS = 10;
/** The words a person may write, or say in a call, to reach one part of the bot. */
const Word = Object.freeze({ Delivery: "livraison", Hours: "horaires", Pay: "payer", Adviser: "conseiller", Question: "question ", Goodbye: "au revoir", Order: "commande",
  Catalogue: "catalogue", Receipt: "reçu", Report: "bilan", Cancel: "annuler", Document: "document" });
/** The keys of what this bot asks to come back later: ctx.later({ key }), ctx.callback({ key }), ctx.cancel(…). */
export const Job = Object.freeze({
  Report: "bilan",                                          // the long job of "bilan"
  Document: "document",                                     // the document of the partner
});
/** The keys of the replies whose fate this bot wants to hear: Reply.….track(key), then status.key in bot.onStatus. */
export const Tracked = Object.freeze({ Catalogue: "catalogue" });
/** Seconds the pretend server of « bilan » takes to finish, and seconds between two looks at it. */
export const REPORT_TAKES = 40;
export const LOOK_AGAIN = 15;
/** Seconds without a result after which the bot stops looking (10 minutes). */
export const GIVE_UP = 10 * 60;
/** Seconds your server takes to check an order, during a call. */
export const CHECK_TAKES = 5;
/** The name the person sees for the document of the partner. */
export const DOCUMENT_NAME = "attestation.pdf";
/** The files the bot sends. Each one is an https address: put your files online first, the bot sends what the address gives. */
export const Files = Object.freeze({ Catalogue: "https://example.com/catalogue.jpg", Prices: "https://example.com/tarifs.pdf", PricesName: "tarifs.pdf" });
const HOURS = `Nous ouvrons du lundi au samedi, de ${OPENS} h à ${CLOSES} h.`;
const GREETINGS = Object.freeze(["bonjour", "salut", "hello"]);
const MENU = `Écrivez votre numéro de commande, « ${Word.Delivery} », « ${Word.Hours} », « ${Word.Catalogue} », « ${Word.Pay} » ou « ${Word.Adviser} ».`;

// ---- The bot ----------------------------------------------------------------------------------------

// "__NAME__", the first thing given to Bot, is its name: how YOU call this bot on your Technas account.
// It is the name you give to `technas deploy`, `technas invoke`, `technas logs` and `technas remove`,
// and the one you write in a WhatsApp flow ("fonction": "__NAME__"). The people who write to the bot
// never see it. If you change it and deploy again, you get ANOTHER bot: the old one stays in service,
// with its secrets and its memory.
export const bot = new Bot("__NAME__", {
  // fallback: the sentence the person receives if this code fails or answers too late.
  fallback: "Un conseiller vous répond dans un instant.",

  // team: who is told when the bot hands a conversation over: an e-mail with the person's number and
  // what they wrote. Put the address your team reads here. Without this line the owner of the
  // account is told instead, and `technas check` says so. Add whatsapp: "+228…" to tell the team on
  // WhatsApp too (when its 24 h window is open), and notify: Notify.First (import Notify) for
  // WhatsApp first, else the e-mail. See who is with your team:   technas handoffs
  team: new Team({ email: "equipe@example.com" }),

  // calls: Calls.AI,   // our AI answers the phone with the tools of this bot (8 at most): import Calls, and remove bot.onCallSpeech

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

  // A long job ended while the bot could not write (see "A long job", further down): give it now.
  if (Kept.Report in ctx.state) {
    const report = ctx.state[Kept.Report];
    delete ctx.state[Kept.Report];
    return Reply.text(`Votre bilan est arrivé : ${report}`).text(MENU);
  }
  if (Kept.Document in ctx.state) {                         // the same for a document (see "A server that calls back")
    const link = ctx.state[Kept.Document];
    delete ctx.state[Kept.Document];
    return Reply.text(`Votre document est arrivé : ${link}`).text(MENU);
  }

  // A conversation in two messages. First message below (« livraison »): the bot asks a question and
  // REMEMBERS where it is. Second message here: ctx.state is found as it was left.
  if (ctx.state.step === Step.WaitingNumber) {
    if (!/^\d+$/.test(text)) return "Je n'ai pas reconnu ce numéro. Écrivez seulement les chiffres de la commande.";
    ctx.state = { step: Step.WaitingConfirmation, order: text };
    // Choices: 1 to 10 (up to 3 buttons, beyond that a WhatsApp list), always last in the reply. The one the person picks arrives in bot.onChoice below.
    return Reply.choices(`On vous livre la commande ${text} ?`, new Choice(Pick.Yes, "Oui, livrez-moi"), new Choice(Pick.No, "Non merci"));
  }

  // The person sent a file that did not reach the bot: there is no file to read, message.mediaRefused
  // says why (the MediaRefused names). A file that did come arrives in bot.onMedia, below.
  if (message.mediaRefused) {
    return message.mediaRefused === MediaRefused.TooLarge ? "Ce fichier est trop lourd pour moi (16 Mo au plus). Envoyez-en un plus léger."
      : "Je n'ai pas pu lire ce fichier. Pouvez-vous l'envoyer à nouveau ?";
  }

  // The person shared a place (the pin of a map): message.location holds where it is.
  if (message.location) {
    const { latitude, longitude } = message.location;
    ctx.log("place", latitude, longitude);
    return "Merci ! Un livreur vous dit s'il passe par cette adresse.";
  }

  // The person answered ONE message in particular: message.replyTo.id is the id of that message.
  // message.replyTo is null when they simply wrote.
  if (message.replyTo) ctx.log("answers the message", message.replyTo.id);

  // One text.
  if (GREETINGS.includes(word)) return `Bonjour ${message.name} ! ${MENU}`;

  // Send files: an image, then a document. Each one is a separate message, 3 files at most in a reply.
  // caption: the text shown under the file. name: the file name the person sees (a document only).
  // Also: .audio(address) for a sound (no caption), .video(address, { caption }) for a video.
  if (word === Word.Catalogue) {
    // .track(key): Meta then tells bot.onStatus (further down) whether it arrived, was read, or failed.
    const catalogue = Reply.image(Files.Catalogue, { caption: "Notre catalogue du mois." })
      .document(Files.Prices, { name: Files.PricesName, caption: "Tous nos tarifs." })
      .track(Tracked.Catalogue);
    // The person answered one message in particular: the reply is shown under that same message.
    return message.replyTo ? catalogue.quote(message.replyTo) : catalogue;
  }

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

  // Give the conversation to a person of your team. Nothing can follow in the reply. In production the
  // person receives this sentence, your team is told by e-mail (the `team` above), and the bot stops
  // answering THIS person for silence (2 hours by default; Duration.ZERO: never silent), or until your team gives the conversation back to the bot:
  //   technas handback <number>
  // Here, `technas chat .` shows that silence, and /handback ends it.
  if (word === Word.Adviser) return Reply.handoff("Je préviens l'équipe : un conseiller vous répond ici.");

  // A long job: the bot answers at once and comes back with the result (see "A long job", further down).
  if (word === Word.Report) return startReport(message, ctx);

  // The person changes their mind while that long job runs: the bot stops coming back.
  if (word === Word.Cancel) {
    ctx.cancel(Job.Report);                                 // what was asked with key: Job.Report will not come
    return Reply.text("C'est annulé.");                     // ctx.cancel() alone: everything that waits for this person
  }

  // A job at a partner whose server calls back when it is done (see "A server that calls back", further down).
  if (word === Word.Document) return startDocument(message, ctx);

  try {
    // Technas inside the bot: ctx.technas is the Technas client, already connected with your account
    // (the bot is built with sdk: true; `technas deploy` stores the key). Here, a payment link…
    if (word === Word.Pay) {
      // The price, with its currency written HERE: Currency.XOF is the CFA franc of West Africa (Currency.XAF
      // the one of Central Africa, Currency.EUR the euro). The amount is in the main unit, never multiplied
      // by 100: 5000 is 5 000 CFA francs. In CFA francs it is a whole number; Money refuses anything else.
      const price = new Money(5000, Currency.XOF);
      const payment = await ctx.technas.pay.payments.create({
        amount: price,                                      // the service charges this currency
        reference: `commande-${message.sender}-${ctx.now().isoDate}`,
        // Who pays: the e-mail and the name are required (yours come from your own records).
        // new Customer({ …, country: Country.TG }) says the country too, when you know it.
        customer: new Customer({ email: "client@example.com", name: message.name || "Client", phone: `+${message.sender}` }),
        returnUrl: "https://example.com/merci",
      });
      // The sentence reads the same Money: "Votre commande : 5 000 FCFA." The price is written once.
      return Reply.text(`Votre commande : ${price}.`).link("Régler en ligne", { button: "Payer", url: payment.checkoutUrl });
    }

    // … and an answer written by the Technas AI (paid with your AI credits, like any call of your account).
    if (word.startsWith(Word.Question)) {
      const { content } = await ctx.technas.llm.chat({
        model: Model.FAST,                                  // one exact model: Model.CLAUDE_SONNET_4_6; for the whole bot: new Bot(name, { model })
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

// ---- A person sent a file ---------------------------------------------------------------------------
// A photo, a voice note, a video, a document, a sticker: this function receives it. message.media is the
// file, message.text its caption (empty when there is none). Because this function exists, Technas keeps
// the files people send to this bot (24 hours, then they are erased) and hands them to it; a bot without
// it receives no file. Play it here:   technas run . --media ./photo.jpg --message "Ma facture"

bot.onMedia(async (message, ctx) => {
  const { media } = message;

  // The bytes of the file. Read them NOW: the link of a file lives 15 minutes after the message.
  // Keep what you need in your own storage; never write media.url in the journal.
  const data = await media.download();
  ctx.log("file", media.kind, media.mime, data.length, "bytes");

  // media.kind says what it is: MediaKind.Image, Audio, Video, Document or Sticker.
  // .quote(message) shows the answer as a reply to THAT message: the person sees which one is meant.

  // A voice note: our AI writes down what was said (ctx.technas.speech, paid with your AI credits),
  // and the bot answers what it reads, as if the person had written it.
  if (media.kind === MediaKind.Audio) {
    try {
      const heard = await ctx.technas.speech.transcribe({ audio: data, filename: media.name ?? "note.ogg", contentType: media.mime, language: Language.Fr });
      const said = heard.text.trim();
      if (said.toLowerCase().includes(Word.Hours)) return Reply.text(HOURS).quote(message);
      return Reply.text(said ? `J'ai bien entendu : « ${said} ». ${MENU}` : "Je n'ai rien entendu dans ce message. Pouvez-vous l'écrire ?").quote(message);
    } catch (error) {
      ctx.log("voice note not written down:", error.message);
      return Reply.text("Je n'ai pas pu écouter ce message. Écrivez-moi, je vous réponds.").quote(message);
    }
  }

  // A photo of a receipt (« reçu » in its caption): kept in YOUR storage (your API, below), then acknowledged.
  // Technas erases the file after 24 hours: what you want to keep, you keep yourself.
  if (media.kind === MediaKind.Image && message.text.toLowerCase().includes(Word.Receipt)) {
    try {
      const receipt = await keepReceipt(data, media, message.sender, ctx);
      ctx.state.receipt = receipt.id;                      // remembered for the rest of the conversation
      return Reply.text(`Reçu enregistré (n° ${receipt.id}). Merci, nous le vérifions.`).quote(message);
    } catch (error) {
      ctx.log("receipt not kept:", error.message);
      return Reply.text("Je n'ai pas pu enregistrer ce reçu. Pouvez-vous l'envoyer à nouveau ?").quote(message);
    }
  }

  const what = media.name ?? "votre fichier";                // a document has a name, a photo has none
  const about = message.text ? ` (« ${message.text} »)` : "";
  return Reply.text(`Bien reçu : ${what}, ${Math.ceil(data.length / 1024)} Ko${about}.`).quote(message);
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

// ---- A long job: answer now, come back later --------------------------------------------------------
// Some work takes longer than one answer may (a report, a check at a partner). The bot says it is on
// it, and asks Technas to call it back later: ctx.later({ after, data }), then bot.onDue.
// One bot.onDue per bot: it reads the data to know which job came back.
// key: Job.Report names the reminder: a second « bilan » replaces the first, « annuler » cancels it.
// Never wait with a pause in the code: a run has 30 seconds at most, and the person would read nothing meanwhile.
// Here: technas chat . then « bilan »: the bot comes back by itself after its delay (/due: at once).

function startReport(message, ctx) {
  // Your server starts the job. Here it pretends: the job is done REPORT_TAKES seconds from now.
  const now = Math.floor(ctx.now().date.getTime() / 1000);   // in seconds since 1970
  const report = { job: `bilan-${message.sender}`, started: now, readyAt: now + REPORT_TAKES };
  // Technas calls bot.onDue back in LOOK_AGAIN seconds, with this data.
  ctx.later({ after: LOOK_AGAIN, data: report, key: Job.Report });
  // The person reads this sentence at once.
  return Reply.text("Je m'en occupe : je vous écris dès que votre bilan est prêt.");
}

bot.onDue((due, ctx) => {
  if (Kept.Checking in due.data) return orderChecked(due, ctx);   // an order entered during a call (bot.onCallKeys)
  const report = due.data;                                  // what ctx.later gave: { job, started, readyAt }
  const result = reportResult(report, ctx);                 // ask your server: the result, or null
  const waited = ctx.now().date.getTime() / 1000 - report.started;   // seconds since the person asked
  if (result === null && waited >= GIVE_UP) {               // too long: the bot stops looking
    return Reply.text("Votre bilan prend plus de temps que prévu.").handoff("Un conseiller vous répond ici.");
  }
  if (result === null) {                                    // not ready yet
    ctx.later({ after: LOOK_AGAIN, data: report, key: Job.Report });   // look again later: same data, same key
    return undefined;                                       // nothing is sent this time
  }
  if (!due.canReply) {                                      // 24 hours without a message, or your team has the conversation
    ctx.state[Kept.Report] = result;                        // the memory is kept: given at the next message
    return undefined;
  }
  // Asked during a call, and the person is still on the line (due.onCall)? The voice SAYS this same
  // sentence. Otherwise it is written. Nothing to change here.
  return Reply.text(`Votre bilan est prêt : ${result}`);
});

async function orderChecked(due, ctx) {
  // The reminder asked by bot.onCallKeys: the person may still be on the call, or may have hung up.
  const number = due.data[Kept.Checking];
  let order;
  try {
    order = await fetchOrder(number, ctx);
  } catch (error) {                                         // the API is down: the person still gets an answer
    ctx.log("order lookup failed after a call:", error.message);
    return Reply.handoff("Je n'arrive pas à lire cette commande. Un conseiller vous rappelle.");
  }
  ctx.state.order = number;
  // ONE Reply for both cases. Still on the call (due.onCall): the voice says the text, and the link
  // leaves by message. The call is over: the text and the link are written, as for any message.
  return Reply.text(`Votre commande ${number} est ${order.etat}. Je vous envoie le suivi par message.`)
    .link("Suivre ma commande", { button: "Ouvrir", url: order.url });
}

// ---- A server that calls back: a document made by a partner -----------------------------------------
// Some servers know how to call back when their work is done: here, a partner writes a document.
// Your server cannot call back? Choose ctx.later (above): the bot goes and looks, again and again.
// It can? Choose ctx.callback: the bot hands it a return address, and Technas wakes the bot when it is called.
// The partner calls it ONCE: POST job.url with a JSON body. Nothing else: the address is enough.
// Keep job.url like a secret: whoever knows it can hand in a result, once, until it expires.
// Here: technas chat . then « document », then /callback {"lien": "https://example.com/d.pdf"}
// (/callback alone: nobody called back in time).

async function startDocument(message, ctx) {
  // A return address, valid one hour (3600 seconds). What data holds comes back in result.data.
  // key: Job.Document: a second « document » replaces this address, and the old one stops working.
  const job = ctx.callback({ expires: 3600, data: { modele: "attestation" }, key: Job.Document });
  try {
    await orderDocument(job, ctx);                          // the partner starts, and keeps job.url
  } catch (error) {                                         // the partner refused, or the secret is missing
    ctx.log("the partner did not start:", error.message);   // ctx.log writes the address of job as …/***
    return Reply.text("Je n'y arrive pas pour le moment.").handoff("Un conseiller prend le relais.");
  }
  // The person reads this sentence at once.
  return Reply.text("Je m'en occupe : je vous envoie votre document dès qu'il est prêt.");
}

bot.onCallback((result, ctx) => {
  const link = result.body?.lien;                           // the JSON the partner sent
  if (result.expired || typeof link !== "string") {         // nobody called back in time, or nothing came
    return Reply.text("Cela n'a pas abouti. Écrivez « document » pour réessayer.");
  }
  if (!result.canReply) {                                   // 24 hours without a message, or your team has the conversation
    ctx.state[Kept.Document] = link;                        // the memory is kept: given at the next message
    return undefined;
  }
  // Asked during a call and the person is still on the line (result.onCall): the voice says the text,
  // and the document leaves by message. Otherwise both are written.
  const said = result.onCall ? "Votre document est prêt, je vous l'envoie par message." : "Votre document est prêt.";
  return Reply.text(said).document(link, { name: DOCUMENT_NAME });
});

// ---- What became of a message: sent, delivered, read, failed -----------------------------------------
// .track(key) on a reply (see the catalogue): Meta then tells how its LAST message went, and this function
// hears it. Here: technas run . --status read --key catalogue
// "read" never comes when the person turned read receipts off: never wait for it, never make it a condition.
// A status answers nothing: return nothing. Only ctx.state changes. Listing the kinds keeps the calls few.

bot.onStatus([StatusKind.DELIVERED, StatusKind.READ, StatusKind.FAILED], (status, ctx) => {
  if (status.key !== Tracked.Catalogue) return;
  if (status.failed) ctx.log("the catalogue did not arrive:", status.errorCode);   // status.errorCode says why (131047: 24 hours over)
  ctx.state[Kept.Catalogue] = status.kind;
});

// ---- What our AI may ask your code ------------------------------------------------------------------
// In a WhatsApp flow where our AI answers, it may call these functions to learn something. What it sends
// arrives checked, with the right type. Give back a text, an object, a list, or a ToolResult.

// What the tool gives back, as an object of your own class: the AI reads its fields, { "numero": "42", "etat": "expédiée" }.
class OrderSummary {
  constructor(order) {
    this.numero = order.numero;
    this.etat = order.etat;
  }
}

bot.tool(Tool.OrderState, {
  description: "L'état d'une commande, par son numéro. À appeler dès qu'une personne demande où en est sa commande.",
  params: {
    numero: t.string("Le numéro de la commande, en chiffres"),
    detail: t.enum(Object.values(Detail), "Le niveau de détail attendu").default(Detail.Short),   // one of these, Detail.Short when left out
  },
}, async ({ numero, detail }, ctx) => {
  try {
    const order = await fetchOrder(numero, ctx);
    const content = detail === Detail.Full ? order : new OrderSummary(order);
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
bot.onCallStart((call, ctx) => new Say("Bonjour, ici la boutique. Dites-moi le numéro de votre commande. Au clavier : pour une commande, le 1 ; ou votre numéro de commande, puis dièse."));

// The caller said something: this function gives what the voice answers. turn.text is what was said.
// It must give back a Say (or simply a text) every time: a call is never left silent.
bot.onCallSpeech((turn, ctx) => {
  const said = turn.text.toLowerCase();
  ctx.log("call", turn.id, "turn", turn.turn, "after", turn.elapsed, "s");   // turn.turn counts from 1; turn.elapsed is in seconds

  // Give the call to your team: the voice says the sentence, the call ends, your team is told by e-mail,
  // and the bot stops answering the WRITTEN messages of this person, as after a written hand-off (calls
  // are still answered). The call is NOT passed to another phone.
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

// The caller pressed keys on the phone instead of speaking (a menu, a number): this function gives what
// the voice answers. turn.keys is what was pressed ("1", "42"), without the # that ends it; turn.digits
// is the same without * and #; turn.end says how it ended (KeysEnd.Terminator: the caller pressed #,
// KeysEnd.Timeout: 3 seconds without a key, KeysEnd.Max: 32 keys). A key is never written in the journal:
// it may be a code. Play it here:   technas run . --call-keys 42
bot.onCallKeys((turn, ctx) => {
  // The menu the voice reads: for an order, 1; or the order number, then #.
  if (turn.keys === Key.Order) return new Say("Votre numéro de commande, puis dièse.");
  if (turn.end === KeysEnd.Terminator && turn.digits) {
    // Here the check takes a few seconds at your server: the person stays on the line meanwhile.
    // ctx.later asks Technas to call the bot back in CHECK_TAKES seconds (see orderChecked, above).
    ctx.later({ after: CHECK_TAKES, data: { [Kept.Checking]: turn.digits } });
    // Say it yourself: nothing else tells the person to wait.
    return new Say("Je regarde votre commande, restez en ligne.");
  }
  return new Say("Pour une commande, le 1 ; ou votre numéro de commande, puis dièse.");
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
// over with a Reply. Give back nothing: Technas hands the conversation to your team with its own sentence
// (your team is told and the bot goes silent for this person, as after Reply.handoff).
bot.onUnknown((message, ctx) => {
  if (message.reason !== NoAnswer.Unknown) return undefined; // the AI is off or out of credits: Technas hands over
  return Reply.text("Je n'ai pas la réponse à cette question.").handoff("Un conseiller vous répond ici.");
});

// ---- Your own API -----------------------------------------------------------------------------------

// Your server, pretended: the job is done once its time has come. A real one is asked like fetchOrder.
function reportResult(report, ctx) {
  if (ctx.now().date.getTime() / 1000 < report.readyAt) return null;
  return "12 commandes ce mois-ci, dont 3 en livraison.";
}

// Keeps the photo of a receipt in your own storage: the bytes go to your API, which gives back its id.
async function keepReceipt(data, media, sender, ctx) {
  const key = ctx.secret(Secret.OrdersApiKey);
  const response = await fetch("https://api.example.com/receipts", {
    method: "POST",
    // The number in a header, never in the address: an address ends up in the journals of every server it crosses.
    headers: { Authorization: `Bearer ${key}`, "Content-Type": media.mime, "X-Sender": sender },
    body: data,
    signal: AbortSignal.timeout(Math.max(200, (ctx.remaining() - 0.5) * 1000)),
  });
  if (!response.ok) throw new Error(`the API answered ${response.status}`);
  const { id } = await response.json();
  return { id: String(id) };
}

// Asks the partner for a document. Its server calls job.url when the document is ready.
async function orderDocument(job, ctx) {
  const key = ctx.secret(Secret.OrdersApiKey);
  const response = await fetch("https://api.example.com/documents", {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    // job.url in the BODY, never in an address: an address ends up in the journals of every server.
    body: JSON.stringify({ modele: job.data.modele, callback_url: job.url }),
    signal: AbortSignal.timeout(Math.max(200, (ctx.remaining() - 0.5) * 1000)),
  });
  if (!response.ok) throw new Error(`the API answered ${response.status}`);   // the partner said yes: the document comes later
}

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
