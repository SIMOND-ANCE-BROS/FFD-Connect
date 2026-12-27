import { create } from "zustand";

interface CguState {
  /**
   * The terms of use are not on screen and will not appear for this session.
   * False until CguAcceptanceModal has checked: a system dialog opened before
   * that would cover them (#1441).
   */
  settled: boolean;
  setSettled: (settled: boolean) => void;
}

export const useCguStore = create<CguState>((set) => ({
  settled: false,
  setSettled: (settled) => set({ settled }),
}));
