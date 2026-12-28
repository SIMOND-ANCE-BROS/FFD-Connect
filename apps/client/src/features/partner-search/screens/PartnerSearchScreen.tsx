import { NativeStackScreenProps } from "@react-navigation/native-stack";
import {
  HeartHandshake,
  ListFilter,
  MessageCircle,
  SearchX,
  ShieldAlert,
  UserRound,
} from "lucide-react-native";
import React, { useState } from "react";
import { ScrollView, StyleSheet, TouchableOpacity, View } from "react-native";
import { AppText } from "../../../components/AppText";
import { FilterSheet } from "../../../components/FilterSheet";
import { ScreenLoader } from "../../../components/ScreenLoader";
import { useTheme } from "../../../context/ThemeContext";
import { RootStackParamList } from "../../../navigation/types";
import type {
  PartnerSearchCardDto,
  PartnerSearchFilters,
} from "../../../services/api/partner-search-api";
import { joinA11yLabel } from "../../../utils/a11y";
import { ChipChoice, optionsOf } from "../components/ChipChoice";
import { ChoiceButtons, ChoiceError } from "../components/ChoiceButtons";
import { HeaderIconButton } from "../components/HeaderIconButton";
import { PartnerNotice } from "../components/PartnerNotice";
import { PartnerPhoto } from "../components/PartnerPhoto";
import { PartnerScreen } from "../components/PartnerScreen";
import { SwipeCard } from "../components/SwipeCard";
import { usePartnerChoice } from "../hooks/usePartnerChoice";
import {
  useMyPartnerProfile,
  usePartnerCandidates,
  usePartnerMatches,
} from "../hooks/usePartnerSearch";
import {
  formatHeight,
  levelLabel,
  REFUSAL_COPY,
  REGIONS,
  STYLE_LABELS,
} from "../utils/partnerSearchCopy";

type Props = NativeStackScreenProps<RootStackParamList, "PartnerSearch">;

const REGION_OPTIONS = REGIONS.map((value) => ({ value, label: value }));

