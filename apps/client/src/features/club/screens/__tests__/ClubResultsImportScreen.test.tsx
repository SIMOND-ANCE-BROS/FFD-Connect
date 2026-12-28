import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import { fireEvent, render, waitFor } from "@testing-library/react-native";
import * as Clipboard from "expo-clipboard";
import { File } from "expo-file-system";
import React, { PropsWithChildren } from "react";
import { competitionsControllerImportResults } from "../../../../api/generated/sdk.gen";
import type { RootStackParamList } from "../../../../navigation/types";
import {
  MAX_ARCHIVE_BYTES,
  MAX_RESULTS_CSV_LENGTH,
} from "../../services/resultsImportApi";
import { ClubResultsImportScreen } from "../ClubResultsImportScreen";

jest.mock("../../../../context/ThemeContext", () => ({
  ThemeProvider: ({ children }: PropsWithChildren) => <>{children}</>,
  useTheme: () => ({
    theme: {
      background: "#fff",
      surface: "#f2f2f2",
      text: "#111",
      textSecondary: "#666",
      primary: "#3b82f6",
      border: "#e5e7eb",
      inputBackground: "#fafafa",
      danger: "#ef4444",
      success: "#22c55e",
    },
    isDark: false,
  }),
}));

jest.mock("expo-clipboard", () => ({ getStringAsync: jest.fn() }));

jest.mock("expo-file-system", () => ({
  File: Object.assign(
    jest.fn((uri: string) => ({ uri })),
    { pickFileAsync: jest.fn() },
  ),
}));
jest.mock("../../../../api/tokenStore", () => ({
  getAccessToken: jest.fn().mockResolvedValue("token"),
}));

// Configure-client side-effect is irrelevant in tests.
jest.mock("../../../../api/client", () => ({}));
jest.mock("../../../../api/generated/sdk.gen", () => ({
  competitionsControllerImportResults: jest.fn(),
}));

const postMock = competitionsControllerImportResults as jest.Mock;

type Props = NativeStackScreenProps<RootStackParamList, "ClubResultsImport">;

const CSV =
  "epreuve;tour;classement;couple\nLatines Adultes Avancé;Finale;1;Martin / Durand";

const report = (dryRun: boolean) => ({
  dryRun,
  created: 12,
  updated: 3,
  unchanged: 1,
  relinked: null,
  anonymisedKept: null,
  linked: null,
  unlinked: null,
});

const navigation = { goBack: jest.fn(), navigate: jest.fn() };

const renderArchiveScreen = () =>
  render(
    <ClubResultsImportScreen
      navigation={navigation as unknown as Props["navigation"]}
      route={{
        key: "ClubResultsImport-1",
        name: "ClubResultsImport",
        params: { competitionId: "comp-1", competitionTitle: "Open de Lyon" },
      }}
    />,
  );

const renderScreen = async () => {
  const screen = await renderArchiveScreen();
  await fireEvent.press(screen.getByText("Tableau CSV"));
  return screen;
};

