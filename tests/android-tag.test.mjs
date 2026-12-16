import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

test("pushes advance stable Android tags and retries cannot republish older commits", t => {
    const cwd = mkdtempSync(join(tmpdir(), "khata-tags-"));
    t.after(() => rmSync(cwd, { recursive: true, force: true }));
    const script = fileURLToPath(new URL("../scripts/next-android-tag.mjs", import.meta.url));
    const git = (...args) => execFileSync("git", args, { cwd });
    const push = () => git("-c", "user.name=Test", "-c", "user.email=test@example.com",
        "commit", "--no-gpg-sign", "--allow-empty", "-m", "Change");
    const next = () => execFileSync(process.execPath, ["--experimental-strip-types", script],
        { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();

    git("init", "-q", "-b", "main");
    push();
    assert.equal(next(), "v1.1.1");
    git("tag", "v1.1.1");
    push();
    git("tag", "v2.0.0-rc1");
    assert.equal(next(), "v1.1.2");
    git("tag", "v1.1.2");
    assert.equal(next(), "");
    push();
    git("tag", "v1.1.999");
    push();
    assert.equal(next(), "v1.2.0");
    git("tag", "v1.999.999");
    push();
    assert.equal(next(), "v2.0.0");
    git("checkout", "-q", "--detach", "v1.1.1");
    assert.equal(next(), "");
});
