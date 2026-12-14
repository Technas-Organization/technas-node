// The code of your web app, hosted by Technas: a request comes in, JSON goes out.
//
//   technas run . --web                serve it on this machine: no key, nothing sent
//   technas run . --get /api/tarifs    play one request, without a server
//   technas check .                    everything deploy checks, nothing sent
//   technas deploy .                   put it in service: the command prints its public address
//   technas guide                      everything else
//
// JSON only: no page, no cookie, no session. The limits: 16 KB received, 64 KB answered, 20 routes,
// 5 origins, and 20 requests a minute per visitor for now.
import { App, Field, Json, Origin, Status } from "technas/web";

// The paths of the app, written once. A part in braces is a parameter: "/api/tarifs/vidange" gives
// request.params.code === "vidange".
export const Path = Object.freeze({
  Prices: "/api/tarifs",
  Price: "/api/tarifs/{code}",
  Bookings: "/api/rendez-vous",
});

// The body POST /api/rendez-vous expects. A request that does not fit (a field missing, one too many, a
// number where a text is expected) is answered 422 before your code runs. A field the request may leave
// out: Field.text().optional(). Also: Field.number(), Field.integer(), Field.boolean().
export class Booking {
  static fields = {
    service: Field.text(),
    day: Field.text(),
    phone: Field.text(),
  };
}

// What POST /api/rendez-vous answers, as an object of your own class: Json writes its fields, { "number": …, "service": …, "day": … }.
class Confirmation {
  constructor(number, booking) {
    this.number = number;
    this.service = booking.service;
    this.day = booking.day;
  }
}

// "__NAME__" is how YOU call this app on your Technas account: the name you give to `technas deploy`,
// `technas invoke` and `technas logs`. Visitors never see it. Changing it then deploying creates
// ANOTHER app: the old one stays in service, at its own address.
export const app = new App("__NAME__", {
  // The sites whose pages may call the app from a browser: replace it with the address of your site.
  // A page served by this machine, for a try: Origin.local(5173). A public API: [Origin.Any].
  origins: [new Origin("https://example.com")],
  timeout: 3,                                               // how long one answer may take, in seconds: 1 to 30
});

// Replace with your own data: a call to your API, a database…
const PRICES = [
  { code: "vidange", name: "Vidange", price: 15000 },
  { code: "pneus", name: "Montage de pneus", price: 8000 },
];

// GET /api/tarifs: the list. Return a Json; its status is Status.Ok unless you say otherwise.
app.get(Path.Prices, (request, ctx) => new Json(PRICES));

// GET /api/tarifs/{code}: one service, or an error said the same way everywhere:
// { "error": "not_found", "message": "unknown service" }.
app.get(Path.Price, (request, ctx) => {
  const found = PRICES.find((one) => one.code === request.params.code);
  return found ? new Json(found) : Json.error(Status.NotFound, "unknown service");
});

// POST /api/rendez-vous: the body arrives checked and typed.
app.post(Path.Bookings, { body: Booking }, (request, ctx) => {
  const booking = request.body;                             // a Booking
  if (!PRICES.some((one) => one.code === booking.service)) return Json.error(Status.NotFound, "unknown service");
  ctx.log("booking", booking.service, booking.day);         // shown by `technas logs`: never log a phone number
  return new Json(new Confirmation(request.id, booking), { status: Status.Created });
});

// The one line Technas looks for. Keep it last.
export const handle = app.handle;
