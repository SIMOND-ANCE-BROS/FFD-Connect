import { useFocusEffect } from "@react-navigation/native";
import axios from "axios";
import * as Sharing from "expo-sharing";
import { useCallback, useState } from "react";
import { Alert, Platform } from "react-native";
import { Gesture, type LegacyPanGesture } from "react-native-gesture-handler";
import {
  Easing,
  runOnJS,
  SharedValue,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";
import { ERROR_MESSAGES } from "../../../constants/errorMessages";
import { useErrorHandler } from "../../../hooks/useErrorHandler";
import { useLoadingState } from "../../../hooks/useLoadingState";
import { isDeviceOffline } from "../../../utils/connectivity";
import { PARIS_TIME_ZONE } from "../../../utils/parisDay";
import { createLogger } from "../../../utils/logger";
import { PDFAdapter, ShareAdapter } from "../../../utils/platform-adapters";
import { useAuthRepository, UserRole } from "../../auth/context/AuthContext";
import type { AuthConfig } from "../../auth/services/AuthService";
import { LicenseUser } from "../components/LicenseCard";
import { AccountHolder, buildAccountCard } from "../utils/accountCard";
import { ffdValidityFields } from "../utils/licenseSeason";
import {
  loadLicenseSnapshot,
  saveLicenseSnapshot,
} from "../utils/licenseSnapshot";

const logger = createLogger("useLicenseLogic");

/** Why the license cannot be shown (see `licenseUnavailable`). */
export type LicenseUnavailableReason = "offline" | "error";

/**
 * The request never got an HTTP answer (no network, DNS, timeout, backend
 * still asleep after the global wake gave up). A 4xx/5xx is a server answer.
 */
function isNetworkFailure(err: unknown): boolean {
  return (
    axios.isAxiosError(err) && !err.response && err.code !== "ERR_CANCELED"
  );
}

/**
 * Account a STAFF/CLUB holder belongs to: the session username, distinct
 * during an impersonation so the admin's own name never leaks into it.
 */
function accountOwnerKey(config: AuthConfig): string {
  return `${config.impersonating ? "impersonating:" : ""}${config.username ?? ""}`;
}

/** Placeholder number of an account that holds no FFD license. */
const NO_LICENSE_NUMBER = "Non renseigné";

/** Holder names of a same-owner offline snapshot (#234). */
function snapshotHolder(
  ffdUser: LicenseUser,
): Pick<AccountHolder, "firstName" | "lastName" | "birthDate"> {
  return {
    firstName: ffdUser.firstName,
    lastName: ffdUser.lastName,
    // Already formatted ("15/05/1990"), or "--/--/----" when unknown.
    birthDate: ffdUser.birthDate,
  };
}

interface LicenseLogicState {
  loadingPdf: boolean;
  showQr: boolean;
  activeQrData:
    | {
        id?: string;
        type?: string;
        [key: string]: string | number | boolean | undefined;
      }
    | string
    | null;
  photoUri: string | null;
  activeCardIndex: number;
  showWdsf: boolean;
  wdsfModalVisible: boolean;
  verifyingWdsf: boolean;
  wdsfError: string | null;
  role: UserRole;
  listItems: Array<{ type: string; data: LicenseUser | null }>;
  /** Non-null = licence servie depuis le snapshot local (ISO de la dernière synchro). */
  offlineSince: string | null;
  /**
   * The license could not be loaded (no network) and no local snapshot exists
   * on this device: the screen shows an explicit offline empty state instead
   * of an empty wallet.
   */
  licenseUnavailable: boolean;
  /**
   * Wording of the unavailable state: "offline" (no network — connect then
   * reopen) or "error" (online but the load failed — try again later). Null
   * when the license is available.
   */
  licenseUnavailableReason: LicenseUnavailableReason | null;
  /** Licensee whose account has no licence yet: the attestation is asked (#987). */
  awaitsLicence: boolean;
  pullY: SharedValue<number>;
  pullGesture: LegacyPanGesture;
}

/**
 * Hook de logique métier pour la gestion des licences
 *
 * Gère l'affichage des cartes de licence, la génération et le partage de PDF,
 * la vérification WDSF, et l'affichage des QR codes.
 *
 * @returns {Object} Objet contenant l'état et les actions
 * @returns {LicenseLogicState} state - État actuel de la logique de licence
 * @returns {boolean} state.loadingPdf - Indique si un PDF est en cours de génération
 * @returns {boolean} state.showQr - Indique si le QR code est affiché
 * @returns {Object|string|null} state.activeQrData - Données du QR code actif
 * @returns {string|null} state.photoUri - URI de la photo de licence
 * @returns {number} state.activeCardIndex - Index de la carte active
 * @returns {boolean} state.showWdsf - Indique si WDSF est affiché
 * @returns {boolean} state.wdsfModalVisible - Indique si le modal WDSF est visible
 * @returns {boolean} state.verifyingWdsf - Indique si une vérification WDSF est en cours
 * @returns {string|null} state.wdsfError - Message d'erreur WDSF éventuel
 * @returns {UserRole} state.role - Rôle de l'utilisateur
 * @returns {Array} state.listItems - Liste des éléments de licence
 * @returns {SharedValue<number>} state.pullY - Valeur partagée pour l'animation de pull
 * @returns {LegacyPanGesture} state.pullGesture - Geste de pan pour l'interaction
 * @returns {Object} actions - Actions disponibles
 * @returns {Function} actions.setWdsfModalVisible - Affiche/masque le modal WDSF
 * @returns {Function} actions.setShowQr - Affiche/masque le QR code
 * @returns {Function} actions.handleCardPress - Gère le clic sur une carte
 * @returns {Function} actions.handleShowQr - Affiche un QR code avec des données spécifiques
 * @returns {Function} actions.generateAndSharePdf - Génère et partage un PDF de licence
 * @returns {Function} actions.handleVerifyWdsf - Vérifie une licence WDSF
 * @returns {Function} actions.handleRemoveWdsfWithConfirm - Supprime WDSF avec confirmation
 * @returns {Function} actions.handleAddWdsf - Ajoute une licence WDSF
 *
 * @example
 * ```typescript
 * const { state, actions } = useLicenseLogic();
 *
 * // Afficher un QR code
 * actions.handleShowQr('license-data');
 *
 * // Générer et partager un PDF
 * await actions.generateAndSharePdf();
 *
 * // Vérifier une licence WDSF
 * await actions.handleVerifyWdsf('MIN123456');
 * ```
 */
export const useLicenseLogic = (): {
  state: LicenseLogicState;
  actions: {
    setWdsfModalVisible: (visible: boolean) => void;
    setShowQr: (visible: boolean) => void;
    handleCardPress: (index: number) => void;
    handleShowQr: (data: string) => void;
    generateAndSharePdf: () => Promise<void>;
    handleVerifyWdsf: (min: string) => Promise<void>;
    handleRemoveWdsfWithConfirm: (resetCallback?: () => void) => void;
    handleAddWdsf: () => void;
  };
} => {
  const auth = useAuthRepository();
  const { isLoading: loadingPdf, withLoading: withLoadingPdf } =
    useLoadingState();
  const {
    isLoading: verifyingWdsf,
    startLoading: startVerifyingWdsf,
    stopLoading: stopVerifyingWdsf,
  } = useLoadingState();
  const { withErrorHandling } = useErrorHandler();

  // State
  const [showQr, setShowQr] = useState(false);
  const [activeQrData, setActiveQrData] = useState<string | object | null>(
    null,
  );
  const [photoUri, setPhotoUri] = useState<string | null>(null);
  const [activeCardIndex, setActiveCardIndex] = useState(0);
  const [showWdsf, setShowWdsf] = useState(false);
  const [wdsfModalVisible, setWdsfModalVisible] = useState(false);
  const [wdsfError, setWdsfError] = useState<string | null>(null);
  const [role, setRole] = useState<UserRole>("LICENSEE");
  const [ffdUser, setFfdUser] = useState<LicenseUser | null>(null);
  const [wdsfUser, setWdsfUser] = useState<LicenseUser | null>(null);
  // Real holder of a STAFF/CLUB account (#234): drives their card.
  const [accountHolder, setAccountHolder] = useState<AccountHolder | null>(
    null,
  );
  // Owner key of the account whose FFD license is loaded: in the STAFF/CLUB
  // space, a multi-profile account also licensed sees it next to the account
  // card (#248). Keyed by owner so a previous account's license never shows.
  const [licenseOwner, setLicenseOwner] = useState<string | null>(null);
  // Non-null = licence affichée depuis le snapshot local (pas de réseau) ;
  // contient la date ISO de la dernière synchro réussie (#416).
  const [offlineSince, setOfflineSince] = useState<string | null>(null);
  const [licenseUnavailableReason, setLicenseUnavailableReason] =
    useState<LicenseUnavailableReason | null>(null);
  const licenseUnavailable = licenseUnavailableReason !== null;

  // Shared Value for Animation
  const pullY = useSharedValue(0);

  // Load Config & Profile
  useFocusEffect(
    useCallback(() => {
      // Pas de réseau (gymnase, mode avion) : la licence et son QR restent
      // consultables depuis le dernier snapshot local (#416). Sans snapshot
      // (jamais chargée en ligne sur cet appareil), état vide explicite.
      //
      // The snapshot is only served to the account that saved it (owner =
      // session username), and never during an impersonation: an admin acting
      // as B must not see — nor overwrite — the device owner's license.
      const serveSnapshot = async (
        config: AuthConfig | null,
        reasonIfMissing: LicenseUnavailableReason,
      ) => {
        const snapshot =
          config && !config.impersonating
            ? await loadLicenseSnapshot(config.username)
            : null;
        if (config && snapshot) {
          // Same account (owner check above): its last known name.
          const owner = accountOwnerKey(config);
          setAccountHolder((previous) => ({
            ...previous,
            owner,
            ...snapshotHolder(snapshot.ffdUser),
          }));
          setLicenseOwner(
            snapshot.ffdUser.licenseNumber !== NO_LICENSE_NUMBER ? owner : null,
          );
          // Older versions saved an invented "31/08/2026" / "2025/2026" when
          // the license had no date: re-derive from the raw date (#211).
          setFfdUser({
            ...snapshot.ffdUser,
            ...ffdValidityFields(snapshot.ffdUser.validUntilRaw),
          });
          if (snapshot.wdsfUser) setWdsfUser(snapshot.wdsfUser);
          setOfflineSince(snapshot.savedAt);
          setLicenseUnavailableReason(null);
        } else {
          setLicenseUnavailableReason(reasonIfMissing);
        }
      };

      const loadData = async () => {
        let config: AuthConfig | null = null;
        try {
          // 1. Load Local Config
          config = await auth.getAuthConfig();
          setPhotoUri(config.licensePhotoUri ?? null);
          setShowWdsf(config.hasWdsfLicense ?? false);
          setRole(config.role);
          // Holder of a STAFF/CLUB card (#234): kept across focuses for the
          // same account (no flicker to the neutral label while the profile
          // reloads — up to a cold start), reset as soon as the account
          // changes (logout, impersonation switch).
          const owner = accountOwnerKey(config);
          const sessionClubName = config.clubName ?? null;
          setAccountHolder((previous) =>
            previous?.owner === owner
              ? { ...previous, clubName: previous.clubName ?? sessionClubName }
              : { owner, clubName: sessionClubName },
          );
          if (
            (config.role === "STAFF" || config.role === "CLUB") &&
            !config.impersonating
          ) {
            // Same-owner snapshot: last known name before any network call.
            const snapshot = await loadLicenseSnapshot(config.username);
            if (snapshot) {
              setAccountHolder((previous) =>
                previous?.owner === owner &&
                !previous.firstName &&
                !previous.lastName
                  ? { ...previous, ...snapshotHolder(snapshot.ffdUser) }
                  : previous,
              );
            }
          }

          // 2. Fetch Real Profile if logged in
          if (config.isLoggedIn && config.role !== "GUEST") {
            // Offline confirmed by NetInfo: serve the snapshot right away
            // instead of leaving the wallet empty until the request times out
            // (up to API_TIMEOUT_MS on a captive / dead network).
            if (await isDeviceOffline()) {
              await serveSnapshot(config, "offline");
              return;
            }
            const profile = await auth.getProfile();
            setAccountHolder({
              owner: accountOwnerKey(config),
              firstName: profile.firstName,
              lastName: profile.lastName,
              clubName: profile.clubName ?? config.clubName ?? null,
              birthDate: profile.birthDate ?? null,
            });

            // Map Backend User to LicenseUser interface
            const mappedFfdUser: LicenseUser = {
              firstName: profile.firstName,
              lastName: profile.lastName,
              licenseNumber: profile.license?.number ?? NO_LICENSE_NUMBER,
              type: profile.role === "ADMIN" ? "Administrateur" : "Athlète",
              structure: profile.clubName ?? "FFD",
              ...ffdValidityFields(profile.license?.validUntil),
              // QR signé par le serveur (#168), mis en cache avec le snapshot.
              qrCode: profile.license?.qrCode ?? undefined,
              appleWalletAvailable:
                profile.license?.appleWalletAvailable === true,
              googleWalletAvailable:
                profile.license?.googleWalletAvailable === true,
              birthDate: profile.birthDate
                ? new Date(profile.birthDate).toLocaleDateString("fr-FR", {
                    // Stored at midnight UTC: the day before, overseas.
                    timeZone: PARIS_TIME_ZONE,
                  })
                : "--/--/----",
            };
            setFfdUser(mappedFfdUser);
            setLicenseOwner(profile.license ? accountOwnerKey(config) : null);
            let nextWdsfUser: LicenseUser | null = null;

            if (config.hasWdsfLicense) {
              if (profile.wdsf?.min) {
                // No expiry date: empty, the card shows the status instead
                // ("License status: Active", not "expires on: Active").
                const formatDate = (iso: string | null | undefined): string => {
                  if (!iso) return "";
                  const d = new Date(iso);
                  return Number.isNaN(d.getTime())
                    ? iso
                    : d.toLocaleDateString("fr-FR", {
                        day: "numeric",
                        month: "long",
                        timeZone: PARIS_TIME_ZONE,
                        year: "numeric",
                      });
                };
                nextWdsfUser = {
                  firstName: profile.firstName,
                  lastName: profile.lastName,
                  licenseNumber: profile.wdsf.min,
                  type: profile.wdsf.licenseType ?? "Athlete's License",
                  // National federation (FFD...) read from WDSF by the server.
                  // Never "WDSF": the international body is not the holder's
                  // federation. Unknown (older backend) => the field is hidden.
                  structure: profile.wdsf.federation ?? undefined,
                  validUntil: formatDate(profile.wdsf.expiresOn),
                  status: profile.wdsf.expiresOn ? undefined : "Active",
                  season: new Date().getFullYear().toString(),
                  birthDate: mappedFfdUser.birthDate,
                  country: profile.wdsf.nationality ?? undefined,
                  ageGroup: profile.wdsf.ageGroup ?? undefined,
                };
              } else {
                nextWdsfUser = {
                  firstName: profile.firstName,
                  lastName: profile.lastName,
                  licenseNumber: "WDSF-PENDING",
                  type: "Athlete",
                  validUntil: "",
                  status: "Active",
                  birthDate: mappedFfdUser.birthDate,
                };
              }
              setWdsfUser(nextWdsfUser);
            }

            // Synchro réussie : rafraîchit le snapshot hors-ligne (#416) et
            // sort du mode dégradé le cas échéant.
            setOfflineSince(null);
            setLicenseUnavailableReason(null);
            if (!config.impersonating) {
              void saveLicenseSnapshot(
                config.username,
                mappedFfdUser,
                nextWdsfUser,
              );
            }
          }
        } catch (err) {
          logger.error("Failed to load data", err);
          // The snapshot is served whatever the failure (license usable even
          // when the server errors). Without one, only a real network failure
          // gets the "connect to the internet" wording; an online failure
          // (401, 5xx, unexpected payload) gets a neutral "try again later".
          const offline = isNetworkFailure(err) || (await isDeviceOffline());
          await serveSnapshot(config, offline ? "offline" : "error");
        }
      };
      loadData().catch(() => {});
    }, [auth]),
  );

  // Actions
  const handleCardPress = (index: number) => {
    setActiveCardIndex(index);
  };

  const handleShowQr = (data: string) => {
    try {
      const parsed: object = JSON.parse(data) as object;
      setActiveQrData(parsed);
    } catch {
      setActiveQrData(data);
    }
    setShowQr(true);
  };

  const generateAndSharePdf = useCallback(async () => {
    await withErrorHandling(
      async () => {
        await withLoadingPdf(async () => {
          const options = {
            html: `
                  <h1>Licence FFD</h1>
                  <p>Nom: ${ffdUser?.lastName ?? ""}</p>
                  <p>Prénom: ${ffdUser?.firstName ?? ""}</p>
                  <p>Licence: ${ffdUser?.licenseNumber ?? ""}</p>
                  <p>Structure: ${ffdUser?.structure ?? ""}</p>
                `,
            fileName: "Licence_FFD_2026",
            directory: "Documents",
          };

          const file = await PDFAdapter.generatePDF(options);

          // Use expo-sharing for native platforms, ShareAdapter for web compatibility
          if (Platform.OS === "web") {
            await ShareAdapter.open({
              title: "Partager ma licence",
              url: file.filePath,
            });
          } else {
            // Check if sharing is available
            const isAvailable = await Sharing.isAvailableAsync();
            if (isAvailable) {
              await Sharing.shareAsync(
                Platform.OS === "android"
                  ? `file://${file.filePath}`
                  : file.filePath,
                {
                  mimeType: "application/pdf",
                  dialogTitle: "Partager ma licence",
                },
              );
            } else {
              // Fallback to ShareAdapter
              await ShareAdapter.open({
                title: "Partager ma licence",
                url:
                  Platform.OS === "android"
                    ? `file://${file.filePath}`
                    : file.filePath,
              });
            }
          }
        });
      },
      {
        userMessage: ERROR_MESSAGES.PDF_GENERATION_FAILED,
        showAlert: true,
        logError: true,
      },
    );
  }, [ffdUser, withErrorHandling, withLoadingPdf]);

  const handleVerifyWdsf = async (min: string) => {
    setWdsfError(null);
    const config = await auth.getAuthConfig();
    if (!config.authToken || !config.isLoggedIn) {
      setWdsfError("Connectez-vous pour ajouter une licence WDSF.");
      return;
    }
    await withErrorHandling(
      async () => {
        startVerifyingWdsf();
        try {
          const wdsfData = await auth.verifyWdsfLicense(min);
          // Save first: the backend refuses a MIN that is not in the account
          // holder's name, and the card must not appear in that case.
          await auth.saveWdsfToBackend({
            min: wdsfData.licenseNumber,
            nationality: wdsfData.country ?? null,
            licenseType: wdsfData.type,
            ageGroup: wdsfData.ageGroup ?? null,
            expiresOn:
              wdsfData.validUntil && wdsfData.validUntil !== "Active"
                ? wdsfData.validUntil
                : null,
          });

          // Map WDSF API response to LicenseUser. The API puts "Active" in
          // validUntil when there is no expiry date: that is a status, shown
          // under its own label (see getLicenseValidityRow), not a date.
          const formatDate = (isoOrLabel: string): string => {
            if (!isoOrLabel || isoOrLabel === "Active") return "";
            const d = new Date(isoOrLabel);
            if (Number.isNaN(d.getTime())) return isoOrLabel;
            return d.toLocaleDateString("fr-FR", {
              day: "numeric",
              month: "long",
              timeZone: PARIS_TIME_ZONE,
              year: "numeric",
            });
          };
          const mappedWdsfUser: LicenseUser = {
            firstName: wdsfData.firstName,
            lastName: wdsfData.lastName,
            licenseNumber: wdsfData.licenseNumber,
            type: wdsfData.type,
            // National federation ("" when WDSF does not know it).
            structure: wdsfData.structure || undefined,
            validUntil: formatDate(wdsfData.validUntil),
            season: new Date().getFullYear().toString(),
            birthDate: wdsfData.birthDate
              ? (() => {
                  const d = new Date(wdsfData.birthDate);
                  return Number.isNaN(d.getTime())
                    ? wdsfData.birthDate
                    : d.toLocaleDateString("fr-FR", {
                        day: "numeric",
                        month: "long",
                        timeZone: PARIS_TIME_ZONE,
                        year: "numeric",
                      });
                })()
              : "--/--/----",
            country: wdsfData.country,
            status: wdsfData.status,
            ageGroup: wdsfData.ageGroup,
            partnerName: wdsfData.partnerName,
            partnerAgeGroup: wdsfData.partnerAgeGroup,
            photoUrl: wdsfData.photoUrl,
          };

          setWdsfUser(mappedWdsfUser);
          setWdsfModalVisible(false);
          await auth.setWdsfLicenseEnabled(true);
          setShowWdsf(true);
          setActiveCardIndex(1); // Focus new card
        } finally {
          stopVerifyingWdsf();
        }
      },
      {
        userMessage: ERROR_MESSAGES.WDSF_VERIFICATION_FAILED,
        showAlert: false, // On utilise setWdsfError pour l'affichage dans le modal
        logError: true,
        onError: (error) => {
          setWdsfError(error.message);
        },
      },
    );
  };

  const handleRemoveWdsf = useCallback(async () => {
    await auth.setWdsfLicenseEnabled(false);
    await auth.saveWdsfToBackend(null);
    setWdsfUser(null);
    setShowWdsf(false);
    setActiveCardIndex(0);
  }, [auth]);

  const handleRemoveWdsfWithConfirm = useCallback(
    (resetCallback?: () => void) => {
      Alert.alert(
        "Supprimer la licence WDSF ?",
        "Vous pourrez la rajouter plus tard facilement.",
        [
          {
            text: "Annuler",
            style: "cancel",
            onPress: () => {
              if (resetCallback) resetCallback();
            },
          },
          {
            text: "Supprimer",
            style: "destructive",
            onPress: () => {
              handleRemoveWdsf().catch(() => {});
            },
          },
        ],
      );
    },
    [handleRemoveWdsf],
  );

  const handleAddWdsf = useCallback(() => {
    setWdsfModalVisible(true);
  }, []);

  const handleTriggerAdd = useCallback(() => {
    handleAddWdsf();
  }, [handleAddWdsf]);

  // Gesture Logic
  const pullGesture = Gesture.Pan()
    .enabled(activeCardIndex === 0 && !showWdsf && role !== "GUEST")
    .activeOffsetY(5)
    .failOffsetX([-10, 10])
    .onUpdate((event) => {
      if (event.translationY > 0) {
        pullY.value = event.translationY * 0.4;
      }
    })
    .onEnd((event) => {
      if (event.translationY > 120) {
        pullY.value = withTiming(0, undefined, (finished) => {
          if (finished) runOnJS(handleTriggerAdd)();
        });
      } else {
        pullY.value = withTiming(0, {
          duration: 350,
          easing: Easing.inOut(Easing.quad),
        });
      }
    });

  // Known without a licence, not « failed to load »: nothing to show as a
  // card, the screen asks for the attestation instead (#987).
  const awaitsLicence =
    role === "LICENSEE" && ffdUser?.licenseNumber === NO_LICENSE_NUMBER;

  // List Logic
  const getListItems = () => {
    if (role === "GUEST") {
      return [{ type: "GUEST", data: null }];
    }
    if (role === "STAFF" || role === "CLUB") {
      // Real account holder only (#234): no demo name, number or structure.
      const items: Array<{ type: string; data: LicenseUser | null }> = [
        { type: "STAFF", data: buildAccountCard(role, accountHolder) },
      ];
      // Multi-profile account also licensed (#248): its FFD (and WDSF)
      // license, with QR and Apple Wallet, as in the licensee space. Only the
      // current account's own license, never a previous account's.
      const ownsLicense =
        ffdUser !== null &&
        licenseOwner !== null &&
        licenseOwner === accountHolder?.owner;
      if (ownsLicense) {
        items.push({ type: "FFD", data: ffdUser });
        if (showWdsf && wdsfUser) {
          items.push({ type: "WDSF", data: wdsfUser });
        }
      }
      return items;
    }

    // LICENSEE
    const items = [];
    if (ffdUser && !awaitsLicence) {
      items.push({ type: "FFD", data: ffdUser });
    }

    if (showWdsf && wdsfUser) {
      items.push({ type: "WDSF", data: wdsfUser });
    } else if (
      !showWdsf &&
      !awaitsLicence &&
      !(licenseUnavailable && !ffdUser)
    ) {
      // No pull-to-add WDSF card on the "license unavailable" state: adding a
      // WDSF license needs the network and the FFD card it stacks on.
      items.push({ type: "ADD_WDSF", data: null });
    }

    return items;
  };

  return {
    state: {
      loadingPdf,
      showQr,
      activeQrData: activeQrData as
        | {
            [key: string]: string | number | boolean | undefined;
            id?: string;
            type?: string;
          }
        | string
        | null,
      photoUri,
      activeCardIndex,
      showWdsf,
      wdsfModalVisible,
      verifyingWdsf,
      wdsfError,
      role,
      listItems: getListItems(),
      pullY,
      pullGesture,
      offlineSince,
      licenseUnavailable,
      licenseUnavailableReason,
      awaitsLicence,
    },
    actions: {
      setWdsfModalVisible,
      setShowQr,
      handleCardPress,
      handleShowQr,
      generateAndSharePdf,
      handleVerifyWdsf,
      handleRemoveWdsfWithConfirm,
      handleAddWdsf,
    },
  };
};
