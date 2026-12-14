// A second file of the bot. The whole folder travels when you deploy: split your code as you like,
// in files and in folders, and import them with a relative path and their extension:
//
//   import { deliveryFees } from "./boutique/livraison.mjs";      (from bot.mjs)
//
// Nothing here knows about Technas: plain functions, easy to test alone.

/** The hours of the shop, from Monday to Saturday. */
export const OPENS = 8;
export const CLOSES = 18;
const SATURDAY = 6;

/** The currency the fees are counted in. */
export const CURRENCY = "XOF";
const FEES = Object.freeze({ Standard: 1000, Express: 2000 });

/**
 * Is the shop open at this moment? `now` is what ctx.now() gives: the time it is for your customers.
 *
 * @param {{ weekday: number, hour: number }} now weekday: 1 Monday to 7 Sunday
 */
export function isOpen(now) {
  return now.weekday <= SATURDAY && now.hour >= OPENS && now.hour < CLOSES;
}

/**
 * The delivery fees to a city.
 *
 * @param {string} city
 * @param {{ express?: boolean, parcels?: number }} [options]
 */
export function deliveryFees(city, { express = false, parcels = 1 } = {}) {
  return { ville: city, frais: (express ? FEES.Express : FEES.Standard) * parcels, devise: CURRENCY };
}
