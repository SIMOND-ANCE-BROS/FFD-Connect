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

  it("keeps everything else, LIKE metacharacters included", () => {
    expect(foldSearchText("club_a 100% \\ 2027")).toBe("club_a 100% \\ 2027");
    expect(foldSearchText("")).toBe("");
  });
});
