/**
 * Web export only: expo-secure-store has no web implementation. Values live in
 * memory, never in localStorage: a reload signs out, but no token is ever left
 * readable in the browser.
 */
const values = new Map<string, string>();

export const AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY = 0;

export const getItemAsync = (key: string): Promise<string | null> =>
  Promise.resolve(values.get(key) ?? null);

export const setItemAsync = (key: string, value: string): Promise<void> => {
  values.set(key, value);
  return Promise.resolve();
};

export const deleteItemAsync = (key: string): Promise<void> => {
  values.delete(key);
  return Promise.resolve();
};
