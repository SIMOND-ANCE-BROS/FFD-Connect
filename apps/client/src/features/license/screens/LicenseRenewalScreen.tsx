import { NativeStackScreenProps } from "@react-navigation/native-stack";
import {
  CheckCircle2,
  FileText,
  Stethoscope,
  Upload,
  XCircle,
} from "lucide-react-native";
import React, { useEffect, useState } from "react";
import {
  ActivityIndicator,
  ScrollView,
  StatusBar,
  StyleSheet,
  TouchableOpacity,
  View,
} from "react-native";
import {
  SafeAreaView,
  useSafeAreaInsets,
} from "react-native-safe-area-context";
import { AppText } from "../../../components/AppText";
import { BackButton } from "../../../components/BackButton";
import { PinnedHeader } from "../../../components/PinnedHeader";
import { useTheme } from "../../../context/ThemeContext";
import { useSensitiveScreen } from "../../../hooks/useSensitiveScreen";
import { RootStackParamList } from "../../../navigation/types";
import type { LicenseRenewalDocumentType } from "../../../services/BackendService";
import { ParentalConsentBanner } from "../../parental-consent/ParentalConsentBanner";
import { useLicenseRenewalLogic } from "../hooks/useLicenseRenewalLogic";
import { rejectionReasonLabel } from "../utils/renewalDecision";

type Props = NativeStackScreenProps<RootStackParamList, "LicenseRenewal">;

const DOC_LABELS: Record<LicenseRenewalDocumentType, string> = {
  MEDICAL_CERTIFICATE: "Certificat médical",
  LICENSE_CERTIFICATE: "Certificat de licence",
};

