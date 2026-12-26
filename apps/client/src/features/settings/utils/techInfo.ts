import * as Device from "expo-device";
import { Platform } from "react-native";
import { STATIC_BASE_URL } from "../../../config";
import { getAppIdentity } from "../../../utils/appIdentity";

export interface InfoLine {
  label: string;
  value: string;
}

const osLabel = (): string => {
  if (Platform.OS === "ios") return "iOS";
  if (Platform.OS === "android") return "Android";
  return Platform.OS;
};

/**
 * What « À propos de l'app » shows, read at runtime (channel and OTA really
 * running, see utils/appIdentity): `main` for anyone, `support` for whoever
 * looks into a problem.
 */
export function getTechInfo(): { main: InfoLine[]; support: InfoLine[] } {
  const id = getAppIdentity();
  return {
    main: [
      { label: "Version", value: id.running },
      // Another number than the installed app: an update was applied over it.
      ...(id.running === id.version
        ? []
        : [{ label: "App installée", value: id.version }]),
      { label: "Édition", value: id.environment },
    ],
    support: [
      { label: "Téléphone", value: Device.modelName ?? "Inconnu" },
      {
        label: "Système",
        value: `${osLabel()} ${Device.osVersion ?? "?"}`,
      },
      { label: "Mise à jour", value: id.update },
      { label: "Code", value: id.code },
      { label: "Compatibilité", value: id.otaCompatibility },
      {
        label: "Adresse du serveur",
        value: STATIC_BASE_URL.replace(/^https?:\/\//, "") || "Non configurée",
      },
    ],
  };
}

/** One « Libellé : valeur » per line, ready to paste in a message. */
export function formatTechInfo(lines: InfoLine[]): string {
  return [
    "FFD Connect",
    ...lines.map(({ label, value }) => `${label} : ${value}`),
  ].join("\n");
}