/** Partner search (#8): one profile at a time, to pass or to dance with. */
export const PartnerSearchScreen: React.FC<Props> = ({ navigation }) => {
  const mine = useMyPartnerProfile();
  const allowed = mine.data?.refusal === null;
  const visible = allowed && mine.data?.profile?.visible === true;
  const [filters, setFilters] = useState<PartnerSearchFilters>({});
  const [filtersOpen, setFiltersOpen] = useState(false);
  const query = usePartnerCandidates(filters, visible);
  const matches = usePartnerMatches({
    enabled: allowed && !!mine.data?.profile,
  });
  const { decide, error } = usePartnerChoice((card, matchId) => {
    if (matchId) navigation.navigate("PartnerMatch", { matchId, card });
  });
  const unread = matches.data?.some((match) => match.unread) ?? false;
  const activeCount = Object.values(filters).filter(Boolean).length;
  const openMine = () => navigation.navigate("PartnerSearchMe");

  const content = (headerH: number) => {
    const notice = (props: React.ComponentProps<typeof PartnerNotice>) => (
      <ScrollView
        contentContainerStyle={[styles.notice, { paddingTop: headerH }]}
      >
        <PartnerNotice {...props} />
      </ScrollView>
    );
    if (mine.isLoading || (visible && query.isLoading)) {
      return (
        <ScreenLoader
          testID="partner-search-loading"
          style={{ paddingTop: headerH + 40 }}
        />
      );
    }
    if (!mine.data || (visible && !query.data)) {
      return notice({
        Icon: SearchX,
        title: "Chargement impossible",
        text: (mine.error ?? query.error)?.message ?? "Réessayez.",
        action: {
          title: "Réessayer",
          onPress: () => void (mine.data ? query : mine).refetch(),
        },
        testID: "partner-search-error",
      });
    }
    if (mine.data.refusal) {
      return notice({
        Icon: ShieldAlert,
        ...REFUSAL_COPY[mine.data.refusal],
        testID: "partner-search-refused",
      });
    }
    if (!mine.data.profile) {
      return notice({
        Icon: HeartHandshake,
        title: "Trouvez votre partenaire de danse",
        text: "Créez votre profil : il n'est montré qu'aux licenciés adultes qui cherchent aussi. Vous pouvez vous écrire quand vous vous êtes choisis tous les deux.",
        action: { title: "Créer mon profil", onPress: openMine },
        testID: "partner-search-intro",
      });
    }
    if (!mine.data.profile.visible) {
      return notice({
        Icon: UserRound,
        title: "Votre profil est masqué",
        text: "Rendez-le visible pour voir les autres profils.",
        action: { title: "Modifier mon profil", onPress: openMine },
        testID: "partner-search-hidden",
      });
    }
    const card = query.data?.[0];
    if (!card) {
      if (query.isFetching) {
        return <ScreenLoader style={{ paddingTop: headerH + 40 }} />;
      }
      return notice({
        Icon: SearchX,
        title: "Personne pour l'instant",
        text: activeCount
          ? "Aucun profil ne correspond à vos filtres."
          : "Vous avez vu tous les profils qui correspondent au vôtre. Revenez plus tard.",
        action: activeCount
          ? { title: "Retirer les filtres", onPress: () => setFilters({}) }
          : { title: "Actualiser", onPress: () => void query.refetch() },
        testID: "partner-search-empty",
      });
    }
    return (
      <View style={[styles.deck, { paddingTop: headerH }]}>
        <SwipeCard
          key={card.profileId}
          onSwipe={(liked) => decide(card, liked)}
          onPress={() => navigation.navigate("PartnerProfile", { card })}
        >
          {(press) => <CandidateCard card={card} onOpen={press} />}
        </SwipeCard>
        <ChoiceError text={error} />
        <ChoiceButtons
          displayName={card.displayName}
          onChoose={(liked) => decide(card, liked)}
        />
      </View>
    );
  };

  return (
    <>
      <PartnerScreen
        title="Partenaire"
        onBack={() => navigation.goBack()}
        right={
          allowed && mine.data?.profile ? (
            <>
              {visible && (
                <HeaderIconButton
                  Icon={ListFilter}
                  label={
                    activeCount
                      ? `Filtres, ${activeCount} actif${activeCount > 1 ? "s" : ""}`
                      : "Filtres"
                  }
                  hint="Choisit une région ou une danse"
                  onPress={() => setFiltersOpen(true)}
                  dot={activeCount > 0 && "info"}
                  testID="partner-filters"
                />
              )}
              <HeaderIconButton
                Icon={MessageCircle}
                label={
                  unread ? "Mes discussions, message non lu" : "Mes discussions"
                }
                hint="Ouvre vos discussions"
                onPress={() => navigation.navigate("PartnerMatches")}
                dot={unread && "alert"}
                testID="partner-matches"
              />
              <HeaderIconButton
                Icon={UserRound}
                label="Mon profil"
                hint="Ouvre votre profil de recherche"
                onPress={openMine}
                testID="partner-me"
              />
            </>
          ) : undefined
        }
      >
        {content}
      </PartnerScreen>
      <FilterSheet
        visible={filtersOpen}
        onClose={() => setFiltersOpen(false)}
        onReset={() => setFilters({})}
        activeCount={activeCount}
      >
        <ChipChoice
          title="Danses"
          options={optionsOf(STYLE_LABELS)}
          isSelected={(style) => filters.style === style}
          onPress={(style) =>
            setFilters((f) => ({
              ...f,
              style: f.style === style ? undefined : style,
            }))
          }
          hint="Active ou retire ce filtre"
          testID="partner-filter-style"
        />
        <ChipChoice
          title="Région"
          options={REGION_OPTIONS}
          isSelected={(region) => filters.region === region}
          onPress={(region) =>
            setFilters((f) => ({
              ...f,
              region: f.region === region ? undefined : region,
            }))
          }
          hint="Active ou retire ce filtre"
          testID="partner-filter-region"
        />
      </FilterSheet>
    </>
  );
};

function CandidateCard({
  card,
  onOpen,
}: {
  card: PartnerSearchCardDto;
  onOpen: () => void;
}) {
  const { theme } = useTheme();
  const facts = [
    ...card.levels.map(levelLabel),
    formatHeight(card.heightCm),
    card.region,
  ];
  return (
    <TouchableOpacity
      activeOpacity={0.9}
      onPress={onOpen}
      accessibilityRole="button"
      accessibilityLabel={joinA11yLabel([
        card.displayName,
        ...facts,
        card.about,
      ])}
      accessibilityHint="Ouvre le profil"
      testID="partner-card"
      style={[
        styles.card,
        { backgroundColor: theme.surface, borderColor: theme.border },
      ]}
    >
      <PartnerPhoto
        photoId={card.photoIds[0]}
        label={`Photo de ${card.displayName}`}
        iconSize={120}
        style={styles.photo}
      />
      <View style={styles.infos}>
        <AppText variant="h2" style={styles.name}>
          {card.displayName}
        </AppText>
        <View style={styles.facts}>
          {facts.map((fact) => (
            <View
              key={fact}
              style={[styles.fact, { backgroundColor: `${theme.primary}1A` }]}
            >
              <AppText variant="caption" color={theme.primaryText}>
                {fact}
              </AppText>
            </View>
          ))}
        </View>
        {card.about ? (
          <AppText variant="body" numberOfLines={2}>
            {card.about}
          </AppText>
        ) : null}
      </View>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  notice: { flexGrow: 1, justifyContent: "center", paddingBottom: 40 },
  deck: { flex: 1, paddingHorizontal: 16 },
  card: {
    flex: 1,
    borderRadius: 20,
    borderWidth: 1,
    overflow: "hidden",
  },
  photo: { flex: 1 },
  infos: { gap: 8, padding: 16 },
  name: { marginBottom: 0 },
  facts: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  fact: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 12 },
});
