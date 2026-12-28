import { useNavigation } from "@react-navigation/native";
import { NativeStackNavigationProp } from "@react-navigation/native-stack";
import { RootStackParamList } from "../../../navigation/types";
import { Plus } from "lucide-react-native";
import React, { useCallback, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  StyleSheet,
  TextInput,
  TouchableOpacity,
  View,
  type ViewInstance,
} from "react-native";
import { AppModal } from "../../../components/AppModal";
import { FlashList } from "@shopify/flash-list";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { AppButton } from "../../../components/AppButton";
import { AppText } from "../../../components/AppText";
import { DialogKeyboardView } from "../../../components/DialogKeyboardView";
import { BackButton } from "../../../components/BackButton";
import { PinnedHeader } from "../../../components/PinnedHeader";
import { SearchBar } from "../../../components/SearchBar";
import { useTheme } from "../../../context/ThemeContext";
import { ClubService } from "../services/ClubService";
import { TeamIcon } from "../../../components/icons/TeamIcon";
import { joinA11yLabel } from "../../../utils/a11y";
import { announce } from "../../../utils/announce";
import { useRestoreFocusOnClose } from "../../../utils/a11yFocus";
import { matchesSearch } from "../../../utils/searchText";

const LEVELS: Array<"Débutant" | "Intermédiaire"> = [
  "Débutant",
  "Intermédiaire",
];