describe("ClubResultsImportScreen (#690)", () => {
  beforeEach(() => jest.clearAllMocks());

  it("shows the competition, the column help and a disabled import", async () => {
    const { getByText, getByTestId } = await renderScreen();

    expect(getByText("Open de Lyon")).toBeTruthy();
    expect(getByTestId("results-import-help")).toBeTruthy();
    expect(getByText(/epreuve : identifiant ou nom/)).toBeTruthy();
    expect(getByText(/licences \(facultatif\)/)).toBeTruthy();
    expect(
      getByTestId("results-import-submit").props.accessibilityState,
    ).toMatchObject({ disabled: true });
  });

  it("checks the text (dry run) and shows the preview in plain French", async () => {
    postMock.mockResolvedValue({ data: report(true) });
    const { getByTestId, findByTestId, getByText, queryByText } =
      await renderScreen();

    await fireEvent.changeText(getByTestId("results-import-input"), CSV);
    await fireEvent.press(getByTestId("results-import-check"));

    expect(await findByTestId("results-import-preview")).toBeTruthy();
    expect(postMock).toHaveBeenCalledWith({
      path: { id: "comp-1" },
      query: { dryRun: true },
      body: { csv: CSV },
    });
    expect(
      getByText(
        "Fichier valide : 12 résultats seront créés, 3 seront mis à jour, 1 est déjà à jour.",
      ),
    ).toBeTruthy();
    // Account-link counts are never shown in the club space.
    expect(queryByText(/compte/)).toBeNull();
    expect(
      getByTestId("results-import-submit").props.accessibilityState,
    ).toMatchObject({ disabled: false });
  });

  it("lists the line errors of a refused file and keeps import disabled", async () => {
    postMock.mockResolvedValue({
      error: {
        statusCode: 400,
        timestamp: "2026-10-16T10:00:00.000Z",
        path: "/api/v1/competitions/comp-1/results/import",
        method: "POST",
        message: "Fichier de résultats invalide : rien n'a été importé",
        errors: [
          { line: 3, message: "classement invalide (entier ≥ 1 attendu)" },
          { line: 5, message: "épreuve inconnue" },
        ],
      },
      response: { status: 400 },
    });
    const { getByTestId, findByText, getByText } = await renderScreen();

    await fireEvent.changeText(getByTestId("results-import-input"), CSV);
    await fireEvent.press(getByTestId("results-import-check"));

    expect(
      await findByText("Fichier de résultats invalide : rien n'a été importé"),
    ).toBeTruthy();
    expect(
      getByText("Ligne 3 : classement invalide (entier ≥ 1 attendu)"),
    ).toBeTruthy();
    expect(getByText("Ligne 5 : épreuve inconnue")).toBeTruthy();
    expect(
      getByTestId("results-import-submit").props.accessibilityState,
    ).toMatchObject({ disabled: true });
  });

  it("imports the checked text and shows the report", async () => {
    postMock
      .mockResolvedValueOnce({ data: report(true) })
      .mockResolvedValueOnce({ data: report(false) });
    const { getByTestId, findByTestId, queryByTestId } = await renderScreen();

    await fireEvent.changeText(getByTestId("results-import-input"), CSV);
    await fireEvent.press(getByTestId("results-import-check"));
    await findByTestId("results-import-preview");
    await fireEvent.press(getByTestId("results-import-submit"));

    expect(await findByTestId("results-import-report")).toBeTruthy();
    expect(postMock).toHaveBeenLastCalledWith({
      path: { id: "comp-1" },
      query: { dryRun: false },
      body: { csv: CSV },
    });
    expect(
      getByTestId("results-import-report-created").props.accessibilityLabel,
    ).toBe("Résultats créés : 12");
    expect(
      getByTestId("results-import-report-updated").props.accessibilityLabel,
    ).toBe("Résultats mis à jour : 3");
    expect(
      getByTestId("results-import-report-unchanged").props.accessibilityLabel,
    ).toBe("Résultats inchangés : 1");
    expect(queryByTestId("results-import-preview")).toBeNull();
  });

  it("asks for a new check once the text is edited after a check", async () => {
    postMock.mockResolvedValue({ data: report(true) });
    const { getByTestId, findByTestId, queryByTestId } = await renderScreen();

    await fireEvent.changeText(getByTestId("results-import-input"), CSV);
    await fireEvent.press(getByTestId("results-import-check"));
    await findByTestId("results-import-preview");
    await fireEvent.changeText(
      getByTestId("results-import-input"),
      `${CSV}\nLatines Adultes Avancé;Finale;2;Petit / Grand`,
    );

    expect(queryByTestId("results-import-preview")).toBeNull();
    expect(
      getByTestId("results-import-submit").props.accessibilityState,
    ).toMatchObject({ disabled: true });
    await fireEvent.press(getByTestId("results-import-submit"));
    expect(postMock).toHaveBeenCalledTimes(1);
  });

  it("refuses a text over 80 000 characters and suggests splitting it", async () => {
    const { getByTestId, findByTestId, getByText } = await renderScreen();

    await fireEvent.changeText(
      getByTestId("results-import-input"),
      "x".repeat(MAX_RESULTS_CSV_LENGTH + 1),
    );
    expect(
      getByText(/trop long : découpez le fichier par épreuve/),
    ).toBeTruthy();
    await fireEvent.press(getByTestId("results-import-check"));

    expect(await findByTestId("results-import-failure")).toBeTruthy();
    expect(getByText(/Découpez-le par épreuve/)).toBeTruthy();
    expect(postMock).not.toHaveBeenCalled();
  });

  it.each([
    [403, /seul le club organisateur/],
    [503, /pas disponible pour le moment/],
  ])("explains a %i in French", async (status, message) => {
    postMock.mockResolvedValue({ error: {}, response: { status } });
    const { getByTestId, findByText } = await renderScreen();

    await fireEvent.changeText(getByTestId("results-import-input"), CSV);
    await fireEvent.press(getByTestId("results-import-check"));

    expect(await findByText(message)).toBeTruthy();
  });

  it("explains a network failure", async () => {
    postMock.mockRejectedValue(new TypeError("Network request failed"));
    const { getByTestId, findByText } = await renderScreen();

    await fireEvent.changeText(getByTestId("results-import-input"), CSV);
    await fireEvent.press(getByTestId("results-import-check"));

    expect(await findByText(/Impossible de joindre le serveur/)).toBeTruthy();
  });

  it("pastes the clipboard into the text field", async () => {
    (Clipboard.getStringAsync as jest.Mock).mockResolvedValue(CSV);
    const { getByTestId, getByLabelText } = await renderScreen();

    await fireEvent.press(getByLabelText("Coller depuis le presse-papiers"));

    await waitFor(() => {
      expect(getByTestId("results-import-input").props.value).toBe(CSV);
    });
  });

  it("goes back from the header", async () => {
    const { getByLabelText } = await renderScreen();
    await fireEvent.press(getByLabelText(/retour/i));
    expect(navigation.goBack).toHaveBeenCalled();
  });
});

