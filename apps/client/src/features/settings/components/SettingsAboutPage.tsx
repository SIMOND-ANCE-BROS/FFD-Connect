import * as Clipboard from "expo-clipboard";
import {
  Accessibility,
  Check,
  Copy,
  FileText,
  RefreshCw,
  Shield,
  type LucideIcon,
} from "lucide-react-native";
import React, { useCallback, useEffect, useRef, useState } from "react";
import { Alert, StyleSheet, View } from "react-native";
import { AppText } from "../../../components/AppText";
import type { AppTheme } from "../../../context/ThemeContext";
import { useBackendHealth } from "../../../hooks/useBackendHealth";
import { announce } from "../../../utils/announce";
import type { LegalDoc } from "../../legal/legalContent";
import {
  formatTechInfo,
  getTechInfo,
  type InfoLine as InfoLineData,
} from "../utils/techInfo";
import { styles } from "./settings.styles";
import { SettingsGroup, SettingsRow } from "./SettingsRow";

type ServerState = "checking" | "online" | "offline";

const SERVER_LABELS: Record<ServerState, string> = {
  checking: "Vérification…",
  online: "En ligne",
  offline: "Injoignable",
};

const LEGAL_ROWS: { doc: LegalDoc; label: string; icon: LucideIcon }[] = [
  { doc: "cgu", label: "Conditions générales d'utilisation", icon: FileText },
  { doc: "privacy", label: "Politique de confidentialité", icon: Shield },
  { doc: "mentions", label: "Mentions légales", icon: FileText },
  { doc: "accessibility", label: "Accessibilité", icon: Accessibility },
];

const InfoLine = ({
  theme,
  line,
  first,
}: {
  theme: AppTheme;
  line: InfoLineData;
  first: boolean;
}) => (
  <View
    accessible
    style={[
      local.line,
      !first && styles.borderTop,
      !first && { borderTopColor: theme.border },
    ]}
  >
    <AppText variant="body" color={theme.textSecondary} style={local.label}>
      {line.label}
    </AppText>
    <AppText variant="body" color={theme.text} style={local.value}>
      {line.value}
    </AppText>
  </View>
);

interface SettingsAboutPageProps {
  theme: AppTheme;
  onOpenLegal: (doc: LegalDoc) => void;
}

/** « À propos de l'app »: version, server state, support details, legal texts. */
export const SettingsAboutPage = ({
  theme,
  onOpenLegal,
}: SettingsAboutPageProps) => {
  const { checkHealth } = useBackendHealth();
  const [server, setServer] = useState<ServerState>("checking");
  const [copied, setCopied] = useState(false);
  const mounted = useRef(true);
  const { main, support } = getTechInfo();

  const checkServer = useCallback(async () => {
    setServer("checking");
    const online = await checkHealth().catch(() => false);
    if (mounted.current) setServer(online ? "online" : "offline");
  }, [checkHealth]);

  useEffect(() => {
    mounted.current = true;
    void checkServer();
    return () => {
      mounted.current = false;
    };
  }, [checkServer]);

  const copy = async () => {
    try {
      await Clipboard.setStringAsync(
        formatTechInfo([
          ...main,
          { label: "Serveur", value: SERVER_LABELS[server] },
          ...support,
        ]),
      );
      if (mounted.current) setCopied(true);
      announce("Informations copiées");
    } catch {
      Alert.alert("Erreur", "Impossible de copier les informations.");
    }
  };

  return (
    <>
      <SettingsGroup theme={theme}>
        {main.map((line, index) => (
          <InfoLine
            key={line.label}
            theme={theme}
            line={line}
            first={index === 0}
          />
        ))}
        <SettingsRow
          theme={theme}
          icon={RefreshCw}
          label="Serveur"
          detail={SERVER_LABELS[server]}
          busy={server === "checking"}
          action
          onPress={() => {
            void checkServer();
          }}
          accessibilityHint="Vérifie à nouveau si le serveur répond"
          testID="settings-server-status"
        />
      </SettingsGroup>

      <SettingsGroup theme={theme} title="Détails pour l'assistance">
        {support.map((line, index) => (
          <InfoLine
            key={line.label}
            theme={theme}
            line={line}
            first={index === 0}
          />
        ))}
        <SettingsRow
          theme={theme}
          icon={copied ? Check : Copy}
          label={copied ? "Informations copiées" : "Copier ces informations"}
          action
          onPress={() => {
            void copy();
          }}
          accessibilityHint="Copie la version et les détails du téléphone, à coller dans un message"
          testID="settings-copy-tech-info"
        />
      </SettingsGroup>

      <SettingsGroup theme={theme} title="Textes légaux">
        {LEGAL_ROWS.map(({ doc, label, icon }, index) => (
          <SettingsRow
            key={doc}
            theme={theme}
            icon={icon}
            label={label}
            first={index === 0}
            onPress={() => onOpenLegal(doc)}
            accessibilityHint={`Ouvre ${label}`}
            testID={`settings-legal-${doc}-button`}
          />
        ))}
      </SettingsGroup>
    </>
  );
};

const local = StyleSheet.create({
  line: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 16,
    minHeight: 48,
    paddingVertical: 12,
    paddingHorizontal: 16,
  },
  label: { flexShrink: 0 },
  value: { flex: 1, textAlign: "right" },
});
