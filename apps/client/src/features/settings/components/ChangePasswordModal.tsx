import { Eye, EyeOff, Lock } from "lucide-react-native";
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
import { AuthService } from "../../auth/services/AuthService";

interface ChangePasswordModalProps {
  visible: boolean;
  onClose: () => void;
}

export const ChangePasswordModal = ({
  visible,
  onClose,
}: ChangePasswordModalProps) => {
  const { theme: currentTheme } = useTheme();
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showCurrentPassword, setShowCurrentPassword] = useState(false);
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [loading, setLoading] = useState(false);

  const resetForm = () => {
    setCurrentPassword("");
    setNewPassword("");
    setConfirmPassword("");
    setShowCurrentPassword(false);
    setShowNewPassword(false);
    setShowConfirmPassword(false);
  };

  const handleClose = () => {
    resetForm();
    onClose();
  };

  const validatePassword = (password: string): string[] => {
    const errors: string[] = [];

    if (password.length < 8) {
      errors.push("Au moins 8 caractères");
    }
    if (!/[A-Z]/.test(password)) {
      errors.push("Au moins une majuscule");
    }
    if (!/[a-z]/.test(password)) {
      errors.push("Au moins une minuscule");
    }
    if (!/[0-9]/.test(password)) {
      errors.push("Au moins un chiffre");
    }
    if (!/[!@#$%^&*()_+\-=\[\]{}|;:,.<>?]/.test(password)) {
      errors.push("Au moins un caractère spécial (!@#$%^&*()_+-=[]{}|;:,.<>?)");
    }

    return errors;
  };

  const handleSubmit = async () => {
    // Validation
    if (!currentPassword || !newPassword || !confirmPassword) {
      Alert.alert("Erreur", "Veuillez remplir tous les champs.");
      return;
    }

    if (newPassword !== confirmPassword) {
      Alert.alert("Erreur", "Les nouveaux mots de passe ne correspondent pas.");
      return;
    }

    if (currentPassword === newPassword) {
      Alert.alert(
        "Erreur",
        "Le nouveau mot de passe doit être différent de l'ancien.",
      );
      return;
    }

    const passwordErrors = validatePassword(newPassword);
    if (passwordErrors.length > 0) {
      Alert.alert(
        "Mot de passe invalide",
        `Le mot de passe doit contenir :\n${passwordErrors.join("\n")}`,
      );
      return;
    }

    setLoading(true);
    try {
      await AuthService.changePassword(currentPassword, newPassword);
      Alert.alert(
        "Succès",
        "Votre mot de passe a été modifié. Vos autres appareils devront se reconnecter.",
        [
          {
            text: "OK",
            onPress: handleClose,
          },
        ],
      );
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Une erreur est survenue.";
      Alert.alert("Erreur", message);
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
          testID="change-password-backdrop"
          accessibilityRole="button"
          accessibilityLabel="Fermer"
          accessibilityHint="Ferme la fenêtre de changement de mot de passe"
        />
        <DialogKeyboardView>
          <View
            testID="change-password-card"
            style={[styles.modal, { backgroundColor: currentTheme.surface }]}
          >
            <View style={styles.header}>
              <AppText
                variant="h2"
                color={currentTheme.text}
                accessibilityRole="header"
              >
                Changer le mot de passe
              </AppText>
              <TouchableOpacity
                accessibilityRole="button"
                accessibilityLabel="Fermer"
                accessibilityHint="Ferme la fenêtre de changement de mot de passe"
                onPress={handleClose}
                hitSlop={6}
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
              {/* Bulleted caption read as one sentence (no "puce" × 5). */}
              {/* eslint-disable-next-line react-native-a11y/has-accessibility-hint -- static content, no action to hint */}
              <View
                accessible
                accessibilityLabel="Le mot de passe doit contenir : au moins 8 caractères, une majuscule, une minuscule, un chiffre et un caractère spécial"
              >
                <Text
                  style={[
                    styles.policyText,
                    { color: currentTheme.textSecondary },
                  ]}
                >
                  Le mot de passe doit contenir :
                </Text>
                <View style={styles.policyList}>
                  <Text
                    style={[
                      styles.policyItem,
                      { color: currentTheme.textSecondary },
                    ]}
                  >
                    • Au moins 8 caractères
                  </Text>
                  <Text
                    style={[
                      styles.policyItem,
                      { color: currentTheme.textSecondary },
                    ]}
                  >
                    • Au moins une majuscule
                  </Text>
                  <Text
                    style={[
                      styles.policyItem,
                      { color: currentTheme.textSecondary },
                    ]}
                  >
                    • Au moins une minuscule
                  </Text>
                  <Text
                    style={[
                      styles.policyItem,
                      { color: currentTheme.textSecondary },
                    ]}
                  >
                    • Au moins un chiffre
                  </Text>
                  <Text
                    style={[
                      styles.policyItem,
                      { color: currentTheme.textSecondary },
                    ]}
                  >
                    • Au moins un caractère spécial
                  </Text>
                </View>
              </View>

              {/* Current Password */}
              <View style={styles.inputContainer}>
                <AppText
                  variant="caption"
                  color={currentTheme.textSecondary}
                  style={styles.label}
                  // Duplicates the input's accessibilityLabel: hidden from AT.
                  accessibilityElementsHidden
                  importantForAccessibility="no"
                >
                  Mot de passe actuel
                </AppText>
                <View
                  style={[
                    styles.inputWrapper,
                    { borderColor: currentTheme.border },
                  ]}
                >
                  <Lock
                    size={20}
                    color={currentTheme.textSecondary}
                    style={styles.icon}
                  />
                  <TextInput
                    accessibilityLabel="Mot de passe actuel"
                    accessibilityHint="Saisissez votre mot de passe actuel"
                    style={[styles.input, { color: currentTheme.text }]}
                    value={currentPassword}
                    onChangeText={setCurrentPassword}
                    secureTextEntry={!showCurrentPassword}
                    autoCapitalize="none"
                    autoCorrect={false}
                    textContentType="password"
                    autoComplete="current-password"
                  />
                  <TouchableOpacity
                    accessibilityRole="button"
                    accessibilityLabel={
                      showCurrentPassword
                        ? "Masquer le mot de passe actuel"
                        : "Afficher le mot de passe actuel"
                    }
                    accessibilityHint="Bascule l'affichage du mot de passe en clair"
                    hitSlop={12}
                    onPress={() => setShowCurrentPassword(!showCurrentPassword)}
                    style={styles.eyeButton}
                  >
                    {showCurrentPassword ? (
                      <EyeOff size={20} color={currentTheme.textSecondary} />
                    ) : (
                      <Eye size={20} color={currentTheme.textSecondary} />
                    )}
                  </TouchableOpacity>
                </View>
              </View>

              {/* New Password */}
              <View style={styles.inputContainer}>
                <AppText
                  variant="caption"
                  color={currentTheme.textSecondary}
                  style={styles.label}
                  // Duplicates the input's accessibilityLabel: hidden from AT.
                  accessibilityElementsHidden
                  importantForAccessibility="no"
                >
                  Nouveau mot de passe
                </AppText>
                <View
                  style={[
                    styles.inputWrapper,
                    { borderColor: currentTheme.border },
                  ]}
                >
                  <Lock
                    size={20}
                    color={currentTheme.textSecondary}
                    style={styles.icon}
                  />
                  <TextInput
                    accessibilityLabel="Nouveau mot de passe"
                    accessibilityHint="Saisissez votre nouveau mot de passe"
                    style={[styles.input, { color: currentTheme.text }]}
                    value={newPassword}
                    onChangeText={setNewPassword}
                    secureTextEntry={!showNewPassword}
                    autoCapitalize="none"
                    autoCorrect={false}
                    textContentType="newPassword"
                    autoComplete="new-password"
                  />
                  <TouchableOpacity
                    accessibilityRole="button"
                    accessibilityLabel={
                      showNewPassword
                        ? "Masquer le nouveau mot de passe"
                        : "Afficher le nouveau mot de passe"
                    }
                    accessibilityHint="Bascule l'affichage du mot de passe en clair"
                    hitSlop={12}
                    onPress={() => setShowNewPassword(!showNewPassword)}
                    style={styles.eyeButton}
                  >
                    {showNewPassword ? (
                      <EyeOff size={20} color={currentTheme.textSecondary} />
                    ) : (
                      <Eye size={20} color={currentTheme.textSecondary} />
                    )}
                  </TouchableOpacity>
                </View>
              </View>

              {/* Confirm Password */}
              <View style={styles.inputContainer}>
                <AppText
                  variant="caption"
                  color={currentTheme.textSecondary}
                  style={styles.label}
                  // Duplicates the input's accessibilityLabel: hidden from AT.
                  accessibilityElementsHidden
                  importantForAccessibility="no"
                >
                  Confirmer le nouveau mot de passe
                </AppText>
                <View
                  style={[
                    styles.inputWrapper,
                    { borderColor: currentTheme.border },
                  ]}
                >
                  <Lock
                    size={20}
                    color={currentTheme.textSecondary}
                    style={styles.icon}
                  />
                  <TextInput
                    accessibilityLabel="Confirmer le nouveau mot de passe"
                    accessibilityHint="Confirmez votre nouveau mot de passe"
                    style={[styles.input, { color: currentTheme.text }]}
                    value={confirmPassword}
                    onChangeText={setConfirmPassword}
                    secureTextEntry={!showConfirmPassword}
                    autoCapitalize="none"
                    autoCorrect={false}
                    textContentType="newPassword"
                    autoComplete="new-password"
                  />
                  <TouchableOpacity
                    accessibilityRole="button"
                    accessibilityLabel={
                      showConfirmPassword
                        ? "Masquer la confirmation"
                        : "Afficher la confirmation"
                    }
                    accessibilityHint="Bascule l'affichage du mot de passe en clair"
                    hitSlop={12}
                    onPress={() => setShowConfirmPassword(!showConfirmPassword)}
                    style={styles.eyeButton}
                  >
                    {showConfirmPassword ? (
                      <EyeOff size={20} color={currentTheme.textSecondary} />
                    ) : (
                      <Eye size={20} color={currentTheme.textSecondary} />
                    )}
                  </TouchableOpacity>
                </View>
              </View>

              <View style={styles.buttonContainer}>
                <AppButton
                  title="Changer le mot de passe"
                  onPress={() => {
                    handleSubmit().catch(() => {});
                  }}
                  loading={loading}
                  style={styles.submitButton}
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
    backgroundColor: "rgba(0, 0, 0, 0.5)",
    justifyContent: "center",
    alignItems: "center",
    padding: 20,
  },
  modal: {
    width: "100%",
    maxWidth: 400,
    // Small screen or open keyboard: the fields scroll under the header.
    maxHeight: "100%",
    borderRadius: 16,
    padding: 20,
  },
  header: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 20,
  },
  closeButton: {
    width: 32,
    height: 32,
    justifyContent: "center",
    alignItems: "center",
  },
  closeButtonText: {
    fontFamily: "DMSans-Regular",
    fontSize: 24,
    fontWeight: "300",
  },
  scroll: { flexGrow: 0, flexShrink: 1 },
  content: {
    gap: 16,
  },
  policyText: {
    fontFamily: "DMSans-Regular",
    fontSize: 14,
    fontWeight: "600",
    marginBottom: 8,
  },
  policyList: {
    marginBottom: 8,
  },
  policyItem: {
    fontFamily: "DMSans-Regular",
    fontSize: 12,
    marginBottom: 4,
  },
  inputContainer: {
    marginBottom: 4,
  },
  label: { marginBottom: 6 },
  inputWrapper: {
    flexDirection: "row",
    alignItems: "center",
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 12,
    gap: 12,
  },
  icon: {
    marginRight: 4,
  },
  input: {
    flex: 1,
    fontFamily: "DMSans-Regular",
    fontSize: 16,
  },
  eyeButton: {
    padding: 4,
  },
  buttonContainer: {
    flexDirection: "row",
    gap: 12,
    marginTop: 8,
  },
  submitButton: {
    flex: 1,
  },
});
