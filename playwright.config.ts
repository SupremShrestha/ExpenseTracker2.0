import { defineConfig } from "@playwright/test";

const baseURL = "http://127.0.0.1:4179";

export default defineConfig({
    testDir: "./tests/browser",
    use: {
        baseURL,
        locale: "en-US",
        channel: process.env.PLAYWRIGHT_CHANNEL,
        actionTimeout: 8000,
    },
    projects: [
        { name: "desktop", testIgnore: "**/gestures.spec.ts", use: { viewport: { width: 1366, height: 900 } } },
        {
            name: "phone",
            use: { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true },
        },
    ],
    webServer: {
        command: "npm run dev -- --host 127.0.0.1 --port 4179 --strictPort",
        url: baseURL,
        env: {
            VITE_SUPABASE_URL: baseURL,
            VITE_SUPABASE_ANON_KEY: "local-test-only",
        },
    },
});
