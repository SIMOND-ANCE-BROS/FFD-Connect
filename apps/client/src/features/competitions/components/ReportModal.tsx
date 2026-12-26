import {
  CheckCircle,
  Image as ImageIcon,
  Trash2,
  X,
} from "lucide-react-native";
import React from "react";
import {
  Image,
  KeyboardAvoidingView,
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { AppButton } from "../../../components/AppButton";
import { AppText } from "../../../components/AppText";
import { FilterChip } from "../../../components/FilterChip";
import { FluidSegmentedTab } from "../../../components/FluidSegmentedTab";
import { useTheme } from "../../../context/ThemeContext";
import {
  DESCRIPTION_MAX_LENGTH,
  REPORT_AREAS,
  useReportModalLogic,
  type ReportSeverity,
  type ReportType,
} from "../hooks/useReportModalLogic";

interface ReportModalProps {
  visible: boolean;
  /** What the opening button asked for; can be changed in the form. */
  initialType?: ReportType;
  onClose: () => void;
}

const COPY = {
  BUG: {
    title: "Signaler un problème",
    question: "Que s'est-il passé ?",
    placeholder:
      "Ex. : dans Événements, je touche « S'inscrire » et rien ne se passe.",
    hint: "Dites ce que vous faisiez et ce qui s'est affiché",
  },
  FEATURE: {
    title: "Proposer une idée",
    question: "Quelle est votre idée ?",
    placeholder: "Ex. : pouvoir trier mes musiques par tempo.",
    hint: "Dites ce que vous aimeriez pouvoir faire",
  },
};

const SEVERITIES: { label: string; value: ReportSeverity }[] = [
  { label: "Petit détail", value: "LOW" },
  { label: "C'est gênant", value: "MEDIUM" },
  { label: "Ça me bloque", value: "HIGH" },
];

const TYPE_OPTIONS = [
  { label: "Un problème", value: "bug" },
  { label: "Une idée", value: "feature" },
];

/** Report form: one required question, the rest is optional (#1391). */
export const ReportModal: React.FC<ReportModalProps> = ({
  visible,
  initialType = "BUG",
  onClose,
}) => {
  const { theme } = useTheme();
  const { state, actions } = useReportModalLogic({
    visible,
    initialType,
    onClose,
  });
  const { type, module, severity, description, image, isSubmitting } = state;
  const copy = COPY[type];

  if (state.isSuccess) {
    return (
      <Modal
        visible={visible}
        animationType="fade"
        presentationStyle="pageSheet"
        onRequestClose={actions.handleClose}
      >
        <View
          style={[
            styles.container,
            styles.success,
            { backgroundColor: theme.background },
          ]}
        >
          <CheckCircle size={64} color={theme.successText} />
          <AppText
            variant="h2"
            color={theme.text}
            accessibilityRole="header"
            align="center"
          >
            Message envoyé
          </AppText>
          <AppText variant="body" color={theme.textSecondary} align="center">
            {type === "BUG"
              ? "Merci de nous avoir signalé ce problème."
              : "Merci pour votre idée."}
          </AppText>
          <AppButton
            title="Fermer"
            onPress={actions.handleClose}
            style={styles.successButton}
            testID="report-success-close"
            accessibilityHint="Revient aux réglages"
          />
        </View>
      </Modal>
    );
  }

  return (
    <Modal
      visible={visible}
      animationType="slide"
      presentationStyle="pageSheet"
      onRequestClose={actions.handleClose}
    >
      <KeyboardAvoidingView
        behavior={Platform.OS === "ios" ? "padding" : "height"}
        style={[styles.container, { backgroundColor: theme.background }]}
      >
        <View style={[styles.header, { borderBottomColor: theme.border }]}>
          <AppText
            variant="h3"
            color={theme.text}
            style={styles.headerTitle}
            accessibilityRole="header"
          >
            {copy.title}
          </AppText>
          <TouchableOpacity
            accessibilityRole="button"
            accessibilityLabel="Fermer"
            accessibilityHint="Ferme le formulaire et garde votre message"
            onPress={actions.handleClose}
            style={styles.iconButton}
            testID="report-close-button"
          >
            <X size={24} color={theme.text} />
          </TouchableOpacity>
        </View>

        <ScrollView
          contentContainerStyle={styles.content}
          // Without it the first tap on « Envoyer » only closes the keyboard.
          keyboardShouldPersistTaps="handled"
        >
          <FluidSegmentedTab
            activeValue={type === "BUG" ? "bug" : "feature"}
            onChange={(value) =>
              actions.setType(value === "feature" ? "FEATURE" : "BUG")
            }
            options={TYPE_OPTIONS}
            testID="report-type"
          />

          <View>
            <AppText variant="body" weight="600" style={styles.label}>
              {copy.question}
            </AppText>
            <TextInput
              accessibilityLabel={copy.question}
              accessibilityHint={copy.hint}
              style={[
                styles.input,
                {
                  backgroundColor: theme.surface,
                  borderColor: theme.border,
                  color: theme.text,
                },
              ]}
              placeholder={copy.placeholder}
              placeholderTextColor={theme.placeholder}
              multiline
              maxLength={DESCRIPTION_MAX_LENGTH}
              value={description}
              onChangeText={actions.setDescription}
              textAlignVertical="top"
              testID="report-desc-input"
            />
          </View>

          {image ? (
            <View
              style={[
                styles.attachment,
                { backgroundColor: theme.surface, borderColor: theme.border },
              ]}
            >
              <Image
                source={{ uri: image.uri }}
                style={styles.thumbnail}
                accessible={false}
              />
              <AppText
                variant="body"
                color={theme.text}
                style={styles.attachmentText}
              >
                Capture jointe
              </AppText>
              <TouchableOpacity
                accessibilityRole="button"
                accessibilityLabel="Retirer la capture d'écran"
                accessibilityHint="Retire l'image jointe au message"
                onPress={actions.handleRemoveImage}
                style={styles.iconButton}
                testID="remove-image-button"
              >
                <Trash2 size={20} color={theme.dangerText} />
              </TouchableOpacity>
            </View>
          ) : (
            <TouchableOpacity
              accessibilityRole="button"
              accessibilityLabel="Joindre une capture d'écran, facultatif"
              accessibilityHint="Ouvre vos photos"
              style={[
                styles.attachment,
                { backgroundColor: theme.surface, borderColor: theme.border },
              ]}
              onPress={() => {
                actions.handlePickImage().catch(() => {});
              }}
              testID="attach-image-button"
            >
              <ImageIcon size={20} color={theme.primary} />
              <AppText
                variant="body"
                color={theme.text}
                style={styles.attachmentText}
              >
                Joindre une capture d&apos;écran
              </AppText>
            </TouchableOpacity>
          )}

          <View>
            <AppText variant="body" weight="600" style={styles.label}>
              Où dans l&apos;app ?{" "}
              <AppText variant="caption" color={theme.textSecondary}>
                Facultatif
              </AppText>
            </AppText>
            <View style={styles.chips}>
              {REPORT_AREAS.map((area) => (
                <FilterChip
                  key={area.value}
                  label={area.label}
                  selected={module === area.value}
                  onPress={() =>
                    actions.setModule(module === area.value ? null : area.value)
                  }
                  accessibilityHint="Indique la partie de l'app concernée"
                  testID={`report-area-${area.value}`}
                />
              ))}
            </View>
          </View>

          {type === "BUG" && (
            <View>
              <AppText variant="body" weight="600" style={styles.label}>
                À quel point ça vous gêne ?{" "}
                <AppText variant="caption" color={theme.textSecondary}>
                  Facultatif
                </AppText>
              </AppText>
              <View style={styles.chips}>
                {SEVERITIES.map(({ label, value }) => (
                  <FilterChip
                    key={value}
                    label={label}
                    selected={severity === value}
                    onPress={() =>
                      actions.setSeverity(severity === value ? null : value)
                    }
                    accessibilityHint="Indique la gravité du problème"
                    testID={`report-severity-${value.toLowerCase()}`}
                  />
                ))}
              </View>
            </View>
          )}

          <AppText variant="caption" color={theme.textSecondary}>
            Votre identifiant de compte, la version de l&apos;app, le modèle du
            téléphone et le journal technique récent sont envoyés avec votre
            message.
          </AppText>

          <AppButton
            title="Envoyer"
            loading={isSubmitting}
            disabled={!state.canSubmit}
            onPress={() => {
              actions.handleSubmit().catch(() => {});
            }}
            testID="report-submit-button"
            accessibilityHint={
              state.canSubmit
                ? "Envoie votre message à l'équipe"
                : "Écrivez d'abord votre message"
            }
          />
        </ScrollView>
      </KeyboardAvoidingView>
    </Modal>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingHorizontal: 20,
    paddingVertical: 12,
    borderBottomWidth: 1,
  },
  headerTitle: { flex: 1, marginBottom: 0 },
  iconButton: {
    minWidth: 44,
    minHeight: 44,
    alignItems: "center",
    justifyContent: "center",
  },
  content: { padding: 20, paddingBottom: 48, gap: 24 },
  label: { marginBottom: 8 },
  input: {
    minHeight: 128,
    borderWidth: 1,
    borderRadius: 12,
    padding: 12,
    fontSize: 16,
  },
  attachment: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    minHeight: 56,
    paddingHorizontal: 16,
    paddingVertical: 4,
    borderRadius: 12,
    borderWidth: 1,
  },
  attachmentText: { flex: 1 },
  thumbnail: { width: 44, height: 44, borderRadius: 6 },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 12 },
  success: {
    justifyContent: "center",
    alignItems: "center",
    padding: 32,
    gap: 12,
  },
  successButton: { alignSelf: "stretch", marginTop: 12 },
});
