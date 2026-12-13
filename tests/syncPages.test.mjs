import assert from "node:assert/strict";
import test from "node:test";
import { createClient } from "@supabase/supabase-js";
import { syncPages } from "../src/services/sync/syncPages.ts";

function mockClient(fetch) {
    return createClient("https://example.invalid", "test", {
        auth: { persistSession: false, autoRefreshToken: false },
        global: { fetch },
    });
}

test("sync advances through multiple full pages with the same timestamp", async () => {
    const since = "2026-12-01T12:00:00.123456+00:00";
    const rows = Array.from({ length: 2001 }, (_, i) => ({
        updated_at: i === 2000 ? "2026-12-02T00:00:00+00:00" : since,
        id: `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`,
    }));
    const requests = [];
    const client = mockClient(async url => {
        const start = requests.length * 1000;
        requests.push(new URL(url).searchParams);
        return Response.json(rows.slice(start, start + 1000));
    });
    const received = [];
    for await (const page of syncPages(client, "expenses", since, "owner")) received.push(...page);
    assert.deepEqual(received, rows);
    assert.equal(requests.length, 3);
    assert.equal(requests[0].get("updated_at"), `gte.${since}`);
    for (const [index, params] of requests.entries()) {
        assert.equal(params.get("user_id"), "eq.owner");
        assert.equal(params.get("order"), "updated_at.asc,id.asc");
        assert.equal(params.get("limit"), "1000");
        if (index > 0) {
            const last = rows[index * 1000 - 1];
            assert.equal(params.get("or"),
                `(updated_at.gt.${since},and(updated_at.eq.${since},id.gt.${last.id}))`);
        }
    }
});

test("pull failures propagate to the sync indicator", async () => {
    const client = mockClient(async () => Response.json({ message: "failed" }, { status: 400 }));
    await assert.rejects(syncPages(client, "income", "2026-01-01", "owner").next(), { message: "failed" });
});