describe("ClubResultsImportScreen, TopTurnier archive (#786)", () => {
  const pickMock = File.pickFileAsync as jest.Mock;
  const fetchMock = jest.fn();
  const realFetch = global.fetch;

  const event = (folder: string, status: string, eventName: string | null) => ({
    folder,
    label: `Nat, ${folder}`,
    status,
    eventId: null,
    eventName,
    exact: null,
    rows: 6,
    message: null,
  });
  const events = [
    event("Adults Avancé Latin", "MATCHED", "Latines Adultes Avancé"),
    event("Kombi", "UNMATCHED", null),
  ];
  const answer = (status: number, body: unknown) => ({
    ok: status < 400,
    status,
    json: () => Promise.resolve(body),
  });
  const pick = (name: string, size = 2048) =>
    pickMock.mockResolvedValueOnce({
      canceled: false,
      result: { uri: `file:///cache/${name}`, name, size },
    });

  beforeEach(() => {
    jest.clearAllMocks();
    global.fetch = fetchMock;
  });
  afterAll(() => {
    global.fetch = realFetch;
  });

  it("checks then imports the picked archive, with what became of each event", async () => {
    pick("export.zip");
    fetchMock
      .mockResolvedValueOnce(answer(200, { ...report(true), events }))
      .mockResolvedValueOnce(answer(200, { ...report(false), events }));
    const { getByTestId, findByText, findByTestId, getByText, toJSON } =
      await renderArchiveScreen();
    // A long list of events must not push the outcome off the screen.
    const comesBeforeEvents = (testID: string) => {
      const tree = JSON.stringify(toJSON());
      const at = tree.indexOf(`"${testID}"`);
      return at !== -1 && at < tree.indexOf('"results-import-events"');
    };

    await fireEvent.press(getByTestId("results-import-pick"));
    expect(await findByText("export.zip")).toBeTruthy();
    expect(pickMock.mock.calls[0][0].mimeTypes).toContain("application/zip");
    await fireEvent.press(getByTestId("results-import-check"));

    expect(await findByText("1 épreuve reconnue sur 2")).toBeTruthy();
    expect(
      getByText("Nat, Adults Avancé Latin : reconnue, Latines Adultes Avancé"),
    ).toBeTruthy();
    expect(getByText("Nat, Kombi : non reconnue, ignorée")).toBeTruthy();
    expect(comesBeforeEvents("results-import-preview")).toBe(true);
    await fireEvent.press(getByTestId("results-import-submit"));
    expect(await findByTestId("results-import-report")).toBeTruthy();
    expect(comesBeforeEvents("results-import-report")).toBe(true);

    const [first, second] = fetchMock.mock.calls;
    expect(first[0]).toMatch(
      /\/competitions\/comp-1\/results\/import\/topturnier\?dryRun=true$/,
    );
    expect(second[0]).toMatch(/dryRun=false$/);
    expect(first[1]).toMatchObject({
      method: "POST",
      headers: { Authorization: "Bearer token" },
    });
    expect(File).toHaveBeenCalledWith("file:///cache/export.zip");
    expect(postMock).not.toHaveBeenCalled();
  });

  it("asks for a new check when another archive or source is chosen", async () => {
    pick("a.zip");
    pick("b.zip");
    fetchMock.mockResolvedValue(answer(200, { ...report(true), events }));
    const { getByTestId, findByText, findByTestId, getByText, queryByTestId } =
      await renderArchiveScreen();
    const disabled = () =>
      getByTestId("results-import-submit").props.accessibilityState.disabled;

    await fireEvent.press(getByTestId("results-import-pick"));
    await findByText("a.zip");
    await fireEvent.press(getByTestId("results-import-check"));
    await findByTestId("results-import-preview");
    expect(disabled()).toBe(false);

    await fireEvent.press(getByTestId("results-import-pick"));
    await findByText("b.zip");
    expect(queryByTestId("results-import-preview")).toBeNull();
    expect(disabled()).toBe(true);

    await fireEvent.press(getByTestId("results-import-check"));
    await findByTestId("results-import-preview");
    await fireEvent.press(getByText("Tableau CSV"));
    expect(queryByTestId("results-import-events")).toBeNull();
    expect(disabled()).toBe(true);
  });

  it("keeps the current archive when the picker is closed", async () => {
    pick("a.zip");
    pickMock.mockResolvedValueOnce({ canceled: true, result: null });
    const { getByTestId, findByText, getByText } = await renderArchiveScreen();

    await fireEvent.press(getByTestId("results-import-pick"));
    await findByText("a.zip");
    await fireEvent.press(getByTestId("results-import-pick"));
    await waitFor(() => expect(pickMock).toHaveBeenCalledTimes(2));
    expect(getByText("a.zip")).toBeTruthy();
  });

  it("shows a refusal with its events, and keeps the import disabled", async () => {
    pick("a.zip");
    fetchMock.mockResolvedValue(
      answer(400, {
        message: "Aucune épreuve reconnue",
        errors: [],
        events: [events[1]],
      }),
    );
    const { getByTestId, findByText, getByText } = await renderArchiveScreen();

    await fireEvent.press(getByTestId("results-import-pick"));
    await findByText("a.zip");
    await fireEvent.press(getByTestId("results-import-check"));
    expect(await findByText("Aucune épreuve reconnue")).toBeTruthy();
    expect(getByText("0 épreuve reconnue sur 1")).toBeTruthy();
    expect(
      getByTestId("results-import-submit").props.accessibilityState.disabled,
    ).toBe(true);
  });

  it("does not send an archive over 10 MB", async () => {
    pick("gros.zip", MAX_ARCHIVE_BYTES + 1);
    const { getByTestId, findByText } = await renderArchiveScreen();

    await fireEvent.press(getByTestId("results-import-pick"));
    await findByText("gros.zip");
    await fireEvent.press(getByTestId("results-import-check"));
    expect(await findByText(/dépasse 10 Mo/)).toBeTruthy();
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
