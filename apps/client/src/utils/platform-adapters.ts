/**
 * Platform adapters for web compatibility
 * Provides web-compatible implementations for native-only modules
 */

import { Platform, Share } from "react-native";

interface NavigatorWithShare extends Navigator {
  share?: (data: {
    title?: string;
    text?: string;
    url?: string;
  }) => Promise<void>;
  clipboard: { writeText: (text: string) => Promise<void> };
}

/**
 * HTML to PDF Adapter
 * Uses expo-print on native, blob URL on web
 */
export const PDFAdapter = {
  generatePDF: async (options: {
    html: string;
    fileName?: string;
  }): Promise<{ filePath: string }> => {
    if (Platform.OS === "web") {
      const blob = new Blob([options.html], {
        type: "text/html",
        lastModified: Date.now(),
      });
      const url = URL.createObjectURL(blob);
      return { filePath: url };
    }
    const Print = await import("expo-print");
    const { uri } = await Print.printToFileAsync({ html: options.html });
    return { filePath: uri };
  },
};

/**
 * Share Adapter
 * Provides web-compatible sharing functionality
 */
export const ShareAdapter = {
  open: async (options: {
    url?: string;
    title?: string;
    message?: string;
  }): Promise<{ action: string }> => {
    if (Platform.OS === "web") {
      const nav = navigator as NavigatorWithShare;
      if (nav.share) {
        await nav.share({
          title: options.title,
          text: options.message,
          url: options.url,
        });
        return { action: "sharedAction" };
      }
      if (options.url) {
        await nav.clipboard.writeText(options.url);
        return { action: "sharedAction" };
      }
      throw new Error("Web Share API not available");
    }
    return Share.share({
      title: options.title,
      message: options.message ?? "",
      url: options.url,
    });
  },
};
