import { NativeStackScreenProps } from "@react-navigation/native-stack";
import * as ImagePicker from "expo-image-picker";
import {
  CheckCircle2,
  FileCheck2,
  Hourglass,
  IdCard,
} from "lucide-react-native";
import React, { useState } from "react";
import {
  ActivityIndicator,
  Image,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StatusBar,
  StyleSheet,
  TextInput,
  View,
} from "react-native";
import {
  SafeAreaView,
  useSafeAreaInsets,
} from "react-native-safe-area-context";
import { AppButton } from "../../../components/AppButton";
import { AppText } from "../../../components/AppText";
import { BackButton } from "../../../components/BackButton";
import { PinnedHeader } from "../../../components/PinnedHeader";
import { useTheme } from "../../../context/ThemeContext";
import { useSensitiveScreen } from "../../../hooks/useSensitiveScreen";
import { RootStackParamList } from "../../../navigation/types";
import { compressPickedImage } from "../../../utils/compressImage";
import { useLicenseClaim } from "../hooks/useLicenseClaim";
import { claimRejectionLabel } from "../utils/licenseClaimCopy";

type Props = NativeStackScreenProps<RootStackParamList, "LicenseClaim">;

/**
 * Proof that a licence is the account's (#987): its number and a photo of the
 * federation's attestation. Matching and never held by anyone, the licence is
 * linked at once; otherwise the federation decides.
 */
