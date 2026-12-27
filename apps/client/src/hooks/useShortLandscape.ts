import { useWindowDimensions } from "react-native";

/** Tallest window laid out as a phone on its side; a tablet keeps the page. */
const SHORT_WINDOW_HEIGHT = 500;

/** Phone held sideways: too little height for a portrait layout. */
export function useShortLandscape(): boolean {
  const { width, height } = useWindowDimensions();
  return width > height && height < SHORT_WINDOW_HEIGHT;
}
