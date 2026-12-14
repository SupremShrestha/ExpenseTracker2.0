import { createContext, useContext } from "react";
import { fmt, fmtCents, signedAmount } from "../../utils/format";
import type { Lock } from "./lock";

export const Privacy = createContext<{
    lock: Lock | null;
    hidden: boolean;
    toggle: () => void;
    lockNow: () => void;
} | null>(null);

export function usePrivacy() {
    const value = useContext(Privacy);
    if (!value) throw new Error("Privacy settings unavailable.");
    return value;
}

const mask = () => "••••";
const hidden = { fmt: mask, fmtCents: mask, signedAmount: mask };
const visible = { fmt, fmtCents, signedAmount };

// Only mask the rendered view. Calculations and exported records keep their values.
export function useAmounts() {
    return usePrivacy().hidden ? hidden : visible;
}
