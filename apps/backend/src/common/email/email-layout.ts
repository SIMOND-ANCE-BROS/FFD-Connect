/**
 * Shared layout of the e-mails FFD Connect sends: one content, written once,
 * rendered as HTML and as plain text (both are sent).
 *
 * Mail clients ignore most of CSS: tables, inline styles and system fonts.
 * The `<style>` block only adds dark mode and phone widths, where it is read.
 * Every value is escaped here: callers pass text, never markup.
 */

export interface EmailContent {
  /** Title shown at the top of the message. */
  title: string;
  /** First name to greet, already free of markup; omitted: « Bonjour, ». */
  firstName?: string;
  /** Paragraphs before the button. */
  intro: string[];
  button?: { label: string; url: string };
  /** The sentence that must not be missed, in its own panel. */
  notice?: string;
  /** Paragraphs after the button and the panel. */
  outro?: string[];
  /** Extra small print, above the standing footer. */
  smallPrint?: string;
}

export interface RenderedEmail {
  html: string;
  text: string;
}

const STANDING_FOOTER = [
  "Cet e-mail a été envoyé automatiquement, merci de ne pas y répondre.",
  "FFD Connect est un projet indépendant, non affilié à la Fédération Française de Danse.",
];

const FONT =
  "font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;";

function escapeText(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function escapeAttribute(value: string): string {
  return escapeText(value).replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

const paragraph = (text: string): string =>
  `<p class="ink" style="margin:0 0 18px;font-size:16px;line-height:1.6;color:#1e293b;">${escapeText(text)}</p>`;

const buttonHtml = ({ label, url }: { label: string; url: string }): string =>
  `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:6px 0 14px;"><tr><td bgcolor="#0077b6" style="border-radius:10px;background:#0077b6;">` +
  `<a href="${escapeAttribute(url)}" style="display:inline-block;padding:15px 28px;font-size:16px;line-height:1.2;font-weight:600;color:#ffffff;text-decoration:none;">${escapeText(label)}</a></td></tr></table>` +
  `<p class="soft" style="margin:0 0 22px;font-size:13px;line-height:1.5;color:#5b6b80;">Le bouton ne répond pas ? Copiez cette adresse dans votre navigateur :<br><span style="word-break:break-all;">${escapeText(url)}</span></p>`;

const noticeHtml = (text: string): string =>
  `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 22px;"><tr><td class="panel ink" style="background:#eaf3fb;border-left:4px solid #0088ce;border-radius:6px;padding:14px 18px;font-size:15px;line-height:1.55;font-weight:600;color:#1e293b;">${escapeText(text)}</td></tr></table>`;

/**
 * @param siteUrl public site, which hosts the logo; the picture is left out
 *   when it is not served over https (development).
 */
export function renderEmail(
  content: EmailContent,
  siteUrl?: string,
): RenderedEmail {
  const greeting = content.firstName
    ? `Bonjour ${content.firstName},`
    : "Bonjour,";
  const outro = content.outro ?? [];
  const footer = [
    ...(content.smallPrint ? [content.smallPrint] : []),
    ...STANDING_FOOTER,
  ];

  const text = [
    content.title,
    greeting,
    ...content.intro,
    ...(content.button
      ? [`${content.button.label} :\n${content.button.url}`]
      : []),
    ...(content.notice ? [content.notice] : []),
    ...outro,
    "-- \n" + footer.join("\n"),
  ].join("\n\n");

  const logo = siteUrl?.startsWith("https://")
    ? `<td style="padding-right:14px;"><img src="${escapeAttribute(siteUrl.replace(/\/+$/, ""))}/app-logo.png" width="48" height="48" alt="" style="display:block;border:0;border-radius:11px;"></td>`
    : "";

  const html = `<!DOCTYPE html>
<html lang="fr">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light dark">
<meta name="supported-color-schemes" content="light dark">
<title>${escapeText(content.title)}</title>
<style>
@media (max-width:480px){.pad{padding-left:22px!important;padding-right:22px!important}.outer{padding:12px 8px 24px!important}}
@media (prefers-color-scheme:dark){
.page{background:#020617!important}.card{background:#0f172a!important;border-color:#1e293b!important}
.panel{background:#13263a!important}.ink{color:#e2e8f0!important}.soft{color:#94a3b8!important}
}
</style>
</head>
<body class="page" style="margin:0;padding:0;background:#f1f5f9;${FONT}">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;">${escapeText(content.intro[0] ?? "")}</div>
<table role="presentation" class="page" width="100%" cellpadding="0" cellspacing="0" style="background:#f1f5f9;${FONT}">
<tr><td class="outer" align="center" style="padding:32px 16px 40px;">
<table role="presentation" class="card" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border:1px solid #e2e8f0;border-radius:18px;border-collapse:separate;overflow:hidden;text-align:left;">
<tr><td class="pad" bgcolor="#004481" style="background:#004481;border-bottom:4px solid #0088ce;padding:20px 36px;">
<table role="presentation" cellpadding="0" cellspacing="0"><tr>${logo}<td style="font-size:20px;line-height:1.3;font-weight:700;color:#ffffff;">FFD Connect</td></tr></table>
</td></tr>
<tr><td class="pad" style="padding:34px 36px 18px;">
<h1 class="ink" style="margin:0 0 20px;font-size:25px;line-height:1.25;font-weight:700;letter-spacing:-0.01em;color:#0f172a;">${escapeText(content.title)}</h1>
${[
  paragraph(greeting),
  ...content.intro.map(paragraph),
  ...(content.button ? [buttonHtml(content.button)] : []),
  ...(content.notice ? [noticeHtml(content.notice)] : []),
  ...outro.map(paragraph),
].join("\n")}
</td></tr>
</table>
<p class="soft" style="max-width:520px;margin:20px auto 0;font-size:12px;line-height:1.6;color:#5b6b80;text-align:center;">${footer.map(escapeText).join("<br>")}</p>
</td></tr>
</table>
</body>
</html>`;

  return { html, text };
}

/** A name on one line, without the characters that could pass for markup. */
export function plainName(name: string): string {
  return name
    .replace(/[<>&"']/g, "")
    .replace(/[\p{Cc}\u2028\u2029]+/gu, " ")
    .trim();
}
