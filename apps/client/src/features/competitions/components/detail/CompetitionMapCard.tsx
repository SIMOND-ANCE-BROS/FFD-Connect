import { MapPin } from "lucide-react-native";
import React, { useState } from "react";
import { Alert, Image, Linking, Platform, View } from "react-native";
import { AppButton } from "../../../../components/AppButton";
import { AppText } from "../../../../components/AppText";
import type { AppTheme } from "../../../../context/ThemeContext";
import type { Competition } from "../../context/CompetitionContext";
import { venueMapUrl } from "../../utils/venueMap";
import { MAP_PIN_SIZE, styles } from "./competition-detail.styles";

interface CompetitionMapCardProps {
  currentTheme: AppTheme;
  details: Competition;
}

const open = (url: string) => Linking.openURL(url);

/**
 * Android lists the installed map apps itself for a `geo:` link (or opens the
 * default one). iOS has no such chooser: the app offers its own.
 */
function openDirections(lat: number, lng: number, title: string) {
  const label = encodeURIComponent(title);
  const googleMapsUrl = `https://www.google.com/maps/search/?api=1&query=${lat},${lng}`;

  if (Platform.OS === "android") {
    open(`geo:0,0?q=${lat},${lng}(${label})`)
      // No map app installed: the browser shows the place.
      .catch(() => open(googleMapsUrl))
      .catch(() => {});
    return;
  }

  Alert.alert(
    "Choisir une application GPS",
    "Laquelle souhaitez-vous utiliser ?",
    [
      {
        text: "Apple Maps",
        onPress: () => {
          open(`maps://0,0?q=${label}&ll=${lat},${lng}`).catch(() => {});
        },
      },
      {
        text: "Google Maps",
        onPress: () => {
          open(googleMapsUrl).catch(() => {});
        },
      },
      {
        text: "Waze",
        onPress: () => {
          open(`https://waze.com/ul?ll=${lat},${lng}&navigate=yes`).catch(
            () => {},
          );
        },
      },
      { text: "Annuler", style: "cancel" },
    ],
    { cancelable: true },
  );
}

export function CompetitionMapCard({
  currentTheme,
  details,
}: CompetitionMapCardProps) {
  // Fallback shown when the map image fails to load, instead of a grey box.
  const [mapFailed, setMapFailed] = useState(false);

  const { latitude, longitude } = details;
  if (!latitude || !longitude) return null;

  const mapUrl = venueMapUrl(latitude, longitude);

  return (
    <View style={[styles.mapCard, { backgroundColor: currentTheme.surface }]}>
      <View style={styles.mapContainer}>
        {mapFailed || !mapUrl ? (
          <View
            style={[
              styles.mapFallback,
              { backgroundColor: currentTheme.background },
            ]}
          >
            <MapPin size={24} color={currentTheme.textSecondary} />
            <AppText
              variant="caption"
              weight="600"
              align="center"
              style={styles.mapFallbackTitle}
            >
              Carte indisponible
            </AppText>
            {details.location ? (
              <AppText variant="caption" align="center">
                {details.location}
              </AppText>
            ) : null}
          </View>
        ) : (
          <>
            <Image
              source={{ uri: mapUrl }}
              style={styles.mapImage}
              resizeMode="cover"
              // Informative image: name what it shows (RGAA 1.1).
              accessible
              accessibilityRole="image"
              accessibilityLabel={`Carte du lieu : ${details.location}`}
              accessibilityHint="Le bouton S'y rendre ouvre l'itinéraire"
              onError={() => setMapFailed(true)}
            />
            {/* The map is centred on the venue: the pin's tip marks it. */}
            <View
              style={styles.mapPin}
              pointerEvents="none"
              accessibilityElementsHidden
              importantForAccessibility="no-hide-descendants"
            >
              <MapPin size={MAP_PIN_SIZE} color="white" fill="#C62828" />
            </View>
            {/* Credit required by the map's open licence. The map stays light
                in dark mode, so the colours are fixed. */}
            <View style={styles.mapCredit} pointerEvents="none">
              <AppText variant="caption" color="#333333">
                © IGN
              </AppText>
            </View>
          </>
        )}
      </View>
      <View style={styles.navigationRow}>
        <AppButton
          title="S'y rendre"
          variant="outline"
          accessibilityHint="Ouvre l'itinéraire dans une application GPS"
          onPress={() => openDirections(latitude, longitude, details.title)}
          style={styles.fullWidth}
        />
      </View>
    </View>
  );
}
