interface Venue {
  address?: string | null;
  zipCode?: string | null;
  city?: string | null;
  location?: string;
}

/**
 * Venue on one line: « address, postcode city ». Some federal records already
 * end the address with the postcode and the city, which are then not repeated.
 * The city's name alone proves nothing: « avenue de Marseille » is a street.
 */
export function formatVenueAddress({
  address,
  zipCode,
  city,
  location,
}: Venue): string {
  const street = address?.trim();
  if (street && zipCode && street.includes(zipCode)) return street;
  const town = [zipCode, city ?? location].filter(Boolean).join(" ");
  return [street, town].filter(Boolean).join(", ");
}
