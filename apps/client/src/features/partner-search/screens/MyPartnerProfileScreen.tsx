import { NativeStackScreenProps } from "@react-navigation/native-stack";
import { ShieldAlert, WifiOff } from "lucide-react-native";
import React from "react";
import { ScrollView, StyleSheet } from "react-native";
import { ScreenLoader } from "../../../components/ScreenLoader";
import { RootStackParamList } from "../../../navigation/types";
import { MyPhotos } from "../components/MyPhotos";
import { MyProfileForm } from "../components/MyProfileForm";
import { MyProfileOptions } from "../components/MyProfileOptions";
import { PartnerNotice } from "../components/PartnerNotice";
import { PartnerScreen } from "../components/PartnerScreen";
import { useMyPartnerProfile } from "../hooks/usePartnerSearch";
import { REFUSAL_COPY } from "../utils/partnerSearchCopy";

type Props = NativeStackScreenProps<RootStackParamList, "PartnerSearchMe">;

/** My profile in the partner search (#8): photos, answers, who I blocked. */
export const MyPartnerProfileScreen: React.FC<Props> = ({ navigation }) => {
  const { data, isLoading, error, refetch } = useMyPartnerProfile();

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
            {profile && <MyPhotos photos={profile.photos} />}
            <MyProfileForm profile={profile} />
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
        <ScrollView
          contentContainerStyle={[styles.content, { paddingTop: headerH }]}
          keyboardShouldPersistTaps="handled"
        >
          {content()}
        </ScrollView>
      )}
    </PartnerScreen>
  );
};

const styles = StyleSheet.create({
  content: { flexGrow: 1, gap: 24, paddingHorizontal: 16, paddingBottom: 40 },
});