export const ClubSoloTeamsScreen = () => {
  const { theme, isDark } = useTheme();
  const insets = useSafeAreaInsets();
  const navigation =
    useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const queryClient = useQueryClient();
  const [createModalVisible, setCreateModalVisible] = useState(false);
  const [newName, setNewName] = useState("");
  const [newLevel, setNewLevel] = useState<"Débutant" | "Intermédiaire">(
    "Débutant",
  );
  const [searchQuery, setSearchQuery] = useState("");
  const [headerH, setHeaderH] = useState(insets.top + 120);
  // Focus back on « Créer une équipe » when its modal closes (#22).
  const createButtonRef = useRef<ViewInstance>(null);
  useRestoreFocusOnClose(createModalVisible, createButtonRef);
  const closeCreateModal = () => {
    setCreateModalVisible(false);
    setNewName("");
  };

  const { data: teams = [], isLoading } = useQuery({
    queryKey: ["clubSoloTeams"],
    queryFn: () => ClubService.getSoloTeams(),
  });

  const filteredTeams = React.useMemo(() => {
    return teams.filter((t) => matchesSearch(searchQuery, t.name));
  }, [teams, searchQuery]);

  const refresh = useCallback(() => {
    queryClient
      .invalidateQueries({ queryKey: ["clubSoloTeams"] })
      .catch(() => {});
  }, [queryClient]);

  const handleCreate = async () => {
    const name = newName.trim();
    if (!name) {
      Alert.alert("Erreur", "Indiquez un nom pour l'équipe.");
      return;
    }
    try {
      await ClubService.createSoloTeam({ name, level: newLevel });
      setCreateModalVisible(false);
      setNewName("");
      setNewLevel("Débutant");
      refresh();
      announce(`Équipe ${name} créée`);
    } catch (e: unknown) {
      Alert.alert(
        "Erreur",
        (e as { response?: { data?: { message?: string } } }).response?.data
          ?.message ?? "Impossible de créer l'équipe.",
      );
    }
  };

  return (
    <View style={[styles.container, { backgroundColor: theme.background }]}>
      {isLoading ? (
        <View style={[styles.centered, { paddingTop: headerH }]}>
          <ActivityIndicator
            size="large"
            color={theme.primary}
            accessibilityLabel="Chargement des équipes"
            accessibilityHint="Patientez quelques secondes"
          />
        </View>
      ) : (
        <FlashList
          data={filteredTeams}
          keyExtractor={(t) => t.id}
          onRefresh={refresh}
          refreshing={isLoading}
          contentContainerStyle={[
            styles.listContent,
            { paddingTop: headerH, paddingBottom: insets.bottom + 100 },
          ]}
          renderItem={({ item }) => (
            <TouchableOpacity
              style={[styles.card, { backgroundColor: theme.surface }]}
              accessibilityRole="button"
              accessibilityLabel={joinA11yLabel([
                item.name,
                `niveau ${item.level}`,
                `${item.members.length} membre${item.members.length > 1 ? "s" : ""}`,
              ])}
              accessibilityHint="Ouvre l'équipe et ses membres"
              onPress={() =>
                navigation.navigate("ClubSoloTeamDetail", {
                  teamId: item.id,
                })
              }
            >
              <View
                style={[styles.avatar, { backgroundColor: theme.primaryFill }]}
              >
                <TeamIcon size={26} color="#fff" />
              </View>
              <View style={styles.cardBody}>
                <AppText
                  variant="body"
                  style={[styles.bold, { color: theme.text }]}
                >
                  {item.name}
                </AppText>
                <AppText
                  variant="caption"
                  style={{ color: theme.textSecondary }}
                >
                  Niveau {item.level} • {item.members.length} membre(s)
                </AppText>
              </View>
            </TouchableOpacity>
          )}
          ListEmptyComponent={
            <View style={styles.centered}>
              <TeamIcon size={56} color={theme.textSecondary} />
              <AppText
                variant="body"
                style={[styles.emptyText, { color: theme.textSecondary }]}
              >
                {searchQuery.trim()
                  ? "Aucune équipe trouvée"
                  : "Aucune équipe Solo Team"}
              </AppText>
            </View>
          }
        />
      )}

      <PinnedHeader
        theme={theme}
        isDark={isDark}
        title="Solo Teams"
        left={<BackButton onPress={() => navigation.goBack()} />}
        onHeightChange={setHeaderH}
      >
        <SearchBar
          value={searchQuery}
          onChangeText={setSearchQuery}
          placeholder="Rechercher une équipe…"
          testID="club-solo-teams-search"
        />
      </PinnedHeader>

      <TouchableOpacity
        ref={createButtonRef}
        style={[
          styles.fab,
          { backgroundColor: theme.primaryFill, bottom: insets.bottom + 20 },
        ]}
        onPress={() => setCreateModalVisible(true)}
        accessibilityRole="button"
        accessibilityLabel="Créer une équipe"
        accessibilityHint="Ouvre le formulaire d'une nouvelle Solo Team"
      >
        <Plus size={24} color="#FFF" />
        <AppText
          variant="button"
          style={[styles.textWhite, styles.marginLeft8]}
        >
          Créer une équipe
        </AppText>
      </TouchableOpacity>

      <AppModal
        visible={createModalVisible}
        transparent
        animationType="fade"
        // Android back button closes it, like « Annuler ».
        onRequestClose={closeCreateModal}
      >
        <View style={styles.modalOverlay}>
          <DialogKeyboardView>
            <View
              style={[styles.modalBox, { backgroundColor: theme.surface }]}
              accessibilityViewIsModal
              onAccessibilityEscape={closeCreateModal}
            >
              <AppText
                variant="h3"
                style={[styles.modalTitle, { color: theme.text }]}
                accessibilityRole="header"
              >
                Nouvelle Solo Team
              </AppText>
              <AppText
                variant="caption"
                style={[styles.fieldLabel, { color: theme.textSecondary }]}
                accessibilityElementsHidden
                importantForAccessibility="no-hide-descendants"
              >
                Nom
              </AppText>
              <TextInput
                accessibilityLabel="Nom de l'équipe"
                accessibilityHint="Par exemple Étoiles du club"
                value={newName}
                onChangeText={setNewName}
                placeholder="Ex. Étoiles du club"
                placeholderTextColor={theme.textSecondary}
                style={[
                  styles.input,
                  { borderColor: theme.border, color: theme.text },
                ]}
              />
              <AppText
                variant="caption"
                style={[styles.levelLabel, { color: theme.textSecondary }]}
              >
                Niveau
              </AppText>
              <View
                style={styles.levelRow}
                accessibilityRole="radiogroup"
                accessibilityLabel="Niveau"
                accessibilityHint="Un seul choix possible"
              >
                {LEVELS.map((l) => {
                  const isSelected = newLevel === l;
                  const chipBg = isSelected
                    ? theme.primaryFill
                    : theme.background;
                  const chipTextColor = isSelected ? "#fff" : theme.text;
                  return (
                    <TouchableOpacity
                      key={l}
                      onPress={() => setNewLevel(l)}
                      accessibilityRole="radio"
                      accessibilityLabel={`Niveau ${l}`}
                      accessibilityHint="Choisit le niveau de l'équipe"
                      accessibilityState={{ checked: isSelected }}
                      style={[
                        styles.chip,
                        { backgroundColor: chipBg, borderColor: theme.border },
                      ]}
                    >
                      <AppText
                        variant="button"
                        style={[styles.chipText, { color: chipTextColor }]}
                      >
                        {l}
                      </AppText>
                    </TouchableOpacity>
                  );
                })}
              </View>
              <View style={styles.modalActions}>
                <AppButton
                  variant="ghost"
                  onPress={closeCreateModal}
                  title="Annuler"
                />
                <AppButton
                  onPress={() => {
                    handleCreate().catch(() => {});
                  }}
                  title="Créer"
                  accessibilityLabel="Créer l'équipe"
                  accessibilityHint="Enregistre la nouvelle équipe"
                />
              </View>
            </View>
          </DialogKeyboardView>
        </View>
      </AppModal>
    </View>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1 },
  textWhite: { color: "#fff" },
  marginLeft8: { marginLeft: 8 },
  bold: { fontWeight: "600" },
  header: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 16,
    paddingBottom: 12,
    borderBottomWidth: 1,
    borderBottomColor: "rgba(0,0,0,0.06)",
  },
  backButton: { marginRight: 12, padding: 4 },
  listContent: { paddingHorizontal: 16, paddingTop: 16 },
  card: {
    flexDirection: "row",
    alignItems: "center",
    padding: 14,
    borderRadius: 12,
    marginBottom: 10,
  },
  avatar: {
    width: 44,
    height: 44,
    borderRadius: 22,
    justifyContent: "center",
    alignItems: "center",
    marginRight: 12,
  },
  cardBody: { flex: 1 },
  centered: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
    paddingTop: 60,
  },
  fab: {
    position: "absolute",
    right: 20,
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: 12,
    paddingHorizontal: 18,
    borderRadius: 30,
    elevation: 4,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.2,
    shadowRadius: 4,
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.5)",
    justifyContent: "center",
    alignItems: "center",
    padding: 24,
  },
  modalBox: { width: "100%", maxWidth: 400, borderRadius: 16, padding: 24 },
  input: {
    fontFamily: "DMSans-Regular",
    borderWidth: 1,
    borderRadius: 8,
    padding: 12,
    fontSize: 16,
  },
  modalTitle: { marginBottom: 16 },
  fieldLabel: { marginBottom: 4 },
  levelLabel: { marginBottom: 4, marginTop: 12 },
  levelRow: { flexDirection: "row", gap: 12, marginTop: 8 },
  chip: {
    flex: 1,
    paddingVertical: 12,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: "center",
  },
  modalActions: {
    flexDirection: "row",
    justifyContent: "flex-end",
    gap: 12,
    marginTop: 24,
  },
  emptyText: { marginTop: 12 },
  chipText: {},
});
