// The code of your WhatsApp bot, hosted by Technas.
//
//   technas run . --message "42"     try it on this machine: no key, nothing sent
//   technas deploy .                 put it in service
//   technas guide                    everything else (or: technas init --more, for a complete example)
import { Bot, Reply, t } from "technas/bot";

const bot = new Bot("__NAME__", {
  fallback: "Un conseiller vous répond dans un instant.",   // what the person receives if this code fails
  timeout: 3,                                               // seconds: 1 to 30, 6 at most with tools
});

// A person wrote to the bot. Return a Reply (or a string).
bot.onMessage((message, ctx) => {
  ctx.log("message", message.text);                         // shown by `technas logs`
  return /^\d+$/.test(message.text.trim())
    ? Reply.text(`Commande ${message.text.trim()} : ${orderState(message.text.trim())}.`)
        .link("Suivre ma commande", { button: "Ouvrir", url: `https://example.com/c/${message.text.trim()}` })
    : Reply.text("Bonjour ! Écrivez votre numéro de commande.");
});

// A tool the AI of a flow may call. The arguments arrive checked and typed.
bot.tool("etat_commande", {
  description: "L'état d'une commande, par son numéro.",
  params: { numero: t.string("Le numéro de la commande") },
}, ({ numero }) => ({ numero, etat: orderState(numero) }));

function orderState(number) {
  // Replace with your own logic: a call to your API, a computation…
  return "en préparation";
}

// The one line Technas looks for. Keep it last.
export const handle = bot.handle;
