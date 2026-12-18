import { foldSearchText } from "./search-fold";

describe("foldSearchText (#566)", () => {
  it("drops accents and case", () => {
    expect(foldSearchText("Zoé")).toBe("zoe");
    expect(foldSearchText("ÉLOÏSE")).toBe("eloise");
    expect(foldSearchText("François Hénaff-Müller")).toBe(
      "francois henaff-muller",
    );
    expect(foldSearchText("Ñandú Åsa Çağrı")).toBe("nandu asa cagri");
  });

  it("spells out the letters unaccent rewrites", () => {
    expect(foldSearchText("Cœur Æsir Straße")).toBe("coeur aesir strasse");
    expect(foldSearchText("Łódź Ørsted Þór")).toBe("lodz orsted thor");
  });

  it("drops Greek accents like unaccent", () => {
    expect(foldSearchText("Άλφα ΐ ϋ")).toBe("αλφα ι υ");
  });

  it("writes the Greek final sigma σ, whatever the case", () => {
    expect(foldSearchText("ΓΙΑΝΝΑΚΟΣ")).toBe("γιαννακοσ");
    expect(foldSearchText("Γιαννάκος")).toBe("γιαννακοσ");
    expect(foldSearchText("ΣΑΣ")).toBe("σασ");
  });

  it("keeps the marks unaccent keeps: Cyrillic (but ё), kana, hangul", () => {
    expect(foldSearchText("Йод")).toBe("йод");
    expect(foldSearchText("Ёлка")).toBe("елка");
    expect(foldSearchText("が")).toBe("が");
    expect(foldSearchText("한국")).toBe("한국");
    expect(foldSearchText("한국")).toHaveLength(2);
  });

  it("keeps everything else, LIKE metacharacters included", () => {
    expect(foldSearchText("club_a 100% \\ 2027")).toBe("club_a 100% \\ 2027");
    expect(foldSearchText("")).toBe("");
  });
});
