import { useNavigation } from "@react-navigation/native";
import { FlashList } from "@shopify/flash-list";
import { Megaphone } from "lucide-react-native";
import React, { useState } from "react";
import { ActivityIndicator, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { AppButton } from "../../../components/AppButton";
import { AppText } from "../../../components/AppText";
import { BackButton } from "../../../components/BackButton";
import { PinnedHeader } from "../../../components/PinnedHeader";
import { useTheme } from "../../../context/ThemeContext";
import type { ClubAnnouncementDto } from "../../../services/api/club-announcement-api";
import { announce } from "../../../utils/announce";
import { SendAnnouncementModal } from "../components/SendAnnouncementModal";
import { useClubAnnouncements } from "../hooks/useClubAnnouncements";

const sentAt = (iso: string) =>
  new Date(iso).toLocaleString("fr-FR", {
    day: "numeric",
    month: "long",
    hour: "2-digit",
    minute: "2-digit",
  });

const members = (count: number) => `${count} membre${count > 1 ? "s" : ""}`;

function audienceText(memberCount: number, remaining: number): string {
  if (memberCount === 0) {
    return "Aucun membre de votre club n'utilise encore l'application.";
  }
  const reach = `Votre message arrive en notification chez ${memberCount > 1 ? "les " : ""}${members(memberCount)} de votre club et reste dans leur centre de notifications.`;
  if (remaining === 0) {
    return `${reach} Vous avez atteint la limite d'annonces sur 24 heures.`;
  }
  return `${reach} Encore ${remaining} annonce${remaining > 1 ? "s" : ""} possible${remaining > 1 ? "s" : ""} sur 24 heures.`;
}

/** Announcements of the club to its members (#646): history and sending. */
export const ClubAnnouncementsScreen = () => {
  const { theme, isDark } = useTheme();
  const insets = useSafeAreaInsets();
  const navigation = useNavigation();
  const [headerH, setHeaderH] = useState(insets.top + 80);
  const [writing, setWriting] = useState(false);
  const { announcements, send } = useClubAnnouncements();

  const pages = announcements.data?.pages;
  const latest = pages?.[0];
  const rows = pages?.flatMap((page) => page.data) ?? [];

  const renderAnnouncement = ({ item }: { item: ClubAnnouncementDto }) => (
    <View
      style={[styles.card, { backgroundColor: theme.surface }]}
      testID={`announcement-${item.id}`}
    >
      <AppText variant="body" weight="bold" style={{ color: theme.text }}>
        {item.title}
      </AppText>
      <AppText variant="body" style={{ color: theme.text }}>
        {item.body}
      </AppText>
      <AppText variant="caption" style={{ color: theme.textSecondary }}>
        {sentAt(item.createdAt)} · {members(item.recipientCount)}
        {item.sentByName ? ` · ${item.sentByName}` : ""}
      </AppText>
    </View>
  );

  return (
    <View style={[styles.flex1, { backgroundColor: theme.background }]}>
      <FlashList
        data={rows}
        renderItem={renderAnnouncement}
        keyExtractor={(item) => item.id}
        onEndReached={() => {
          if (announcements.hasNextPage && !announcements.isFetchingNextPage) {
            announcements.fetchNextPage().catch(() => {});
          }
        }}
        onEndReachedThreshold={0.5}
        contentContainerStyle={{
          ...styles.content,
          paddingTop: headerH,
          paddingBottom: insets.bottom + 20,
        }}
        ListHeaderComponent={
          latest ? (
            <View style={styles.header}>
              <AppText variant="body" style={{ color: theme.textSecondary }}>
                {audienceText(latest.memberCount, latest.remainingToday)}
              </AppText>
              <AppButton
                title="Écrire une annonce"
                icon={<Megaphone size={18} color={theme.onPrimary} />}
                disabled={
                  latest.memberCount === 0 || latest.remainingToday === 0
                }
                onPress={() => setWriting(true)}
                testID="announcement-write"
                accessibilityHint="Ouvre le formulaire d'une annonce"
              />
            </View>
          ) : null
        }
        ListEmptyComponent={
          announcements.isLoading ? (
            <ActivityIndicator
              size="large"
              color={theme.primary}
              style={styles.empty}
              accessibilityLabel="Chargement des annonces"
              accessibilityHint="Patientez quelques secondes"
            />
          ) : (
            <View style={styles.empty}>
              <AppText
                variant="body"
                align="center"
                style={{ color: theme.textSecondary }}
              >
                {announcements.isError
                  ? "Impossible de charger les annonces. Vérifiez votre connexion et réessayez."
                  : "Votre club n'a pas encore envoyé d'annonce."}
              </AppText>
              {announcements.isError && (
                <AppButton
                  variant="outline"
                  size="compact"
                  title="Réessayer"
                  onPress={() => {
                    announcements.refetch().catch(() => {});
                  }}
                  testID="announcement-retry"
                  accessibilityHint="Recharge les annonces"
                />
              )}
            </View>
          )
        }
      />
      <PinnedHeader
        theme={theme}
        isDark={isDark}
        title="Annonces"
        left={<BackButton onPress={() => navigation.goBack()} />}
        onHeightChange={setHeaderH}
      />
      {writing && latest && (
        <SendAnnouncementModal
          theme={theme}
          memberCount={latest.memberCount}
          onSend={async (body) => {
            await send(body);
            announce("Annonce envoyée");
          }}
          onClose={() => setWriting(false)}
        />
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  flex1: { flex: 1 },
  content: { padding: 20 },
  header: { gap: 16, marginBottom: 20 },
  card: { borderRadius: 16, padding: 16, gap: 6, marginBottom: 12 },
  empty: { alignItems: "center", gap: 12, paddingVertical: 32 },
});