export const LicenseClaimScreen: React.FC<Props> = ({ navigation }) => {
  // An attestation carries a name and a birth date: no Sentry screenshot.
  useSensitiveScreen();
  const { theme, isDark } = useTheme();
  const insets = useSafeAreaInsets();
  const [headerH, setHeaderH] = useState(insets.top + 56);
  const { claim, isLoading, refetch, submit } = useLicenseClaim();
  // null: untouched, the number given at sign-up is proposed.
  const [typedNumber, setTypedNumber] = useState<string | null>(null);
  const [photoUri, setPhotoUri] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const licenseNumber = typedNumber ?? claim?.licenseNumber ?? "";

  const pickPhoto = async () => {
    setError(null);
    const { granted } = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!granted) {
      setError(
        "L'accès à vos photos est refusé. Autorisez-le dans les réglages de votre téléphone.",
      );
      return;
    }
    // No cropping step: iOS only crops to a square, and would cut the page.
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ImagePicker.MediaTypeOptions.Images,
      quality: 0.9,
    });
    if (result.canceled || !result.assets[0]?.uri) return;
    setPhotoUri((await compressPickedImage(result.assets[0])).uri);
  };

  const send = () => {
    const number = licenseNumber.trim();
    if (!number) {
      setError("Saisissez votre numéro de licence.");
      return;
    }
    if (!photoUri) {
      setError("Ajoutez la photo de votre attestation.");
      return;
    }
    setError(null);
    submit.mutate(
      { licenseNumber: number, photoUri },
      {
        onSuccess: () => setPhotoUri(null),
        onError: (err) => setError(err.message),
      },
    );
  };

  const status = (Icon: typeof FileCheck2, title: string, text: string) => (
    <View
      style={[
        styles.statusCard,
        { backgroundColor: theme.surface, borderColor: theme.border },
      ]}
      testID="license-claim-status"
      accessible
      accessibilityLiveRegion="polite"
    >
      <Icon size={48} color={theme.primary} />
      <AppText variant="h2" align="center" color={theme.text}>
        {title}
      </AppText>
      <AppText variant="body" align="center" color={theme.textSecondary}>
        {text}
      </AppText>
    </View>
  );

  const form = () => {
    const reason =
      claim?.status === "REJECTED"
        ? claimRejectionLabel(claim.rejectionReason)
        : null;
    return (
      <View style={styles.block}>
        {reason ? (
          <View
            style={[
              styles.reason,
              {
                backgroundColor: `${theme.danger}1A`,
                borderColor: theme.danger,
              },
            ]}
            testID="license-claim-rejection"
            accessible
          >
            <AppText variant="body" weight="600" color={theme.text}>
              Votre attestation a été refusée
            </AppText>
            <AppText variant="body" color={theme.text}>
              {`Motif : ${reason}`}
            </AppText>
          </View>
        ) : null}
        <AppText variant="body" color={theme.textSecondary}>
          Pour vérifier que cette licence est bien la vôtre, envoyez une photo
          ou une capture d'écran de votre attestation de licence FFD. Votre nom
          et votre numéro doivent être lisibles.
        </AppText>
        <AppText variant="caption" color={theme.textSecondary}>
          NUMÉRO DE LICENCE FFD
        </AppText>
        <View
          style={[
            styles.inputWrapper,
            {
              backgroundColor: isDark
                ? "rgba(255, 255, 255, 0.05)"
                : "rgba(0, 0, 0, 0.05)",
              borderColor: theme.border,
            },
          ]}
        >
          <IdCard size={20} color={theme.textSecondary} />
          <TextInput
            testID="license-claim-number-input"
            accessibilityLabel="Numéro de licence"
            accessibilityHint="Saisissez votre numéro de licence FFD"
            style={[styles.input, { color: theme.text }]}
            value={licenseNumber}
            onChangeText={setTypedNumber}
            autoCapitalize="characters"
            autoCorrect={false}
            autoComplete="off"
          />
        </View>
        {photoUri ? (
          <Image
            source={{ uri: photoUri }}
            style={[styles.preview, { borderColor: theme.border }]}
            resizeMode="contain"
            accessible
            accessibilityLabel="Photo de votre attestation"
            accessibilityHint="Sera envoyée pour vérifier votre licence"
            testID="license-claim-preview"
          />
        ) : null}
        <AppButton
          testID="license-claim-pick"
          variant="outline"
          title={photoUri ? "Changer de photo" : "Choisir la photo"}
          onPress={() => {
            pickPhoto().catch(() =>
              setError("Impossible d'ouvrir vos photos. Réessayez."),
            );
          }}
          disabled={submit.isPending}
        />
        {error ? (
          <AppText
            variant="body"
            color={theme.dangerText}
            accessibilityLiveRegion="polite"
            testID="license-claim-error"
          >
            {error}
          </AppText>
        ) : null}
        <AppButton
          testID="license-claim-submit"
          title="Envoyer l'attestation"
          onPress={send}
          loading={submit.isPending}
        />
        <AppText variant="caption" color={theme.textSecondary}>
          La photo est effacée dès que la vérification est faite, et au plus
          tard au bout de 90 jours. Seules les personnes chargées des licences
          peuvent la voir.
        </AppText>
      </View>
    );
  };

  const content = () => {
    if (isLoading) {
      return (
        <ActivityIndicator
          testID="license-claim-loading"
          color={theme.primary}
          style={styles.loader}
        />
      );
    }
    if (!claim) {
      return (
        <View style={styles.block}>
          <AppText variant="body" color={theme.textSecondary}>
            Impossible de charger l'état de votre licence.
          </AppText>
          <AppButton
            testID="license-claim-retry"
            title="Réessayer"
            onPress={() => {
              void refetch();
            }}
          />
        </View>
      );
    }
    if (claim.hasLicense) {
      return status(
        CheckCircle2,
        "Licence rattachée",
        "Votre licence est rattachée à votre compte. Vous la retrouvez dans l'onglet Licence.",
      );
    }
    if (claim.status === "PENDING") {
      return status(
        Hourglass,
        "Vérification en cours",
        `Votre attestation pour la licence ${claim.licenseNumber ?? ""} est en cours de vérification. Vous recevrez une notification dès qu'une décision sera prise.`,
      );
    }
    return form();
  };

  return (
    <SafeAreaView
      style={[styles.container, { backgroundColor: theme.background }]}
      edges={["left", "right"]}
    >
      <StatusBar barStyle={theme.statusBarStyle} />
      <KeyboardAvoidingView
        behavior={Platform.OS === "ios" ? "padding" : "height"}
        style={styles.container}
      >
        <ScrollView
          contentContainerStyle={[styles.content, { paddingTop: headerH + 20 }]}
          keyboardShouldPersistTaps="handled"
        >
          {content()}
        </ScrollView>
      </KeyboardAvoidingView>
      <PinnedHeader
        theme={theme}
        isDark={isDark}
        title="Rattacher ma licence"
        onHeightChange={setHeaderH}
        left={<BackButton onPress={() => navigation.goBack()} />}
      />
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1 },
  content: { flexGrow: 1, padding: 20, paddingBottom: 40 },
  loader: { marginTop: 40 },
  block: { gap: 16 },
  reason: { gap: 4, padding: 12, borderRadius: 12, borderWidth: 1 },
  inputWrapper: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    minHeight: 52,
    paddingHorizontal: 16,
    borderRadius: 12,
    borderWidth: 1,
  },
  input: {
    fontFamily: "DMSans-Regular",
    flex: 1,
    fontSize: 16,
    paddingVertical: 14,
  },
  preview: { height: 260, borderRadius: 12, borderWidth: 1 },
  statusCard: {
    alignItems: "center",
    gap: 12,
    padding: 24,
    borderRadius: 16,
    borderWidth: 1,
  },
});
