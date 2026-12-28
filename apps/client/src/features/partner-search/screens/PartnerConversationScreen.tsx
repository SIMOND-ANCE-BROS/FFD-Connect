import { NativeStackScreenProps } from "@react-navigation/native-stack";
import { EllipsisVertical, SendHorizontal, WifiOff } from "lucide-react-native";
import React, { useState } from "react";
import {
  ActivityIndicator,
  FlatList,
  KeyboardAvoidingView,
  Platform,
  StyleSheet,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { AppText } from "../../../components/AppText";
import { KEYBOARD_TOOLBAR_SPACE } from "../../../components/keyboardSpace";
import { ScreenLoader } from "../../../components/ScreenLoader";
import { useTheme } from "../../../context/ThemeContext";
import { RootStackParamList } from "../../../navigation/types";
import type { PartnerSearchMessageDto } from "../../../services/api/partner-search-api";
import { joinA11yLabel } from "../../../utils/a11y";
import { announce } from "../../../utils/announce";
import { HeaderIconButton } from "../components/HeaderIconButton";
import { PartnerNotice } from "../components/PartnerNotice";
import { PartnerSafety } from "../components/PartnerSafety";
import { PartnerScreen } from "../components/PartnerScreen";
import { usePartnerConversation } from "../hooks/usePartnerConversation";
import { MESSAGE_MAX, messageDate } from "../utils/partnerSearchCopy";

type Props = NativeStackScreenProps<RootStackParamList, "PartnerConversation">;

const SAFETY_NOTE =
  "Restez dans l'application pour les premiers échanges et retrouvez-vous dans un lieu de danse.";

/** Private messages between two people who chose each other. */
export const PartnerConversationScreen: React.FC<Props> = ({
  navigation,
  route,
}) => {
  const { theme } = useTheme();
  const { matchId } = route.params;
  const { query, messages, match, send } = usePartnerConversation(matchId);
  const [text, setText] = useState("");
  const body = text.trim();

  const submit = () => {
    if (!body || send.isPending) return;
    send.mutate(body, {
      onSuccess: () => setText(""),
      onError: (e) => announce(e.message),
    });
  };
  const profile = match?.profile;

  const content = (headerH: number) => {
    if (query.isLoading) {
      return (
        <ScreenLoader
          testID="partner-conversation-loading"
          style={{ paddingTop: headerH + 40 }}
        />
      );
    }
    if (!match) {
      return (
        <View style={{ paddingTop: headerH + 40 }}>
          <PartnerNotice
            Icon={WifiOff}
            title="Discussion indisponible"
            text={query.error?.message ?? "Réessayez."}
            action={{
              title: "Réessayer",
              onPress: () => void query.refetch(),
            }}
            testID="partner-conversation-error"
          />
        </View>
      );
    }
    return (
      <>
        <FlatList
          inverted
          data={messages}
          keyExtractor={(message) => message.id}
          renderItem={({ item }) => (
            <Bubble message={item} from={match.displayName} />
          )}
          onEndReached={() => {
            if (query.hasNextPage && !query.isFetching) {
              void query.fetchNextPage();
            }
          }}
          // Inverted: the footer is the top of the conversation.
          ListFooterComponent={
            query.isFetchingNextPage ? (
              <ActivityIndicator color={theme.primary} />
            ) : (
              <AppText variant="caption" align="center" style={styles.note}>
                {SAFETY_NOTE}
              </AppText>
            )
          }
          contentContainerStyle={[
            styles.messages,
            // Bottom of an inverted list: the pinned header is there.
            { paddingBottom: headerH },
          ]}
          keyboardShouldPersistTaps="handled"
          testID="partner-messages"
        />
        {match.closed ? (
          <View style={[styles.closed, { borderTopColor: theme.border }]}>
            <AppText variant="body" color={theme.textSecondary}>
              Cette discussion est terminée. Elle sera effacée dans les 30
              jours.
            </AppText>
            <PartnerSafety
              target={{ matchId }}
              displayName={match.displayName}
              closed
              onGone={() => navigation.popTo("PartnerMatches")}
            />
          </View>
        ) : (
          <View style={[styles.composer, { borderTopColor: theme.border }]}>
            {send.error && (
              <AppText
                variant="caption"
                color={theme.dangerText}
                testID="partner-send-error"
              >
                {send.error.message}
              </AppText>
            )}
            <View style={styles.inputRow}>
              <TextInput
                value={text}
                onChangeText={setText}
                multiline
                maxLength={MESSAGE_MAX}
                placeholder="Votre message"
                placeholderTextColor={theme.placeholder}
                accessibilityLabel="Votre message"
                accessibilityHint={`Écrivez à ${match.displayName}`}
                testID="partner-message-input"
                style={[
                  styles.input,
                  {
                    color: theme.text,
                    borderColor: theme.border,
                    backgroundColor: theme.inputBackground,
                  },
                ]}
              />
              <TouchableOpacity
                onPress={submit}
                disabled={!body || send.isPending}
                accessibilityRole="button"
                accessibilityLabel="Envoyer"
                accessibilityHint="Envoie votre message"
                accessibilityState={{
                  disabled: !body || send.isPending,
                  busy: send.isPending,
                }}
                testID="partner-send"
                style={[
                  styles.send,
                  {
                    backgroundColor: body
                      ? theme.primaryFill
                      : theme.disabledFill,
                  },
                ]}
              >
                {send.isPending ? (
                  <ActivityIndicator color={theme.onPrimary} />
                ) : (
                  <SendHorizontal
                    size={20}
                    color={body ? theme.onPrimary : theme.onDisabled}
                  />
                )}
              </TouchableOpacity>
            </View>
          </View>
        )}
      </>
    );
  };

  return (
    <PartnerScreen
      title={match?.displayName ?? "Discussion"}
      onBack={() => navigation.goBack()}
      right={
        profile ? (
          <HeaderIconButton
            Icon={EllipsisVertical}
            label="Profil, signaler ou bloquer"
            hint={`Ouvre le profil de ${profile.displayName}`}
            onPress={() =>
              navigation.navigate("PartnerProfile", { card: profile, matchId })
            }
            testID="partner-conversation-profile"
          />
        ) : undefined
      }
    >
      {(headerH) => (
        <KeyboardAvoidingView
          behavior={Platform.OS === "ios" ? "padding" : "height"}
          keyboardVerticalOffset={KEYBOARD_TOOLBAR_SPACE}
          style={styles.fill}
          testID="partner-conversation-keyboard"
        >
          {content(headerH)}
        </KeyboardAvoidingView>
      )}
    </PartnerScreen>
  );
};

function Bubble({
  message,
  from,
}: {
  message: PartnerSearchMessageDto;
  from: string;
}) {
  const { theme } = useTheme();
  const { mine, body, createdAt, read } = message;
  const date = messageDate(createdAt);
  return (
    <View
      style={[styles.line, mine && styles.mine]}
      accessible
      accessibilityLabel={joinA11yLabel([
        mine ? "Vous" : from,
        body,
        date,
        mine && read && "lu",
      ])}
      accessibilityHint="Message de la discussion"
      testID={`partner-message-${message.id}`}
    >
      <View
        style={[
          styles.bubble,
          mine
            ? { backgroundColor: theme.primaryFill }
            : {
                backgroundColor: theme.surface,
                borderColor: theme.border,
                borderWidth: 1,
              },
        ]}
      >
        <AppText variant="body" color={mine ? theme.onPrimary : theme.text}>
          {body}
        </AppText>
      </View>
      <AppText variant="caption">
        {mine && read ? `${date} · Lu` : date}
      </AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  messages: { flexGrow: 1, gap: 12, paddingHorizontal: 16, paddingTop: 12 },
  note: { padding: 16 },
  line: { alignItems: "flex-start", gap: 2 },
  mine: { alignItems: "flex-end" },
  bubble: {
    maxWidth: "82%",
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 18,
  },
  closed: { gap: 8, padding: 16, borderTopWidth: 1 },
  composer: { gap: 6, padding: 12, borderTopWidth: 1 },
  inputRow: { flexDirection: "row", alignItems: "flex-end", gap: 10 },
  input: {
    flex: 1,
    minHeight: 44,
    maxHeight: 120,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderWidth: 1,
    borderRadius: 22,
    fontSize: 16,
  },
  send: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: "center",
    justifyContent: "center",
  },
});
