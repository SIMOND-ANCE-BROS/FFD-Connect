/* eslint-disable react-native-a11y/has-accessibility-hint */
import * as Clipboard from "expo-clipboard";
import { ExternalLink } from "lucide-react-native";
import { useState } from "react";
import {
  Alert,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { AppModal } from "../../../components/AppModal";
import { AppButton } from "../../../components/AppButton";
import { AppText } from "../../../components/AppText";
import { DialogKeyboardView } from "../../../components/DialogKeyboardView";
import { useTheme } from "../../../context/ThemeContext";
import { openExternalUrl } from "../../../utils/externalUrl";
import {
  ClubService,
  type ConnectHelloAssoResult,
} from "../../club/services/ClubService";

const HELLOASSO_LOGIN_URL = "https://auth.helloasso.com/connexion";

/** `code` of the 400 asking which association owns the key (#1582). */
const ORGANIZATION_REQUIRED = "HELLOASSO_ORGANIZATION_REQUIRED";

/** What HelloAsso puts in an address: no space, accent or capital. */
const ORGANIZATION_SLUG = /^[a-z0-9-]+$/;

/** Association name, from the name itself or the address of its page. */
function toOrganizationSlug(typed: string): string {
  const value = typed.trim();
  return (
    /\/associations\/([^/?#\s]+)/i.exec(value)?.[1] ?? value
  ).toLowerCase();
}

function errorData(error: unknown): { message?: unknown; code?: unknown } {
  return (
    (
      error as
        | { response?: { data?: { message?: unknown; code?: unknown } } }
        | undefined
    )?.response?.data ?? {}
  );
}

interface FieldProps {
  caption: string;
  label: string;
  value: string;
  onChangeText: (value: string) => void;
  placeholder?: string;
  help?: string;
  secret?: boolean;
}

const Field = ({
  caption,
  label,
  value,
  onChangeText,
  placeholder = caption,
  help,
  secret = false,
}: FieldProps) => {
  const { theme: currentTheme } = useTheme();
  return (
    <View style={styles.inputContainer}>
      <Text
        style={[styles.label, { color: currentTheme.text }]}
        // Caption duplicated by the input's own label.
        accessibilityElementsHidden
        importantForAccessibility="no"
      >
        {caption}
      </Text>
      <TextInput
        accessibilityLabel={label}
        style={[
          styles.input,
          { color: currentTheme.text, borderColor: currentTheme.border },
        ]}
        placeholder={placeholder}
        placeholderTextColor={currentTheme.textSecondary}
        value={value}
        onChangeText={onChangeText}
        secureTextEntry={secret}
        autoCapitalize="none"
        autoCorrect={false}
      />
      {help !== undefined && (
        <Text style={[styles.fieldHelp, { color: currentTheme.textSecondary }]}>
          {help}
        </Text>
      )}
    </View>
  );
};

interface HelloAssoModalProps {
  visible: boolean;
  onClose: () => void;
  onSuccess: () => void;
}

export const HelloAssoModal = ({
  visible,
  onClose,
  onSuccess,
}: HelloAssoModalProps) => {
  const { theme: currentTheme } = useTheme();
  const [clientId, setClientId] = useState("");
  const [clientSecret, setClientSecret] = useState("");
  const [organization, setOrganization] = useState("");
  /** Shown only when HelloAsso did not tell it (#1582). */
  const [askOrganization, setAskOrganization] = useState(false);
  const [loading, setLoading] = useState(false);

  const resetForm = () => {
    setClientId("");
    setClientSecret("");
    setOrganization("");
    setAskOrganization(false);
  };

  const handleClose = () => {
    resetForm();
    onClose();
  };

  const finish = () => {
    resetForm();
    onSuccess();
    onClose();
  };

  const announceSuccess = ({
    organizationSlug,
    notificationUrlToRegister: notificationUrl,
  }: ConnectHelloAssoResult) => {
    if (!notificationUrl) {
      Alert.alert(
        "Compte connecté",
        `Le club est relié à « ${organizationSlug} » sur HelloAsso. Les places de vos compétitions seront payées sur ce compte.`,
        [{ text: "OK", onPress: finish }],
      );
      return;
    }
    // HelloAsso did not let the server register it: without this address, a
    // paid seat is never confirmed.
    Alert.alert(
      "Il reste une étape",
      `Votre compte est relié, mais HelloAsso doit encore nous prévenir des paiements. Dans HelloAsso, rubrique Mon compte puis Intégrations et API, collez cette adresse de notification :\n\n${notificationUrl}`,
      [
        {
          text: "Copier l’adresse",
          onPress: () => {
            Clipboard.setStringAsync(notificationUrl).catch(() => {});
            finish();
          },
        },
      ],
    );
  };

  const handleSubmit = async () => {
    const key = {
      clientId: clientId.trim(),
      clientSecret: clientSecret.trim(),
    };
    const organizationSlug = toOrganizationSlug(organization);
    if (
      !key.clientId ||
      !key.clientSecret ||
      (askOrganization && !organizationSlug)
    ) {
      Alert.alert("Erreur", "Veuillez remplir tous les champs.");
      return;
    }

    if (askOrganization && !ORGANIZATION_SLUG.test(organizationSlug)) {
      Alert.alert(
        "Nom non reconnu",
        "Collez l’adresse de votre page HelloAsso, par exemple https://www.helloasso.com/associations/mon-club-danse.",
      );
      return;
    }

    setLoading(true);
    try {
      const result = await ClubService.connectHelloAsso(
        askOrganization ? { ...key, organizationSlug } : key,
      );
      announceSuccess(result);
    } catch (error: unknown) {
      const { message, code } = errorData(error);
      if (code === ORGANIZATION_REQUIRED) setAskOrganization(true);
      Alert.alert(
        "Compte non connecté",
        Array.isArray(message)
          ? message.join("\n")
          : typeof message === "string"
            ? message
            : "Impossible de connecter le compte. Vérifiez vos identifiants HelloAsso.",
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <AppModal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={handleClose}
    >
      {/* Fond et carte sont frères (cf. SpaceSheet) : un bouton englobant la
          carte serait lu par VoiceOver comme un seul élément. */}
      <View style={styles.overlay}>
        <Pressable
          style={StyleSheet.absoluteFill}
          onPress={handleClose}
          testID="helloasso-backdrop"
          accessibilityRole="button"
          accessibilityLabel="Fermer"
          accessibilityHint="Ferme la fenêtre de connexion HelloAsso"
        />
        <DialogKeyboardView>
          <View
            testID="helloasso-card"
            style={[styles.modal, { backgroundColor: currentTheme.surface }]}
          >
            <View style={styles.header}>
              <AppText
                variant="h2"
                color={currentTheme.text}
                accessibilityRole="header"
              >
                Connecter HelloAsso
              </AppText>
              <TouchableOpacity
                accessibilityRole="button"
                accessibilityLabel="Fermer"
                accessibilityHint="Ferme la fenêtre de connexion HelloAsso"
                onPress={handleClose}
                style={styles.closeButton}
              >
                <Text
                  style={[
                    styles.closeButtonText,
                    { color: currentTheme.textSecondary },
                  ]}
                >
                  ✕
                </Text>
              </TouchableOpacity>
            </View>

            <ScrollView
              style={styles.scroll}
              contentContainerStyle={styles.content}
              keyboardShouldPersistTaps="handled"
            >
              <Text
                style={[styles.hint, { color: currentTheme.textSecondary }]}
              >
                Dans HelloAsso, ouvrez Mon compte puis Intégrations et API, et
                copiez ici votre clé. Nous nous occupons du reste.
              </Text>

              <AppButton
                title="Ouvrir HelloAsso"
                onPress={() => {
                  void openExternalUrl(HELLOASSO_LOGIN_URL);
                }}
                variant="outline"
                size="compact"
                icon={<ExternalLink size={18} color={currentTheme.primary} />}
                style={styles.openButton}
                accessibilityHint="Ouvre votre espace HelloAsso dans le navigateur"
              />

              <Field
                caption="Client ID"
                label="Client ID HelloAsso"
                value={clientId}
                onChangeText={setClientId}
              />
              <Field
                caption="Client Secret"
                label="Client Secret HelloAsso"
                value={clientSecret}
                onChangeText={setClientSecret}
                secret
              />
              {askOrganization && (
                <Field
                  caption="Nom de l’association"
                  label="Nom de l’association sur HelloAsso"
                  placeholder="ex : mon-club-danse"
                  help="HelloAsso ne l’a pas indiqué. Collez l’adresse de votre page HelloAsso, ou seulement le nom qui suit « associations/ »."
                  value={organization}
                  onChangeText={setOrganization}
                />
              )}

              <View style={styles.actions}>
                <AppButton
                  title="Annuler"
                  onPress={handleClose}
                  variant="ghost"
                  style={styles.button}
                />
                <AppButton
                  title={loading ? "Vérification…" : "Connecter"}
                  onPress={() => {
                    handleSubmit().catch(() => {});
                  }}
                  disabled={loading}
                  style={styles.button}
                />
              </View>
            </ScrollView>
          </View>
        </DialogKeyboardView>
      </View>
    </AppModal>
  );
};

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.5)",
    justifyContent: "center",
    alignItems: "center",
    padding: 20,
  },
  modal: {
    width: "100%",
    maxWidth: 400,
    maxHeight: "85%",
    borderRadius: 16,
    overflow: "hidden",
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    padding: 16,
    borderBottomWidth: 1,
    borderBottomColor: "rgba(128,128,128,0.2)",
  },
  closeButton: {
    padding: 4,
  },
  closeButtonText: {
    fontFamily: "DMSans-Regular",
    fontSize: 20,
  },
  scroll: {
    maxHeight: 400,
  },
  content: {
    padding: 16,
  },
  hint: {
    fontFamily: "DMSans-Regular",
    fontSize: 14,
    marginBottom: 16,
    lineHeight: 20,
  },
  label: {
    fontFamily: "DMSans-Regular",
    fontSize: 14,
    fontWeight: "600",
    marginBottom: 6,
  },
  inputContainer: {
    marginBottom: 16,
  },
  input: {
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontFamily: "DMSans-Regular",
    fontSize: 16,
  },
  fieldHelp: {
    fontFamily: "DMSans-Regular",
    fontSize: 12,
    marginTop: 4,
  },
  openButton: {
    marginBottom: 16,
  },
  actions: {
    flexDirection: "row",
    gap: 12,
    marginTop: 8,
    marginBottom: 16,
  },
  button: {
    flex: 1,
  },
});
