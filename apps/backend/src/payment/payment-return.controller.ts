import {
  Controller,
  Get,
  Header,
  NotFoundException,
  Param,
} from "@nestjs/common";
import { ApiExcludeController } from "@nestjs/swagger";

interface ReturnPage {
  title: string;
  text: string;
}

const RETURN_PAGES: ReadonlyMap<string, ReturnPage> = new Map([
  [
    "success",
    {
      title: "Paiement transmis",
      text: "Votre place est confirmée dès que HelloAsso valide le paiement, en général en quelques instants. Retrouvez-la dans l'app, sur le plan de salle de la compétition.",
    },
  ],
  [
    "back",
    {
      title: "Paiement interrompu",
      text: "Vous n'avez pas été débité. Votre place est gardée quelque temps : revenez sur le plan de salle pour reprendre le paiement.",
    },
  ],
  [
    "error",
    {
      title: "Le paiement n'a pas abouti",
      text: "Revenez sur le plan de salle de la compétition pour voir l'état de votre place, puis réessayez si elle n'est pas confirmée.",
    },
  ],
]);

function renderPage({ title, text }: ReturnPage): string {
  return `<!doctype html>
<html lang="fr">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>${title} - FFD Connect</title>
<style>
:root { color-scheme: light dark; }
body { margin: 0; min-height: 100vh; display: flex; align-items: center; justify-content: center; font-family: system-ui, sans-serif; line-height: 1.5; }
main { max-width: 26rem; padding: 1.5rem; text-align: center; }
h1 { font-size: 1.5rem; }
a { display: inline-block; margin-top: 1rem; padding: 0.875rem 1.5rem; border-radius: 0.75rem; background: #1d4ed8; color: #fff; font-weight: 600; text-decoration: none; }
</style>
</head>
<body>
<main>
<h1>${title}</h1>
<p>${text}</p>
<a href="ffdconnect://main">Revenir à l'app</a>
</main>
</body>
</html>`;
}

/**
 * Pages the buyer lands on after HelloAsso (#404). The app opens the payment
 * in the phone's browser, so without them the buyer ends on a bare 404.
 * Static text only: the query HelloAsso adds can be forged, so it is neither
 * read nor displayed, and the seat is only ever confirmed by the webhook.
 */
@ApiExcludeController()
@Controller("payment/return")
export class PaymentReturnController {
  @Get(":outcome")
  @Header("Content-Type", "text/html; charset=utf-8")
  @Header("Cache-Control", "no-store")
  show(@Param("outcome") outcome: string): string {
    const page = RETURN_PAGES.get(outcome);
    if (!page) throw new NotFoundException();
    return renderPage(page);
  }
}
