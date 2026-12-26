import * as ImagePicker from "expo-image-picker";
import { useEffect, useState } from "react";
import { Alert } from "react-native";
import { formatAppIdentityInline } from "../../../utils/appIdentity";
import { compressPickedImage } from "../../../utils/compressImage";
import { ReportService } from "../services/ReportService";

export type ReportType = "BUG" | "FEATURE";
export type ReportSeverity = "LOW" | "MEDIUM" | "HIGH";

/** `value` is what the backend stores and maps to labels; never translate it. */
export const REPORT_AREAS = [
  { label: "Connexion", value: "Connexion" },
  { label: "Licence", value: "Licences" },
  { label: "Musiques", value: "Musique" },
  { label: "Événements", value: "Compétition" },
  { label: "Carrière", value: "Carrière" },
  { label: "Club", value: "Club" },
  { label: "Notifications", value: "Notifications" },
  { label: "Affichage", value: "Thème" },
  { label: "Autre", value: "Autre" },
];

/** Limits of the backend's CreateReportDto. */
export const DESCRIPTION_MAX_LENGTH = 5000;
const TITLE_MAX_LENGTH = 80;

/** Title of a report: the first line of the message, cut on a word. */
export function reportTitle(description: string): string {
  const [line] = description.trim().split("\n");
  if (line.length <= TITLE_MAX_LENGTH) return line.trim();
  const cut = line.slice(0, TITLE_MAX_LENGTH);
  const lastSpace = cut.lastIndexOf(" ");
  return `${(lastSpace > 0 ? cut.slice(0, lastSpace) : cut).trim()}…`;
}

interface UseReportModalLogicProps {
  visible: boolean;
  /** What the opening button asked for. */
  initialType: ReportType;
  onClose: () => void;
}

export const useReportModalLogic = ({
  visible,
  initialType,
  onClose,
}: UseReportModalLogicProps) => {
  const [type, setType] = useState<ReportType>(initialType);
  // Optional answers: nothing is chosen for the user.
  const [module, setModule] = useState<string | null>(null);
  const [severity, setSeverity] = useState<ReportSeverity | null>(null);
  const [description, setDescription] = useState("");
  const [image, setImage] = useState<ImagePicker.ImagePickerAsset | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isSuccess, setIsSuccess] = useState(false);

  useEffect(() => {
    if (visible) setType(initialType);
  }, [visible, initialType]);

  const handlePickImage = async () => {
    try {
      const { status } =
        await ImagePicker.requestMediaLibraryPermissionsAsync();
      // eslint-disable-next-line @typescript-eslint/no-unsafe-enum-comparison
      if (status !== "granted") {
        Alert.alert(
          "Permission requise",
          "Accès à la galerie photo nécessaire.",
        );
        return;
      }

      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ImagePicker.MediaTypeOptions.Images,
        allowsEditing: false,
        quality: 0.8,
        selectionLimit: 1,
      });

      if (!result.canceled && result.assets.length > 0) {
        setImage(await compressPickedImage(result.assets[0]));
      }
    } catch {
      Alert.alert("Erreur", "Impossible de sélectionner une image.");
    }
  };

  const handleRemoveImage = () => {
    setImage(null);
  };

  const resetForm = () => {
    setDescription("");
    setImage(null);
    setModule(null);
    setSeverity(null);
    setIsSuccess(false);
  };

  const canSubmit = description.trim() !== "" && !isSubmitting;

  const handleSubmit = async () => {
    if (!canSubmit) return;

    try {
      setIsSubmitting(true);
      await ReportService.sendReport({
        type,
        title: reportTitle(description),
        description: description.trim(),
        module: module ?? undefined,
        severity: type === "BUG" ? (severity ?? undefined) : undefined,
        // Version + build, variante, SHA git et OTA : de quoi retrouver le code exact.
        appVersion: formatAppIdentityInline(),
        image: image
          ? {
              uri: image.uri,
              type: image.mimeType ?? "image/jpeg",
              name: image.fileName ?? "image.jpg",
            }
          : undefined,
      });
      setIsSuccess(true);
    } catch {
      Alert.alert(
        "Erreur",
        "Votre message n'a pas pu être envoyé. Il est conservé ici : réessayez dans un instant.",
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  /** Closing keeps the draft; only a sent message clears the form. */
  const handleClose = () => {
    if (isSuccess) resetForm();
    onClose();
  };

  return {
    state: {
      type,
      module,
      severity,
      description,
      image,
      isSubmitting,
      isSuccess,
      canSubmit,
    },
    actions: {
      setType,
      setModule,
      setSeverity,
      setDescription,
      handlePickImage,
      handleRemoveImage,
      handleSubmit,
      handleClose,
    },
  };
};
