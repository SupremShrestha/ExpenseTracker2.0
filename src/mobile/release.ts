// Keep each component in its own three digits. The offset puts every release
// above the original timestamp-based APK (versionCode 29957140).
export function androidVersion(tag: string) {
    const match = /^v([1-9]\d{0,2})\.(0|[1-9]\d{0,2})\.(0|[1-9]\d{0,2})$/.exec(tag);
    if (!match) throw new Error("Expected a stable Android release tag like v1.1.1.");
    const [, major, minor, patch] = match.map(Number);
    return { version: tag.slice(1), code: 30_000_000 + major * 1_000_000 + minor * 1000 + patch };
}

export const latestRelease = "https://api.github.com/repos/SupremShrestha/ExpenseTracker2.0/releases/latest";

type Asset = { name: string; state: string; digest?: string; size: number };
type Release = { tag_name: string; draft: boolean; prerelease: boolean; body?: string; assets: Asset[] };

export function parseRelease(data: Release) {
    if (data.draft !== false || data.prerelease !== false || typeof data.tag_name !== "string") {
        throw new Error("Invalid release");
    }
    const version = androidVersion(data.tag_name);
    const apk = data.assets.find(asset => asset.name === "Khata.apk" && asset.state === "uploaded");
    if (!apk) return null; // The release workflow may still be building.
    if (!apk.digest || !/^sha256:[a-f0-9]{64}$/.test(apk.digest) ||
        !Number.isSafeInteger(apk.size) || apk.size <= 0 || apk.size > 100 * 1024 * 1024) {
        throw new Error("Invalid APK metadata");
    }
    const notes = (data.body ?? "").trim();
    return { ...version, size: apk.size, sha256: apk.digest.slice(7),
        notes: notes.length > 600 ? notes.slice(0, 600) + "…" : notes };
}
