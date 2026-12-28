import { Ban, Flag, LogOut } from "lucide-react-native";
import React, { useState } from "react";
import { Alert, StyleSheet, TouchableOpacity, View } from "react-native";
import { AppText } from "../../../components/AppText";
import { FormField } from "../../../components/FormField";
import { FormModal } from "../../../components/FormModal";
import { RadioRows } from "../../../components/RadioRows";
import { ERROR_MESSAGES } from "../../../constants/errorMessages";
import { useTheme } from "../../../context/ThemeContext";
import type {
  PartnerSearchReportReason,
  PartnerSearchTargetDto,
} from "../../../services/api/partner-search-api";
import { announce } from "../../../utils/announce";
import { usePartnerSafety } from "../hooks/usePartnerSearch";
import { COMMENT_MAX, REPORT_REASONS } from "../utils/partnerSearchCopy";

const REPORTED = "Signalement envoyé, merci. Nous allons vérifier.";

const errorMessage = (e: unknown) =>
  e instanceof Error && e.message ? e.message : ERROR_MESSAGES.OPERATION_FAILED;

interface PartnerSafetyProps {
  /** Who: the conversation when there is one, else the profile. */
  target: PartnerSearchTargetDto;
  displayName: string;
  /** The person is gone from the search: leave the screen. */
  onGone: () => void;
  /** Already left by the other one: it can only be reported or erased. */
  closed?: boolean;
}

/** Report, block and, in a conversation, leave. */
export function PartnerSafety({
  target,
  displayName,
  onGone,
  closed = false,
}: PartnerSafetyProps) {
  const { theme } = useTheme();
  const { block, leave, report } = usePartnerSafety();
  const [reporting, setReporting] = useState(false);
  const [reported, setReported] = useState(false);
  const { matchId } = target;

  const confirm = (
    title: string,
    text: string,
    button: string,
    action: () => Promise<unknown>,
  ) =>
    Alert.alert(title, text, [
      { text: "Annuler", style: "cancel" },
      {
        text: button,
        style: "destructive",
        onPress: () => {
          action()
            .then(onGone)
            .catch((e: unknown) => Alert.alert("Erreur", errorMessage(e)));
        },
      },
    ]);

  const confirmBlock = () =>
    confirm(
      `Bloquer ${displayName} ?`,
      "Vous ne vous verrez plus dans la recherche et votre discussion sera fermée. La personne n'est pas prévenue.",
      "Bloquer",
      () => block.mutateAsync(target),
    );

  const confirmLeave = (id: string) =>
    confirm(
      closed ? "Supprimer la discussion ?" : "Quitter la discussion ?",
      "Elle disparaît de votre liste, et vous ne pourrez plus vous écrire.",
      closed ? "Supprimer" : "Quitter",
      () => leave.mutateAsync(id),
    );

  const row = (
    Icon: typeof Flag,
    title: string,
    hint: string,
    onPress: () => void,
    testID: string,
  ) => (
    <TouchableOpacity
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={title}
      accessibilityHint={hint}
      testID={testID}
      style={styles.row}
    >
      <Icon size={20} color={theme.dangerText} />
      <AppText variant="body" color={theme.dangerText}>
        {title}
      </AppText>
    </TouchableOpacity>
  );

  return (
    <View>
      {reported ? (
        <AppText
          variant="body"
          color={theme.successText}
          testID="partner-reported"
        >
          {REPORTED}
          {!closed && " Vous pouvez aussi bloquer cette personne."}
        </AppText>
      ) : (
        row(
          Flag,
          "Signaler",
          "Prévient l'équipe de FFD Connect",
          () => setReporting(true),
          "partner-report",
        )
      )}
      {!closed &&
        row(
          Ban,
          "Bloquer",
          "Demande une confirmation",
          confirmBlock,
          "partner-block",
        )}
      {matchId !== undefined &&
        row(
          LogOut,
          closed ? "Supprimer la discussion" : "Quitter la discussion",
          "Demande une confirmation",
          () => confirmLeave(matchId),
          "partner-leave",
        )}
      {reporting && (
        <ReportForm
          displayName={displayName}
          inConversation={matchId !== undefined}
          onClose={() => setReporting(false)}
          onSubmit={async (reason, comment) => {
            await report.mutateAsync({
              ...target,
              reason,
              ...(comment && { comment }),
            });
            setReported(true);
            announce(REPORTED);
          }}
        />
      )}
    </View>
  );
}

function ReportForm({
  displayName,
  inConversation,
  onSubmit,
  onClose,
}: {
  displayName: string;
  inConversation: boolean;
  onSubmit: (
    reason: PartnerSearchReportReason,
    comment: string,
  ) => Promise<unknown>;
  onClose: () => void;
}) {
  const { theme } = useTheme();
  const [reason, setReason] = useState<PartnerSearchReportReason | null>(null);
  const [comment, setComment] = useState("");
  return (
    <FormModal
      theme={theme}
      title={`Signaler ${displayName}`}
      submitTitle="Envoyer"
      submitDisabled={!reason}
      onSubmit={() =>
        reason ? onSubmit(reason, comment.trim()) : Promise.resolve()
      }
      onClose={onClose}
      testID="partner-report-form"
    >
      <RadioRows
        theme={theme}
        title="Pourquoi ?"
        options={REPORT_REASONS}
        value={reason}
        onChange={setReason}
        testID="partner-report-reason"
      />
      <FormField
        theme={theme}
        label="Précisions (facultatif)"
        hint="Expliquez ce qui s'est passé"
        value={comment}
        onChangeText={setComment}
        multiline
        maxLength={COMMENT_MAX}
        testID="partner-report-comment"
      />
      <AppText variant="caption">
        {inConversation
          ? "La personne n'est pas prévenue. Les derniers messages de la discussion sont joints au signalement."
          : "La personne n'est pas prévenue."}
      </AppText>
    </FormModal>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    minHeight: 48,
  },
});
