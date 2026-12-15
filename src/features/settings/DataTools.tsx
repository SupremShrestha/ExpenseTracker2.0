import { useRef, useState } from "react";
import { useDb } from "../../hooks/useDb";
import { exportCsv, importCsv } from "../../services/backup/csv";
import { exportJson, importJson } from "../../services/backup/json";

function download({ filename, blob, count }: { filename: string; blob: Blob; count: number }) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
    return count;
}

export default function DataTools() {
    const db = useDb();
    const csvRef = useRef<HTMLInputElement>(null);
    const jsonRef = useRef<HTMLInputElement>(null);
    const [history, setHistory] = useState(false);
    const [msg, setMsg] = useState("");

    async function run(fn: () => Promise<string>) {
        try {
            setMsg(await fn());
        } catch (e: any) {
            setMsg(`Failed: ${e?.message ?? e}`);
        }
    }

    async function onCsvFile(e: React.ChangeEvent<HTMLInputElement>) {
        const file = e.target.files?.[0];
        e.target.value = "";
        if (!file) return;
        await run(async () => {
            const r = await importCsv(db, await file.text());
            return (
                `Imported ${r.added} expenses` +
                (r.dupes ? `, skipped ${r.dupes} duplicates` : "") +
                (r.invalid ? `, ${r.invalid} invalid rows ignored` : "") +
                (r.newCats ? `, created ${r.newCats} new categories` : "") +
                "."
            );
        });
    }

    async function onJsonFile(e: React.ChangeEvent<HTMLInputElement>) {
        const file = e.target.files?.[0];
        e.target.value = "";
        if (!file) return;
        await run(async () => {
            const r = await importJson(db, await file.text());
            return (
                `Restored ${r.added} new and ${r.updated} updated items` +
                (r.current ? `, ${r.current} were already up to date` : "") +
                (r.invalid ? `, ${r.invalid} invalid items ignored` : "") +
                ". They will sync shortly."
            );
        });
    }

    return (
        <details style={{ margin: "16px 0" }}>
            <summary>
                <b>Backup &amp; restore</b>
            </summary>

            <div style={{ display: "grid", gap: 10, marginTop: 10 }}>
                <b>Full backup (recommended)</b>
                <small>
                    Includes expenses, receipt photos, income, wallets, transfers, subscriptions, wishlist items, debts, shared bills, categories,
                    budgets, recurring items and goals. Keep this file private and restore it into the same account.
                </small>
                <label className="check-line">
                    <input type="checkbox" checked={history} onChange={e => setHistory(e.target.checked)} />
                    Include edit history and deleted transactions
                </label>
                <div style={{ display: "flex", gap: 8 }}>
                    <button
                        className="primary"
                        onClick={() =>
                            run(
                                async () =>
                                    `Backed up ${download(await exportJson(db, history))} items.`,
                            )
                        }
                    >
                        Download backup
                    </button>
                    <button onClick={() => jsonRef.current?.click()}>
                        Restore
                    </button>
                    <input
                        ref={jsonRef}
                        type="file"
                        accept=".json,application/json"
                        hidden
                        onChange={onJsonFile}
                    />
                </div>

                <b style={{ marginTop: 8 }}>Expenses as CSV</b>
                <small>
                    Include a date (YYYY-MM-DD) and amount. Category, note and wallet are optional.
                    New wallets start at zero. Use a full backup to keep receipt photos.
                </small>
                <div style={{ display: "flex", gap: 8 }}>
                    <button
                        onClick={() =>
                            run(
                                async () =>
                                    `Exported ${download(await exportCsv(db))} expenses.`,
                            )
                        }
                    >
                        Export CSV
                    </button>
                    <button onClick={() => csvRef.current?.click()}>
                        Import CSV
                    </button>
                    <input
                        ref={csvRef}
                        type="file"
                        accept=".csv,text/csv"
                        hidden
                        onChange={onCsvFile}
                    />
                </div>

                {msg && <small>{msg}</small>}
            </div>
        </details>
    );
}
