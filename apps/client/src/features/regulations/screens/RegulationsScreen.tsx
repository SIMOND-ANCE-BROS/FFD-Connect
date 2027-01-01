import { useNavigation } from "@react-navigation/native";
import { ChevronDown, ChevronUp } from "lucide-react-native";
import React, { useMemo, useState } from "react";
import {
  FlatList,
  Pressable,
  ScrollView,
  StatusBar,
  StyleSheet,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { AppText } from "../../../components/AppText";
import { BackButton } from "../../../components/BackButton";
import { FilterChip } from "../../../components/FilterChip";
import { PinnedHeader } from "../../../components/PinnedHeader";
import { SearchBar } from "../../../components/SearchBar";
import { useTheme } from "../../../context/ThemeContext";
import { useAnnounce } from "../../../hooks/useAnnounce";
import {
  REGULATION,
  REGULATION_TOPICS,
  RULEBOOK_NAMES,
  type RegulationTopic,
} from "../data/regulations";
import {
  highlightParts,
  type RegulationMatch,
  searchRegulations,
} from "../utils/searchRegulations";

const NO_MATCH =
  "Aucun article ne contient tous ces mots. Essayez un seul mot, ou un autre thème.";

/** Search in the federation's rulebook, by topic and keyword (#7). Offline. */
export const RegulationsScreen = () => {
  const { theme, isDark } = useTheme();
  const insets = useSafeAreaInsets();
  const navigation = useNavigation();
  const [headerH, setHeaderH] = useState(insets.top + 150);
  const [query, setQuery] = useState("");
  const [topic, setTopic] = useState<RegulationTopic | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);

  const matches = useMemo(
    () => searchRegulations(REGULATION.articles, query, topic),
    [query, topic],
  );
  useAnnounce(matches.length === 0 ? NO_MATCH : null);

  const highlighted = (text: string) =>
    highlightParts(text, query).map((part, index) =>
      part.highlighted ? (
        <AppText
          key={index}
          variant="body"
          weight="bold"
          color={theme.primaryText}
          style={{ backgroundColor: `${theme.primary}26` }}
        >
          {part.text}
        </AppText>
      ) : (
        part.text
      ),
    );

  const renderMatch = ({ item }: { item: RegulationMatch }) => {
    const { article, excerpts } = item;
    const open = openId === article.id;
    const source = [
      RULEBOOK_NAMES[article.rulebook],
      article.reference.toLowerCase(),
      ...(article.page ? [`page ${article.page}`] : []),
    ].join(", ");
    const Chevron = open ? ChevronUp : ChevronDown;
    const shown = open ? article.paragraphs : excerpts;
    return (
      <View
        style={[
          styles.card,
          { backgroundColor: theme.surface, borderColor: theme.border },
        ]}
      >
        <Pressable
          onPress={() => setOpenId(open ? null : article.id)}
          accessibilityRole="button"
          accessibilityState={{ expanded: open }}
          accessibilityLabel={`${source}, ${article.title}`}
          accessibilityHint={
            open ? "Referme cet article" : "Affiche tout l'article"
          }
          testID={`regulation-${article.id}`}
          style={styles.cardHeader}
        >
          <View style={styles.flex}>
            <AppText variant="caption" color={theme.textSecondary}>
              {source}
            </AppText>
            <AppText variant="body" weight="bold" color={theme.text}>
              {article.title}
            </AppText>
          </View>
          <Chevron size={20} color={theme.textSecondary} />
        </Pressable>
        {shown.map((paragraph, index) => (
          <AppText key={index} variant="body" color={theme.text}>
            {highlighted(paragraph)}
          </AppText>
        ))}
      </View>
    );
  };

  return (
    <View style={[styles.flex, { backgroundColor: theme.background }]}>
      <StatusBar barStyle={theme.statusBarStyle} />
      <FlatList
        data={matches}
        renderItem={renderMatch}
        keyExtractor={(item) => item.article.id}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        contentContainerStyle={[
          styles.content,
          { paddingTop: headerH + 12, paddingBottom: insets.bottom + 24 },
        ]}
        ListHeaderComponent={
          <AppText variant="caption" color={theme.textSecondary}>
            {`${REGULATION.name}, ${REGULATION.version}. Seul le texte publié par la fédération fait foi.`}
          </AppText>
        }
        ListEmptyComponent={
          <AppText
            variant="body"
            align="center"
            color={theme.textSecondary}
            style={styles.empty}
            testID="regulations-empty"
            accessibilityLiveRegion="polite"
          >
            {NO_MATCH}
          </AppText>
        }
      />
      <PinnedHeader
        theme={theme}
        isDark={isDark}
        title="Règlements"
        left={<BackButton onPress={() => navigation.goBack()} />}
        onHeightChange={setHeaderH}
      >
        <SearchBar
          value={query}
          onChangeText={setQuery}
          placeholder="Ex. : tenue Junior I, réclamation"
          testID="regulations-search"
        />
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={styles.chips}
        >
          {REGULATION_TOPICS.map(({ value, label }) => (
            <FilterChip
              key={value}
              label={label}
              selected={topic === value}
              onPress={() => setTopic(topic === value ? null : value)}
              testID={`regulations-topic-${value}`}
            />
          ))}
        </ScrollView>
      </PinnedHeader>
    </View>
  );
};

const styles = StyleSheet.create({
  flex: { flex: 1 },
  content: { paddingHorizontal: 16, gap: 12 },
  card: { padding: 14, borderRadius: 14, borderWidth: 1, gap: 8 },
  cardHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    minHeight: 44,
  },
  chips: { gap: 8, paddingHorizontal: 16, paddingVertical: 8 },
  empty: { marginTop: 32 },
});
