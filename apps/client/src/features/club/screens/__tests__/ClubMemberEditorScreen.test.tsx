import { fireEvent, render } from "@testing-library/react-native";
import React, { PropsWithChildren } from "react";
import { Alert } from "react-native";
import { useTheme } from "../../../../context/ThemeContext";
import { ClubMemberEditorScreen } from "../ClubMemberEditorScreen";
import { useCapabilityStore } from "../../../../stores/capability.store";

jest.mock("../../../../context/ThemeContext", () => ({
  ThemeProvider: ({ children }: PropsWithChildren) => <>{children}</>,
  useTheme: jest.fn(),
}));

describe("ClubMemberEditorScreen", () => {
  const mockTheme = {
    background: "#fff",
    surface: "#f2f2f2",
    text: "#111",
    textSecondary: "#666",
    primary: "#3b82f6",
    border: "#e5e7eb",
  };

  const navigation = { goBack: jest.fn(), navigate: jest.fn() };

  beforeEach(() => {
    jest.clearAllMocks();
    jest.spyOn(Alert, "alert").mockImplementation(jest.fn());
    (useTheme as jest.Mock).mockReturnValue({ theme: mockTheme });
  });

  it("requires mandatory fields before saving", async () => {
    const { getByText } = await render(
      <ClubMemberEditorScreen
        navigation={navigation as never}
        route={{ params: {} } as never}
      />,
    );

    await fireEvent.press(getByText("Ajouter le membre"));
    expect(Alert.alert).toHaveBeenCalledWith(
      "Erreur",
      "Veuillez remplir les champs obligatoires (Nom, Prénom).",
    );
  });

  const member = {
    id: "m1",
    email: "jeanne@x.fr",
    firstName: "Jeanne",
    lastName: "Martin",
    role: "LICENSEE",
    category: "Ten Dance",
  };

  it("shows the competition level of each discipline", async () => {
    const { getByText } = await render(
      <ClubMemberEditorScreen
        navigation={navigation as never}
        route={
          {
            params: {
              member: {
                ...member,
                competitionLevelLatin: "Avancé",
                competitionLevelStandard: "Débutant",
              },
            },
          } as never
        }
      />,
    );

    expect(getByText("Niveau de compétition")).toBeTruthy();
    expect(getByText("Latines : Avancé · Standards : Débutant")).toBeTruthy();
  });

  it("ignores the deprecated single level (#239)", async () => {
    const { getByText, queryByText } = await render(
      <ClubMemberEditorScreen
        navigation={navigation as never}
        route={
          {
            params: { member: { ...member, competitionLevel: "Avancé" } },
          } as never
        }
      />,
    );

    expect(getByText("Niveau de compétition")).toBeTruthy();
    expect(queryByText("Avancé")).toBeNull();
  });

  describe("fields of the club's disciplines (#1026)", () => {
    afterEach(() => useCapabilityStore.setState({ capabilities: null }));

    const renderMember = (fields = {}) =>
      render(
        <ClubMemberEditorScreen
          navigation={navigation as never}
          route={{ params: { member: { ...member, ...fields } } } as never}
        />,
      );

    it("shows no passport, level, couple nor team without the capability", async () => {
      useCapabilityStore.setState({ capabilities: [] });
      const screen = await renderMember();
      expect(screen.queryByText(/passeport/i)).toBeNull();
      expect(screen.queryByText("Niveau de compétition")).toBeNull();
      expect(screen.queryByText("Partenaire & équipes")).toBeNull();
      expect(screen.getByText("Catégorie de danse")).toBeTruthy();
    });

    it("keeps a known partner visible without the couples", async () => {
      useCapabilityStore.setState({ capabilities: [] });
      const screen = await renderMember({ partnerName: "Paul Durand" });
      expect(screen.getByText("Paul Durand")).toBeTruthy();
      expect(screen.queryByText("Gérer les couples")).toBeNull();
    });

    it("opens the couples and the teams of the club", async () => {
      useCapabilityStore.setState({ capabilities: ["COUPLE", "TEAM"] });
      const screen = await renderMember();
      await fireEvent.press(screen.getByText("Gérer les couples"));
      expect(navigation.navigate).toHaveBeenLastCalledWith("ClubCouples");
      await fireEvent.press(screen.getByText("Voir les Solo Teams"));
      expect(navigation.navigate).toHaveBeenLastCalledWith("ClubSoloTeams");
    });

    it("shows the passport and the couples with their capability", async () => {
      useCapabilityStore.setState({ capabilities: ["PASSPORT", "COUPLE"] });
      const screen = await renderMember();
      expect(screen.getAllByText(/passeport/i)).toHaveLength(2);
      expect(screen.getByText("Gérer les couples")).toBeTruthy();
      expect(screen.queryByText("Voir les Solo Teams")).toBeNull();
    });
  });
});
