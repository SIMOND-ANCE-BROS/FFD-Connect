import { venueMapUrl } from "../venueMap";

const bboxOf = (url: string | null) =>
  /BBOX=([^&]+)/
    .exec(url ?? "")![1]
    .split(",")
    .map(Number);

describe("venueMapUrl", () => {
  it("asks the Géoplateforme for a map, without any key", () => {
    const url = venueMapUrl(49.4395927, 1.1168186);

    expect(url).toContain("https://data.geopf.fr/wms-r/wms?");
    expect(url).toContain("LAYERS=GEOGRAPHICALGRIDSYSTEMS.PLANIGNV2");
    expect(url).not.toMatch(/key=/i);
  });

  it("centres the map on the venue, at the image's aspect ratio", () => {
    const [minX, minY, maxX, maxY] = bboxOf(venueMapUrl(49.4395927, 1.1168186));

    // Rouen in Web Mercator (EPSG:3857).
    expect((minX + maxX) / 2).toBeCloseTo(124323.7, 0);
    expect((minY + maxY) / 2).toBeCloseTo(6349782.9, 0);
    expect((maxX - minX) / (maxY - minY)).toBeCloseTo(720 / 300, 2);
  });

  it.each([
    ["La Réunion", -20.8823, 55.4504],
    ["Guadeloupe", 16.24, -61.53],
    ["Martinique", 14.6, -61.07],
    ["Guyane", 4.93, -52.33],
    ["Mayotte", -12.78, 45.23],
    ["Corse", 41.92, 8.74],
  ])("covers %s", (_name, latitude, longitude) => {
    expect(venueMapUrl(latitude, longitude)).not.toBeNull();
  });

  it("has no map outside the areas IGN covers", () => {
    expect(venueMapUrl(52.52, 13.4)).toBeNull();
    expect(venueMapUrl(0, 0)).toBeNull();
  });
});
