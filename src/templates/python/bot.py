"""The code of your WhatsApp bot, hosted by Technas.

    technas run . --message "42"     try it on this machine: no key, nothing sent
    technas deploy .                 put it in service
    technas guide                    everything else

The Bot objects come from the python package: pip install "technas>=0.6.0"
"""
from technas.bot import Bot, Context, Message, Reply

bot = Bot("__NAME__", fallback="Un conseiller vous répond dans un instant.", timeout=3)


@bot.on_message
def repondre(message: Message, ctx: Context) -> Reply:
    ctx.log("message", message.text)
    if not message.text.strip().isdigit():
        return Reply.text("Bonjour ! Écrivez votre numéro de commande.")
    numero = message.text.strip()
    return (Reply.text(f"Commande {numero} : {order_state(numero)}.")
            .link("Suivre ma commande", button="Ouvrir", url=f"https://example.com/c/{numero}"))


@bot.tool
def etat_commande(numero: str, ctx: Context) -> dict:
    """L'état d'une commande, par son numéro.

    numero: Le numéro de la commande
    """
    return {"numero": numero, "etat": order_state(numero)}


def order_state(number: str) -> str:
    # Replace with your own logic: a call to your API, a computation…
    return "en préparation"


# The one line Technas looks for. Keep it last.
handle = bot.handle
