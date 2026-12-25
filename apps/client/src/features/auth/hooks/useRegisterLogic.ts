import { NativeStackNavigationProp } from "@react-navigation/native-stack";
import { useState } from "react";
import { Alert } from "react-native";
import { RootStackParamList } from "../../../navigation/types";
import { analytics } from "../../../services/analytics";
import { useAuthStore } from "../../../stores/auth.store";
import { createLogger } from "../../../utils/logger";
import { acceptCgu } from "../../legal/cguConsent";
import { currentCguSubject } from "../../legal/cguSubject";
import {
  isMinorLicenseNumber,
  looksLikeEmail,
} from "../../parental-consent/parentalConsent";
import { useAuthRepository } from "../context/AuthContext";
import { ReportedError } from "../services/formRefusal";

const logger = createLogger("useRegisterLogic");

type RegisterScreenNavigationProp = NativeStackNavigationProp<
  RootStackParamList,
  "Register"
>;

interface UseRegisterLogicProps {
  navigation: RegisterScreenNavigationProp;
}

export const useRegisterLogic = ({ navigation }: UseRegisterLogicProps) => {
  const auth = useAuthRepository();
  const refreshAuth = useAuthStore((s) => s.refreshAuth);

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [licenseNumber, setLicenseNumber] = useState("");
  const [lastName, setLastName] = useState("");
  const [firstName, setFirstName] = useState("");
  const [parentEmail, setParentEmail] = useState("");
  // Minor (#61): the licence number encodes the birth date — ask for a
  // parent's address. The server decides for real; this only shows the field.
  const isMinor = isMinorLicenseNumber(licenseNumber);

  const [loading, setLoading] = useState(false);
  const [isPasswordVisible, setIsPasswordVisible] = useState(false);
  const [focusedField, setFocusedField] = useState<string | null>(null);
  const [cguAccepted, setCguAccepted] = useState(false);

  const handleRegister = async () => {
    if (
      !email.trim() ||
      !password ||
      !licenseNumber.trim() ||
      !lastName.trim() ||
      !firstName.trim()
    ) {
      Alert.alert("Erreur", "Tous les champs sont obligatoires");
      return;
    }

    // The server refuses these too, but in English.
    if (!looksLikeEmail(email.trim())) {
      Alert.alert("Erreur", "Veuillez entrer une adresse email valide.");
      return;
    }

    if (password !== confirmPassword) {
      Alert.alert("Erreur", "Les mots de passe ne correspondent pas");
      return;
    }

    if (password.length < 8) {
      Alert.alert(
        "Erreur",
        "Le mot de passe doit contenir au moins 8 caractères",
      );
      return;
    }

    if (isMinor) {
      const trimmedParent = parentEmail.trim();
      if (!looksLikeEmail(trimmedParent)) {
        Alert.alert(
          "Accord parental",
          "Vous êtes mineur(e) : indiquez l'adresse e-mail d'un parent ou représentant légal. Il recevra un lien pour donner son accord.",
        );
        return;
      }
      if (trimmedParent.toLowerCase() === email.trim().toLowerCase()) {
        Alert.alert(
          "Accord parental",
          "L'adresse du représentant légal doit être différente de la vôtre.",
        );
        return;
      }
    }

    if (!cguAccepted) {
      Alert.alert(
        "Conditions d'utilisation",
        "Vous devez accepter les conditions générales d'utilisation pour créer un compte.",
      );
      return;
    }

    setLoading(true);
    try {
      await auth.register(
        email.trim(),
        password,
        licenseNumber.trim(),
        lastName.trim(),
        firstName.trim(),
        isMinor ? parentEmail.trim() : undefined,
      );
      analytics.logEvent("register", {});
      // La case CGU cochée vaut acceptation du NOUVEAU compte (#424, #894) :
      // enregistrée sur ce compte, la modale ne réapparaît pas ensuite.
      const subject = await currentCguSubject();
      if (subject) await acceptCgu(subject);
      await refreshAuth();
    } catch (e) {
      const error = e as Error;
      if (!(error instanceof ReportedError)) {
        logger.error("Registration failed", error);
      }
      Alert.alert("Inscription impossible", error.message);
    } finally {
      setLoading(false);
    }
  };

  const handleGoToLogin = () => {
    navigation.navigate("Login");
  };

  return {
    state: {
      email,
      password,
      confirmPassword,
      licenseNumber,
      lastName,
      firstName,
      parentEmail,
      isMinor,
      loading,
      isPasswordVisible,
      focusedField,
      cguAccepted,
    },
    actions: {
      setEmail,
      setPassword,
      setConfirmPassword,
      setLicenseNumber,
      setLastName,
      setFirstName,
      setParentEmail,
      togglePasswordVisibility: () => setIsPasswordVisible((prev) => !prev),
      setFocusedField,
      toggleCguAccepted: () => setCguAccepted((prev) => !prev),
      onRegister: handleRegister,
      onGoToLogin: handleGoToLogin,
    },
  };
};
