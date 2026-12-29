import { Eye, EyeOff, TriangleAlert } from "lucide-react-native";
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
import { deleteMyAccount } from "../services/PrivacyService";

interface DeleteAccountModalProps {
  visible: boolean;
  onClose: () => void;
  /** Appelé après suppression réussie — l'appelant déconnecte l'utilisateur. */
  onDeleted: () => void;
}

/**
 * Confirmation finale de suppression de compte (#424, RGPD art. 17).
 * Le mot de passe courant est exigé par le backend — un téléphone déverrouillé
 * ou un token volé ne suffisent pas à détruire le compte.
 */
export const DeleteAccountModal = ({
  visible,
  onClose,
  onDeleted,
}: DeleteAccountModalProps) => {
  const { theme } = useTheme();
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);

  const handleClose = () => {
    setPassword("");
    setShowPassword(false);
    onClose();
  };

  const handleDelete = async () => {
    if (!password) {
      Alert.alert("Erreur", "Veuillez saisir votre mot de passe.");
      return;
    }
    setLoading(true);
    try {
      await deleteMyAccount(password);
      handleClose();
      onDeleted();
    } catch (e) {
      const reason = e instanceof Error ? e.message : "";
      if (reason === "SESSION_ENDED") {
        // The account was already deleted: this device is signed out.
        handleClose();
        Alert.alert(
          "Compte supprimé",
          "Votre compte a déjà été supprimé : ses données ont été effacées de ce téléphone.",
        );
        return;
      }
      Alert.alert(
        "Erreur",
        reason === "WRONG_PASSWORD"
          ? "Mot de passe incorrect."
          : reason === "RATE_LIMITED"
            ? "Trop de tentatives. Patientez une minute avant de réessayer."
            : // Unconfirmed, not failed: the server may have deleted the
              // account and the response been lost. The next request then
              // signs out and wipes the account's data on its own (#935).
              "La suppression n'a pas pu être confirmée. Si elle a abouti, la session se fermera d'elle-même ; sinon, réessayez plus tard.",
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
      {/* Fond et carte sont frères (cf. SpaceSheet) : le fond devient un
          bouton « Fermer » annoncé, et le formulaire reste atteignable. */}
      <View style={styles.backdrop}>
        <Pressable
          style={StyleSheet.absoluteFill}
          onPress={handleClose}
          testID="delete-account-backdrop"
          accessibilityRole="button"
          accessibilityLabel="Fermer"
          accessibilityHint="Ferme la suppression du compte sans rien supprimer"
        />
        <DialogKeyboardView>
          <View
            testID="delete-account-card"
            style={[styles.card, { backgroundColor: theme.surface }]}
          >
            <ScrollView keyboardShouldPersistTaps="handled">
              <View style={styles.titleRow}>
                <TriangleAlert size={22} color="#e74c3c" />
                <AppText
                  variant="h3"
                  color={theme.text}
                  style={styles.title}
                  accessibilityRole="header"
                >
                  Supprimer mon compte
                </AppText>
              </View>

              <AppText
                variant="body"
                color={theme.textSecondary}
                style={styles.warning}
              >
                Cette action est irréversible : profil, inscriptions,
                partenariats et notifications seront définitivement supprimés.
                Votre licence fédérale reste valable auprès de la FFD, elle sera
                simplement détachée de l'application.
              </AppText>

              <AppText variant="body" color={theme.text} style={styles.label}>
                Confirmez avec votre mot de passe :
              </AppText>
              <View
                style={[
                  styles.inputRow,
                  {
                    borderColor: theme.border,
                    backgroundColor: theme.background,
                  },
                ]}
              >
                <TextInput
                  style={[styles.input, { color: theme.text }]}
                  value={password}
                  onChangeText={setPassword}
                  secureTextEntry={!showPassword}
                  autoCapitalize="none"
                  autoCorrect={false}
                  textContentType="password"
                  autoComplete="current-password"
                  accessibilityLabel="Mot de passe"
                  accessibilityHint="Saisissez votre mot de passe pour confirmer la suppression"
                  placeholder="Mot de passe"
                  placeholderTextColor={theme.textSecondary}
                  testID="delete-account-password-input"
                />
                <TouchableOpacity
                  onPress={() => setShowPassword((s) => !s)}
                  hitSlop={12}
                  accessibilityRole="button"
                  accessibilityLabel={
                    showPassword
                      ? "Masquer le mot de passe"
                      : "Afficher le mot de passe"
                  }
                  accessibilityHint="Bascule la visibilité du mot de passe saisi"
                >
                  {showPassword ? (
                    <EyeOff size={20} color={theme.textSecondary} />
                  ) : (
                    <Eye size={20} color={theme.textSecondary} />
                  )}
                </TouchableOpacity>
              </View>

              <View style={styles.buttons}>
                <AppButton
                  title={loading ? "Suppression…" : "Supprimer définitivement"}
                  variant="danger"
                  onPress={() => {
                    handleDelete().catch(() => {});
                  }}
                  disabled={loading}
                  testID="delete-account-confirm-button"
                />
                <AppButton
                  title="Annuler"
                  variant="outline"
                  onPress={handleClose}
                  disabled={loading}
                  testID="delete-account-cancel-button"
                />
              </View>
              <Text style={[styles.footnote, { color: theme.textSecondary }]}>
                RGPD art. 17 — droit à l'effacement
              </Text>
            </ScrollView>
          </View>
        </DialogKeyboardView>
      </View>
    </AppModal>
  );
};

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.55)",
    justifyContent: "center",
    padding: 24,
  },
  card: { width: "100%", borderRadius: 16, padding: 20, maxHeight: "100%" },
  titleRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  title: { flex: 1 },
  warning: { marginTop: 12, lineHeight: 20 },
  label: { marginTop: 16, marginBottom: 8 },
  inputRow: {
    flexDirection: "row",
    alignItems: "center",
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 12,
  },
  input: { fontFamily: "DMSans-Regular", flex: 1, paddingVertical: 10 },
  // Stacked: side by side, the labels are wider than the card on a phone.
  buttons: { gap: 12, marginTop: 20 },
  footnote: {
    fontFamily: "DMSans-Regular",
    marginTop: 12,
    fontSize: 13,
    textAlign: "center",
  },
});
