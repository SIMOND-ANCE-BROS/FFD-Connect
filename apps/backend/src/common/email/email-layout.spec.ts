import { plainName, renderEmail } from "./email-layout";

describe("renderEmail", () => {
  const CONTENT = {
    title: "Titre",
    firstName: "Jo",
    intro: ["Première phrase."],
    button: { label: "Continuer", url: "https://x.test/p?a=1&b='2'" },
    notice: "À retenir.",
    outro: ["Dernière phrase."],
    smallPrint: "Petite mention.",
  };

  it("says the same thing in HTML and in plain text", () => {
    const { html, text } = renderEmail(CONTENT);
    for (const part of [
      "Titre",
      "Bonjour Jo,",
      "Première phrase.",
      "Continuer",
      "À retenir.",
      "Dernière phrase.",
      "Petite mention.",
      "non affilié à la Fédération Française de Danse",
    ]) {
      expect(html).toContain(part);
      expect(text).toContain(part);
    }
    expect(text).toContain("\nhttps://x.test/p?a=1&b='2'\n");
    expect(text).not.toMatch(/<[a-z]/i);
  });

  it("escapes every value, and the address inside its attribute", () => {
    const { html } = renderEmail({
      title: "<b>T</b>",
      intro: ["<img src=x> & co"],
      button: {
        label: "<i>Aller</i>",
        url: 'https://x.test/"onclick="a()',
      },
    });
    expect(html).not.toMatch(/<b>|<img|<i>/);
    expect(html).toContain("&lt;img src=x&gt; &amp; co");
    expect(html).toContain('href="https://x.test/&quot;onclick=&quot;a()"');
  });

  it("has no link without a button", () => {
    const { html } = renderEmail({ title: "T", intro: ["Texte"] });
    expect(html).not.toContain("href");
    expect(html).toContain("Bonjour,");
  });

  it("shows the logo only from a public https site", () => {
    const content = { title: "T", intro: ["Texte"] };
    expect(renderEmail(content).html).not.toContain("<img");
    expect(renderEmail(content, "http://localhost:3000").html).not.toContain(
      "<img",
    );
    expect(renderEmail(content, "https://site.test/").html).toContain(
      'src="https://site.test/app-logo.png"',
    );
  });
});

describe("plainName", () => {
  it("keeps a typed name on one line: it cannot add a paragraph to the text", () => {
    const { text } = renderEmail({
      title: "T",
      firstName: plainName("Léa\n\nVotre accès expire\u2028<b>"),
      intro: ["Texte"],
    });
    expect(text).toContain("Bonjour Léa Votre accès expire b,\n");
  });
});
