import { test } from "node:test";
import assert from "node:assert/strict";
import { androidVersion, parseRelease } from "../src/mobile/release.ts";

const asset = { name: "Khata.apk", size: 7864321, digest: "sha256:" + "b".repeat(64), state: "uploaded" };
const release = { tag_name: "v1.1.1", draft: false, prerelease: false, assets: [asset], body: "  New widgets  " };

test("Android release codes increase across the original APK and stable releases", () => {
    const tags = ["v1.1.0", "v1.1.1", "v1.1.999", "v1.2.0", "v2.0.0", "v999.999.999"];
    let previous = 29957140;
    for (const tag of tags) {
        const { code, version } = androidVersion(tag);
        assert.equal(version, tag.slice(1));
        assert.ok(code > previous && code < 2100000000);
        previous = code;
    }
    for (const tag of ["v1.01.0", "1.1.2", "v1.2.1000", "v1.2.3-beta", "v1.2.3/another", "v0.0.1"]) {
        assert.throws(() => androidVersion(tag));
    }
});

test("release checks require a stable, completed APK with bounded size and SHA-256", () => {
    assert.deepEqual(parseRelease(release), { code: 31001001, version: "1.1.1", size: asset.size,
        sha256: "b".repeat(64), notes: "New widgets" });
    assert.equal(parseRelease({ ...release, assets: [] }), null);
    assert.equal(parseRelease({ ...release, assets: [{ ...asset, state: "open" }] }), null);
    assert.equal(parseRelease({ ...release, assets: [{ ...asset, name: "other.apk" }] }), null);
    for (const metadata of [{ draft: true }, { prerelease: true }, { tag_name: "v2.0.0-rc1" }]) {
        assert.throws(() => parseRelease({ ...release, ...metadata }));
    }
    for (const invalid of [{ size: 0 }, { size: 104857601 }, { digest: null }, { digest: "bad" }]) {
        assert.throws(() => parseRelease({ ...release, assets: [{ ...asset, ...invalid }] }));
    }
});
