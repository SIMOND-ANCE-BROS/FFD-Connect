/**
 * Static map of a competition venue: Plan IGN, served by the French state's
 * Géoplateforme (WMS). No key and no billing account, so nothing to expire or
 * mis-restrict (#1170). Open licence: the « © IGN » credit must stay visible.
 */
const WMS_URL = "https://data.geopf.fr/wms-r/wms";
const LAYER = "GEOGRAPHICALGRIDSYSTEMS.PLANIGNV2";

/** Image size in pixels: about twice the card's size in points. */
const WIDTH = 720;
const HEIGHT = 300;
/** Ground distance from the venue to the left and right edges. */
const HALF_WIDTH_METERS = 500;

const EARTH_RADIUS_METERS = 6378137;

/**
 * Rough boxes around the areas Plan IGN covers. Elsewhere the service answers
 * 200 with a blank image, which `onError` cannot catch.
 */
const COVERED_AREAS = [
  { name: "France métropolitaine", lat: [41.2, 51.2], lng: [-5.3, 9.7] },
  { name: "Guadeloupe, Martinique", lat: [14.3, 18.2], lng: [-63.2, -60.7] },
  { name: "Guyane", lat: [2, 6], lng: [-54.7, -51.5] },
  { name: "La Réunion", lat: [-21.5, -20.8], lng: [55.1, 55.9] },
  { name: "Mayotte", lat: [-13.1, -12.5], lng: [44.9, 45.4] },
] as const;

/** URL of the map centred on the venue, or null where there is no map. */
export function venueMapUrl(
  latitude: number,
  longitude: number,
): string | null {
  const covered = COVERED_AREAS.some(
    ({ lat, lng }) =>
      latitude >= lat[0] &&
      latitude <= lat[1] &&
      longitude >= lng[0] &&
      longitude <= lng[1],
  );
  if (!covered) return null;

  const toRadians = Math.PI / 180;
  const x = EARTH_RADIUS_METERS * longitude * toRadians;
  const y =
    EARTH_RADIUS_METERS *
    Math.log(Math.tan(Math.PI / 4 + (latitude * toRadians) / 2));
  // Web Mercator stretches distances by 1/cos(latitude).
  const halfWidth = HALF_WIDTH_METERS / Math.cos(latitude * toRadians);
  const halfHeight = (halfWidth * HEIGHT) / WIDTH;
  const bbox = [
    x - halfWidth,
    y - halfHeight,
    x + halfWidth,
    y + halfHeight,
  ].map((value) => value.toFixed(1));

  return (
    `${WMS_URL}?SERVICE=WMS&VERSION=1.3.0&REQUEST=GetMap&LAYERS=${LAYER}` +
    `&STYLES=&CRS=EPSG:3857&BBOX=${bbox.join(",")}` +
    `&WIDTH=${WIDTH}&HEIGHT=${HEIGHT}&FORMAT=image/png`
  );
}
