import { NativeStackScreenProps } from "@react-navigation/native-stack";
import { ShieldAlert, WifiOff } from "lucide-react-native";
import React, { useRef, useState } from "react";
import { StyleSheet } from "react-native";
import type { KeyboardAwareScrollViewRef } from "react-native-keyboard-controller";
import { AppText } from "../../../components/AppText";
import { FormScrollView } from "../../../components/FormScrollView";
import { ScreenLoader } from "../../../components/ScreenLoader";
import { useTheme } from "../../../context/ThemeContext";
import { RootStackParamList } from "../../../navigation/types";
import { announce } from "../../../utils/announce";
import { MyPhotos } from "../components/MyPhotos";
import { MyProfileForm } from "../components/MyProfileForm";
import { MyProfileOptions } from "../components/MyProfileOptions";
import { PartnerNotice } from "../components/PartnerNotice";
import { PartnerScreen } from "../components/PartnerScreen";
import { useMyPartnerProfile } from "../hooks/usePartnerSearch";
import { REFUSAL_COPY } from "../utils/partnerSearchCopy";

type Props = NativeStackScreenProps<RootStackParamList, "PartnerSearchMe">;

const CREATED = "Profil enregistré. Ajoutez maintenant vos photos.";

/** My profile in the partner search (#8): photos, answers, who I blocked. */
export const MyPartnerProfileScreen: React.FC<Props> = ({ navigation }) => {
  const { data, isLoading, error, refetch } = useMyPartnerProfile();
  const { theme } = useTheme();
  const scroll = useRef<KeyboardAwareScrollViewRef>(null);
  const [created, setCreated] = useState(false);

  // The photos appear at the top of the page, out of sight of the save button.
  const onCreated = () => {
    setCreated(true);
    announce(CREATED);
    scroll.current?.scrollTo({ y: 0, animated: true });
  };

  const content = () => {
    if (isLoading) return <ScreenLoader testID="partner-me-loading" />;
    if (!data) {
      return (
        <PartnerNotice
          Icon={WifiOff}
          title="Chargement impossible"
          text={error?.message ?? "Réessayez."}
          action={{ title: "Réessayer", onPress: () => void refetch() }}
          testID="partner-me-error"
        />
      );
    }
    const { profile, refusal } = data;
    // A profile written before the refusal can still be erased.
    return (
      <>
        {refusal ? (
          <PartnerNotice
            Icon={ShieldAlert}
            {...REFUSAL_COPY[refusal]}
            testID="partner-me-refused"
          />
        ) : (
          <>
            {created && (
              <AppText
                variant="body"
                color={theme.successText}
                testID="partner-me-created"
              >
                {CREATED}
              </AppText>
            )}
            {profile && <MyPhotos photos={profile.photos} />}
            <MyProfileForm profile={profile} onCreated={onCreated} />
          </>
        )}
        {profile && (
          <MyProfileOptions
            canUnblock={!refusal}
            onRemoved={() => navigation.popTo("PartnerSearch")}
          />
        )}
      </>
    );
  };

  return (
    <PartnerScreen title="Mon profil" onBack={() => navigation.goBack()}>
      {(headerH) => (
        <FormScrollView
          ref={scroll}
          contentContainerStyle={[styles.content, { paddingTop: headerH }]}
        >
          {content()}
        </FormScrollView>
      )}
    </PartnerScreen>
  );
};

const styles = StyleSheet.create({
  content: { flexGrow: 1, gap: 24, paddingHorizontal: 16, paddingBottom: 40 },
});
