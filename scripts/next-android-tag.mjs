import { execFileSync, spawnSync } from "node:child_process";
import { androidVersion } from "../src/mobile/release.ts";

// The original updater shipped locally before the first public Git tag.
let latest;
let highest = androidVersion("v1.1.0").code;
const tags = execFileSync("git", ["tag", "--list", "v*"], { encoding: "utf8" });
for (const tag of tags.trim().split("\n")) {
    let code;
    try {
        code = androidVersion(tag).code;
    } catch {
        continue; // Ignore prereleases and unrelated tags.
    }
    if (code >= highest) {
        highest = code;
        latest = tag;
    }
}

if (latest) {
    // A retry after a successful release must never promote older code.
    const result = spawnSync("git", ["merge-base", "--is-ancestor", "HEAD", "refs/tags/" + latest]);
    if (result.status === 0) {
        console.error("This commit is already covered by " + latest + ".");
        process.exit(0);
    }
    if (result.status !== 1) throw new Error("Could not check the latest Android tag.");
}

// Each component occupies three decimal places in the Android version code.
const serial = highest - androidVersion("v1.0.0").code + 1;
const tag = "v" + [1 + Math.floor(serial / 1000000), Math.floor(serial / 1000) % 1000, serial % 1000].join(".");
if (androidVersion(tag).code !== highest + 1) throw new Error("Invalid next Android version.");
console.log(tag);
