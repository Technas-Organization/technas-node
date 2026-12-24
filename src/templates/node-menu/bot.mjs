// A menu, hosted by Technas: the person picks a choice, your function answers.
//
//   technas chat .                   talk to it on this machine, live: nothing is sent
//   node --test                      its tests
//   technas deploy .                 put it in service
import { Bot, Language, Timezone } from "technas/bot";
import { MenuTree, Option } from "technas/menus";

// "__NAME__" is how YOU call this bot on your Technas account. People never see it.
const bot = new Bot("__NAME__", { language: Language.FR, timezone: Timezone.EUROPE_PARIS,
  fallback: "Désolé, je n'arrive pas à répondre pour le moment. Réessayez dans un instant." });

// One function per choice. It returns the answer; the way back to the menu is added for you.
const hours = () => "Nous ouvrons du lundi au samedi, de 8 h à 18 h.";
const address = () => "Nous sommes au 12 rue des Tilleuls.";

// pick.option.value is what the choice carries.
const price = (pick) => `La livraison ${pick.option.title.toLowerCase()} coûte ${pick.option.value} €.`;

// ctx.db keeps data: here, who wants to be called back.
async function callMe(pick, ctx) {
  await ctx.db.collection("rappels").insert({ numero: pick.sender });
  return "C'est noté. Nous vous rappelons.";
}

// 1 to 9 choices, 20 characters each. A choice leads to a function, or to another menu.
bot.menu(new MenuTree("Que souhaitez-vous ?", [
  new Option("Nos horaires", hours),
  new Option("Notre adresse", address),
  new Option("Nos livraisons", new MenuTree("Quelle livraison ?", [
    new Option("En ville", price, { value: 5 }),
    new Option("Hors de la ville", price, { value: 12 }),
  ])),
  new Option("Être rappelé", callMe),
], { welcome: "Bienvenue à la boutique." }));
// On the phone too, with the keys 1 to 9: bot.menu(new MenuTree(…), { calls: true }). Technas opens
// calls account by account, and one bot per account answers them.

// The one line Technas looks for. Keep it last.
export const handle = bot.handle;
