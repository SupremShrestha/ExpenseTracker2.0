import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, writeFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { join, resolve } from "node:path";
import { androidVersion } from "../src/mobile/release.ts";
import { loadEnv } from "vite";

const windows = process.platform === "win32";
function run(command, args, cwd = process.cwd()) {
    const result = spawnSync(command, args, { cwd, stdio: "inherit", shell: windows });
    if (result.error) throw result.error;
    if (result.status !== 0) process.exit(result.status ?? 1);
}

const env = loadEnv("android", process.cwd());
const key = env.VITE_SUPABASE_ANON_KEY ?? "";
const anonJwt = key.split(".").length === 3 &&
    JSON.parse(Buffer.from(key.split(".")[1], "base64url").toString()).role === "anon";
if (!env.VITE_SUPABASE_URL?.startsWith("https://") || !(key.startsWith("sb_publishable_") || anonJwt)) {
    throw new Error("Set an HTTPS VITE_SUPABASE_URL and a public Supabase publishable or anon key in .env.local.");
}

const unsigned = process.argv.includes("--unsigned");
const tag = process.env.KHATA_TAG ?? spawnSync("git", ["describe", "--tags", "--match", "v[0-9]*", "--abbrev=0"],
    { encoding: "utf8" }).stdout?.trim();
const { version, code } = androidVersion(tag || "v1.1.0");
const signing = resolve("android/.signing");
const store = join(signing, "khata.p12");
const password = join(signing, "password");
if (existsSync(store) !== existsSync(password)) throw new Error("Restore the missing signing file before building an update.");
if (unsigned && existsSync(store)) throw new Error("Use a clean checkout for unsigned CI builds.");
if (!unsigned && !existsSync(store)) {
    if (process.env.CI) throw new Error("CI must never generate a signing key.");
    mkdirSync(signing, { mode: 0o700, recursive: true });
    writeFileSync(password, randomBytes(32).toString("hex"), { mode: 0o600, flag: "wx" });
    const bin = process.env.JAVA_HOME ? join(process.env.JAVA_HOME, "bin", "keytool") : "keytool";
    run(bin, ["-genkeypair", "-keystore", store, "-storetype", "PKCS12", "-storepass:file", password,
        "-alias", "khata", "-keyalg", "RSA", "-keysize", "3072", "-validity", "10000", "-dname", "CN=Khata"]);
    console.log("Keep a private backup of android/.signing for future updates.");
}

run("npm", ["run", "android:sync"]);
run(windows ? "gradlew.bat" : "./gradlew", [":app:testDebugUnitTest", ":app:assembleRelease",
    "-PkhataVersionCode=" + code, "-PkhataVersionName=" + version], "android");
if (unsigned) process.exit(0);
copyFileSync("android/app/build/outputs/apk/release/app-release.apk", "android/Khata.apk");
console.log("Ready to install", resolve("android/Khata.apk"));