export const LicenseRenewalScreen: React.FC<Props> = ({ navigation }) => {
  // Medical certificate summary on screen: no Sentry screenshot (#242).
  useSensitiveScreen();
  const { theme: currentTheme, isDark } = useTheme();
  const insets = useSafeAreaInsets();
  const [headerH, setHeaderH] = useState(insets.top + 56);

  const ocrTextStyle = { color: currentTheme.textSecondary };
  const docTitleStyle = [styles.docHeaderTitle, { color: currentTheme.text }];
  const loadingTextStyle = [
    styles.loadingText,
    { color: currentTheme.textSecondary },
  ];
  const statusTitleStyle = [styles.statusTitle, { color: currentTheme.text }];
  const statusSubtitleStyle = [
    styles.statusSubtitle,
    { color: currentTheme.textSecondary },
  ];

  const {
    request,
    loading,
    uploadingType,
    submitting,
    canSubmit,
    step,
    getDoc,
    loadRenewal,
    startOrGetDraft,
    pickAndUploadDocument,
    submit,
  } = useLicenseRenewalLogic();

  useEffect(() => {
    loadRenewal().catch(() => {});
  }, [loadRenewal]);

  const rejectionLabel = rejectionReasonLabel(request?.rejectionReason);
  const reviewComment = request?.reviewComment?.trim();

  const renderOcrSummary = (doc: ReturnType<typeof getDoc>) => {
    if (!doc?.ocrData) return null;
    const d = doc.ocrData;
    const lines: string[] = [];
    if (doc.type === "MEDICAL_CERTIFICATE") {
      // A contraindication read by the OCR is a hint too: worded as such,
      // not as a verdict (a person checks the document).
      if (d.isApte !== undefined)
        lines.push(
          d.isApte
            ? "Apte à la pratique"
            : "Le certificat semble mentionner une contre-indication à la pratique.",
        );
      if (d.date) lines.push(`Date : ${d.date}`);
      if (d.doctorName) lines.push(`Médecin : ${d.doctorName}`);
    } else {
      if (d.licenseNumber) lines.push(`N° licence : ${d.licenseNumber}`);
      if (d.expiryDate) lines.push(`Valable jusqu'au : ${d.expiryDate}`);
    }
    if (lines.length === 0) return null;
    return (
      <View
        style={[styles.ocrBox, { backgroundColor: currentTheme.background }]}
      >
        {/* A hint, not a verdict: a person checks the document (#268). */}
        <AppText variant="caption" weight="600" style={ocrTextStyle}>
          Lu automatiquement — à titre indicatif
        </AppText>
        {lines.map((line, i) => (
          <AppText key={i} variant="caption" style={ocrTextStyle}>
            {line}
          </AppText>
        ))}
      </View>
    );
  };

  const renderDocumentCard = (type: LicenseRenewalDocumentType) => {
    const doc = getDoc(type);
    const isUploading = uploadingType === type;
    const label = DOC_LABELS[type];
    const Icon = type === "MEDICAL_CERTIFICATE" ? Stethoscope : FileText;
    const uploadLabelColor = doc ? currentTheme.text : "#fff";
    const uploadLabelStyle = [
      styles.uploadBtnLabel,
      { color: uploadLabelColor },
    ];

    return (
      <View
        key={type}
        style={[
          styles.docCard,
          {
            backgroundColor: currentTheme.surface,
            borderColor: currentTheme.border,
          },
        ]}
      >
        <View
          style={[styles.docHeader, { borderBottomColor: currentTheme.border }]}
        >
          <Icon size={22} color={currentTheme.primary} />
          <AppText
            variant="h3"
            style={docTitleStyle}
            accessibilityRole="header"
          >
            {label}
          </AppText>
          {doc && (
            <View
              style={[
                styles.badge,
                { backgroundColor: currentTheme.primaryFill },
              ]}
            >
              <CheckCircle2 size={14} color="#fff" />
              <AppText variant="caption" style={styles.badgeText}>
                Déposé
              </AppText>
            </View>
          )}
        </View>
        {doc && renderOcrSummary(doc)}
        <TouchableOpacity
          accessibilityRole="button"
          // Two cards share the same visible label: name the document. Also
          // keeps a name while the spinner replaces the text.
          accessibilityLabel={`${doc ? "Remplacer" : "Ajouter"} : ${label}`}
          accessibilityHint="Ouvre le choix du document"
          accessibilityState={{ disabled: !!uploadingType, busy: isUploading }}
          testID={`license-renewal-upload-${type}`}
          style={[
            styles.uploadBtn,
            {
              backgroundColor: doc
                ? currentTheme.background
                : currentTheme.primaryFill,
              borderColor: currentTheme.border,
            },
          ]}
          onPress={() => {
            pickAndUploadDocument(type).catch(() => {});
          }}
          disabled={!!uploadingType}
        >
          {isUploading ? (
            <ActivityIndicator size="small" color={currentTheme.primary} />
          ) : (
            <>
              <Upload size={18} color={doc ? currentTheme.text : "#fff"} />
              <AppText variant="button" style={uploadLabelStyle}>
                {doc ? "Remplacer" : "Ajouter le document"}
              </AppText>
            </>
          )}
        </TouchableOpacity>
      </View>
    );
  };

  const submitButtonStyle = [
    styles.primaryButton,
    {
      backgroundColor: canSubmit
        ? currentTheme.primaryFill
        : currentTheme.disabledFill,
    },
  ];
  const submitLabelStyle = {
    color: canSubmit ? currentTheme.onPrimary : currentTheme.onDisabled,
  };
  const retryButtonStyle = [
    styles.primaryButton,
    styles.statusActionButton,
    { backgroundColor: currentTheme.primaryFill },
  ];

  return (
    <SafeAreaView
      style={[styles.container, { backgroundColor: currentTheme.background }]}
      edges={["left", "right"]}
    >
      <StatusBar barStyle={currentTheme.statusBarStyle} />

      <ScrollView
        style={styles.scroll}
        contentContainerStyle={{
          ...styles.scrollContent,
          paddingTop: headerH,
        }}
        keyboardShouldPersistTaps="handled"
      >
        {/* Minor without a parent's consent (#61): the certificate would be
            refused by the server — say why before the upload. */}
        <ParentalConsentBanner
          onPress={() => navigation.navigate("ParentalConsent")}
        />
        {loading && !request && (
          <View style={styles.centered}>
            <ActivityIndicator size="large" color={currentTheme.primary} />
            <AppText variant="body" style={loadingTextStyle}>
              Chargement…
            </AppText>
          </View>
        )}

        {!loading && !request && (
          <View style={styles.centered}>
            <AppText
              variant="body"
              style={[styles.intro, { color: currentTheme.text }]}
            >
              Déposez votre certificat médical et votre certificat de licence
              pour renouveler votre licence. Un administrateur vérifiera vos
              documents avant de valider le renouvellement.
            </AppText>
            <TouchableOpacity
              accessibilityRole="button"
              style={[
                styles.primaryButton,
                { backgroundColor: currentTheme.primaryFill },
              ]}
              onPress={() => {
                startOrGetDraft().catch(() => {});
              }}
            >
              <AppText variant="button" style={styles.whiteText}>
                Commencer une demande
              </AppText>
            </TouchableOpacity>
          </View>
        )}

        {request && step === "documents" && (
          <>
            <AppText
              variant="body"
              style={[styles.intro, { color: currentTheme.textSecondary }]}
            >
              Ajoutez les deux documents ci-dessous, puis soumettez votre
              demande.
            </AppText>
            {renderDocumentCard("MEDICAL_CERTIFICATE")}
            {renderDocumentCard("LICENSE_CERTIFICATE")}
            <TouchableOpacity
              style={submitButtonStyle}
              onPress={() => {
                submit().catch(() => {});
              }}
              disabled={!canSubmit || submitting}
              accessibilityRole="button"
              accessibilityLabel="Soumettre la demande"
              accessibilityHint="Envoie les deux documents pour validation"
              accessibilityState={{
                disabled: !canSubmit || submitting,
                busy: submitting,
              }}
              testID="license-renewal-submit"
            >
              {submitting ? (
                <ActivityIndicator
                  size="small"
                  color={submitLabelStyle.color}
                />
              ) : (
                <AppText variant="button" style={submitLabelStyle}>
                  Soumettre la demande
                </AppText>
              )}
            </TouchableOpacity>
          </>
        )}

        {request && step === "submitted" && (
          <View
            style={[
              styles.statusCard,
              {
                backgroundColor: currentTheme.surface,
                borderColor: currentTheme.border,
              },
            ]}
          >
            <FileText size={48} color={currentTheme.primary} />
            <AppText
              variant="h2"
              style={statusTitleStyle}
              accessibilityRole="header"
            >
              Demande soumise
            </AppText>
            <AppText variant="body" style={statusSubtitleStyle}>
              Votre demande de renouvellement est en attente de validation par
              un administrateur. Vous serez notifié dès qu’elle sera traitée.
            </AppText>
          </View>
        )}

        {request && step === "approved" && (
          <View
            style={[
              styles.statusCard,
              {
                backgroundColor: currentTheme.surface,
                borderColor: currentTheme.border,
              },
            ]}
          >
            <CheckCircle2 size={48} color="#4CAF50" />
            <AppText
              variant="h2"
              style={statusTitleStyle}
              accessibilityRole="header"
            >
              Licence renouvelée
            </AppText>
            <AppText variant="body" style={statusSubtitleStyle}>
              Votre licence a été renouvelée avec succès. Elle est valable
              jusqu’au 31 août de la saison en cours, ou de la saison suivante
              si vous l’avez renouvelée entre le 1er juillet et le 31 août.
            </AppText>
          </View>
        )}

        {request && step === "rejected" && (
          <View
            style={[
              styles.statusCard,
              {
                backgroundColor: currentTheme.surface,
                borderColor: currentTheme.border,
              },
            ]}
          >
            <XCircle size={48} color={currentTheme.danger} />
            <AppText
              variant="h2"
              style={statusTitleStyle}
              accessibilityRole="header"
            >
              Demande refusée
            </AppText>
            {rejectionLabel ? (
              <>
                <AppText variant="body" weight="600" style={statusTitleStyle}>
                  {`Motif : ${rejectionLabel}`}
                </AppText>
                {reviewComment ? (
                  <View
                    style={[
                      styles.commentBox,
                      { backgroundColor: currentTheme.background },
                    ]}
                  >
                    <AppText
                      variant="caption"
                      weight="600"
                      style={ocrTextStyle}
                    >
                      Commentaire de l’administrateur
                    </AppText>
                    <AppText
                      variant="body"
                      style={{ color: currentTheme.text }}
                    >
                      {reviewComment}
                    </AppText>
                  </View>
                ) : null}
                <AppText variant="body" style={statusSubtitleStyle}>
                  Vous pouvez déposer une nouvelle demande avec des documents
                  conformes.
                </AppText>
              </>
            ) : (
              <AppText variant="body" style={statusSubtitleStyle}>
                Votre demande n’a pas pu être validée. Vous pouvez déposer une
                nouvelle demande avec des documents conformes.
              </AppText>
            )}
            <TouchableOpacity
              accessibilityRole="button"
              style={retryButtonStyle}
              onPress={() => {
                startOrGetDraft().catch(() => {});
              }}
            >
              <AppText variant="button" style={styles.whiteText}>
                Nouvelle demande
              </AppText>
            </TouchableOpacity>
          </View>
        )}
      </ScrollView>

      <PinnedHeader
        theme={currentTheme}
        isDark={isDark}
        title="Renouvellement de licence"
        onHeightChange={setHeaderH}
        left={<BackButton onPress={() => navigation.goBack()} />}
      />
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: 1,
  },
  backBtn: {
    width: 44,
    height: 44,
    justifyContent: "center",
    alignItems: "center",
  },
  scroll: { flex: 1 },
  scrollContent: { padding: 20, paddingBottom: 40 },
  centered: {
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 40,
  },
  intro: { marginBottom: 20, textAlign: "center" },
  primaryButton: {
    paddingVertical: 14,
    paddingHorizontal: 24,
    borderRadius: 12,
    alignItems: "center",
    minWidth: 200,
  },
  whiteText: { color: "#fff" },
  docCard: {
    borderRadius: 16,
    borderWidth: 1,
    padding: 16,
    marginBottom: 16,
  },
  docHeader: {
    flexDirection: "row",
    alignItems: "center",
    paddingBottom: 12,
    borderBottomWidth: 1,
  },
  badge: {
    flexDirection: "row",
    alignItems: "center",
    marginLeft: "auto",
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8,
    gap: 4,
  },
  badgeText: { color: "#fff" },
  ocrBox: {
    padding: 12,
    borderRadius: 8,
    marginTop: 12,
    marginBottom: 12,
  },
  commentBox: {
    alignSelf: "stretch",
    gap: 4,
    padding: 12,
    borderRadius: 8,
    marginTop: 12,
  },
  uploadBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 12,
    paddingHorizontal: 16,
    borderRadius: 10,
    borderWidth: 1,
  },
  statusCard: {
    borderRadius: 16,
    borderWidth: 1,
    padding: 24,
    alignItems: "center",
  },
  docHeaderTitle: {
    marginLeft: 8,
  },
  uploadBtnLabel: {
    marginLeft: 8,
  },
  statusTitle: {
    marginTop: 16,
    textAlign: "center" as const,
  },
  statusSubtitle: {
    marginTop: 8,
    textAlign: "center" as const,
  },
  statusActionButton: {
    marginTop: 24,
  },
  loadingText: {
    marginTop: 12,
  },
});
