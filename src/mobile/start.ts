import { App } from "@capacitor/app";
import { supabase } from "../services/supabase";
import { authRedirect, clearWidget } from "./android";

export function startAndroid() {
    clearWidget();
    // BridgeActivity dispatches the initial intent and later taps to appUrlOpen.
    // The plugin retains the first event until this listener is attached.
    void App.addListener("appUrlOpen", async ({ url }) => {
        const action = /^app\.khata\.ledger:\/\/widget\/(home|activity|budget|week|month|add-income|add-expense)$/.exec(url)?.[1];
        if (action) {
            if (!document.querySelector("dialog[open]")) location.hash = "/" + action;
            return;
        }
        if (!url.startsWith(authRedirect + "?")) return;
        const code = new URL(url).searchParams.get("code");
        if (code) {
            const { error } = await supabase.auth.exchangeCodeForSession(code);
            if (!error) return;
        }
        window.alert("This sign-in link expired or was opened on another device. Start again in Khata.");
    });
    void App.addListener("backButton", ({ canGoBack }) => {
        const dialog = document.querySelector("dialog[open]");
        if (dialog) dialog.dispatchEvent(new Event("cancel", { cancelable: true }));
        else if (canGoBack) history.back();
        else void App.minimizeApp();
    });
}
