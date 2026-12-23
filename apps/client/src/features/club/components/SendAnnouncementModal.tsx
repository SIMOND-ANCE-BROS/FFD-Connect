import React, { useState } from "react";
import { StyleSheet } from "react-native";
import { AppText } from "../../../components/AppText";
import { FormField } from "../../../components/FormField";
import { FormModal } from "../../../components/FormModal";
import type { AppTheme } from "../../../context/ThemeContext";
import { uuidV4 } from "../../../services/analytics/usageRecorder";
import type { SendClubAnnouncementDto } from "../../../services/api/club-announcement-api";

/** Same limits as the API (`SendClubAnnouncementDto`). */
const TITLE_MAX = 65;
const BODY_MAX = 500;

interface SendAnnouncementModalProps {
  theme: AppTheme;
  memberCount: number;
  onSend: (body: SendClubAnnouncementDto) => Promise<unknown>;
  onClose: () => void;
}

/** Writes an announcement to every member of the club (#646). */
export function SendAnnouncementModal({
  theme,
  memberCount,
  onSend,
  onClose,
}: SendAnnouncementModalProps) {
  // One id per form: sending it again after a lost answer is refused.
  const [id] = useState(() => uuidV4(Math.random));
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");

  return (
    <FormModal
      theme={theme}
      title="Nouvelle annonce"
      submitTitle={
        memberCount > 1 ? `Envoyer à ${memberCount} membres` : "Envoyer"
      }
      submitDisabled={!title.trim() || !body.trim()}
      onSubmit={() => onSend({ id, title: title.trim(), body: body.trim() })}
      onClose={onClose}
      testID="send-announcement-modal"
    >
      <FormField
        theme={theme}
        label="Titre"
        hint="Première ligne de la notification"
        value={title}
        onChangeText={setTitle}
        placeholder="Ex. Inscriptions à l'Open de Lyon"
        maxLength={TITLE_MAX}
        testID="announcement-title"
      />
      <FormField
        theme={theme}
        label="Message"
        hint="Texte que vos membres recevront"
        value={body}
        onChangeText={setBody}
        placeholder="Ex. Pensez à vous inscrire avant vendredi."
        maxLength={BODY_MAX}
        multiline
        style={styles.message}
        testID="announcement-body"
      />
      <AppText variant="caption" style={{ color: theme.textSecondary }}>
        {body.length} / {BODY_MAX} caractères. Une annonce envoyée ne peut plus
        être modifiée ni retirée.
      </AppText>
    </FormModal>
  );
}

const styles = StyleSheet.create({
  message: { minHeight: 110, textAlignVertical: "top" },
});
