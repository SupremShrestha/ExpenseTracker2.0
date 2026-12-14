import { useState } from "react";
import Sheet from "../../components/ui/Sheet";
import type { Wallet } from "../../database/schema";
import { addTransfer, deleteTransfer, deleteWallet, saveWallet } from "../../database/wallets";
import { fromCents, parseCents } from "../../domain/money";
import { useDb } from "../../hooks/useDb";
import { useSave } from "../../hooks/useSave";
import { useWalletBalances, useWalletSyncPending } from "../../hooks/useWallets";
import { today } from "../../utils/dates";
import { useAmounts } from "../privacy/context";
import WalletSelect from "./WalletSelect";

type Editor = { mode: "wallet"; wallet?: Wallet } | { mode: "transfer" };

function WalletSheet({ editor, wallets, close }: { editor: Editor; wallets: Wallet[]; close: () => void }) {
    const db = useDb();
    const transfer = editor.mode === "transfer";
    const wallet = !transfer ? editor.wallet : undefined;
    const [name, setName] = useState(wallet?.name ?? "");
    const [amount, setAmount] = useState(wallet ? String(fromCents(wallet.opening_cents)) : "");
    const [from, setFrom] = useState("");
    const [to, setTo] = useState(wallets[0]?.id ?? "");
    const [date, setDate] = useState(today());
    const [error, setError] = useState("");
    const { saving, submit } = useSave(setError);

    async function commit(action: () => Promise<unknown>) {
        try {
            await action();
            close();
        } catch (err) {
            if (err instanceof Error && err.name === "Error") setError(err.message);
            else throw err;
        }
    }

    function save() {
        const text = amount.trim();
        if (transfer) return commit(() => addTransfer(db, {
            from_wallet_id: from || null, to_wallet_id: to || null,
            amount_cents: parseCents(text), transferred_on: date,
        }));
        const cents = text.startsWith("-") ? -parseCents(text.slice(1)) : parseCents(text || "0");
        return commit(() => saveWallet(db, name, cents, wallet?.id));
    }

    return (
        <Sheet title={transfer ? "Transfer money" : wallet ? "Edit wallet" : "New wallet"}
            saving={saving} error={error} onClose={close} onSave={() => submit(save)}
            saveLabel={transfer ? "Transfer" : wallet ? "Save changes" : "Create wallet"}
            onDelete={wallet ? () => {
                if (window.confirm("Delete this wallet and its opening balance?"))
                    submit(() => commit(() => deleteWallet(db, wallet.id)));
            } : undefined}>
            {transfer ? (
                <>
                    <WalletSelect label="From" wallets={wallets} value={from} onChange={setFrom} />
                    <WalletSelect label="To" wallets={wallets} value={to} onChange={setTo} />
                    <label className="eyebrow" htmlFor="transfer-date">Date</label>
                    <input id="transfer-date" type="date" value={date} onChange={event => setDate(event.target.value)} />
                </>
            ) : (
                <>
                    <label className="eyebrow" htmlFor="wallet-name">Wallet name</label>
                    <input id="wallet-name" autoFocus placeholder="Cash, bank, eSewa…" maxLength={60}
                        value={name} onChange={event => setName(event.target.value)} />
                </>
            )}
            {!transfer && !wallet && (
                <div className="chips" aria-label="Wallet suggestions">
                    {["Cash", "Bank", "eSewa", "Khalti"].filter(option =>
                        !wallets.some(w => w.name.toLowerCase() === option.toLowerCase())
                    ).map(option => (
                        <button key={option} className="chip" type="button" onClick={() => setName(option)}>{option}</button>
                    ))}
                </div>
            )}
            <label className="eyebrow" htmlFor="wallet-amount">{transfer ? "Amount" : "Opening balance"}</label>
            <input id="wallet-amount" inputMode="decimal" placeholder="0.00" value={amount}
                onChange={event => setAmount(event.target.value)} />
            <small>{transfer ? "Transfers leave income and spending totals unchanged."
                : "Use the balance before your first entry. A negative amount represents debt."}</small>
        </Sheet>
    );
}

export default function Wallets() {
    const { fmtCents } = useAmounts();
    const db = useDb();
    const data = useWalletBalances();
    const pending = useWalletSyncPending();
    const [editor, setEditor] = useState<Editor | null>(null);
    const [error, setError] = useState("");
    if (!data) return null;
    const { wallets, balances, transfers } = data;
    const name = (id: string | null) => wallets.find(w => w.id === id)?.name ?? "Main";
    const total = [...balances.values()].reduce((sum, value) => sum + value, 0);
    return (
        <section className="wallets panel" aria-label="Wallets">
            <div className="between">
                <h2>Wallets</h2>
                <div className="entry-actions">
                    {wallets.length > 0 && (
                        <button onClick={() => setEditor({ mode: "transfer" })}>Transfer</button>
                    )}
                    <button className="primary" onClick={() => setEditor({ mode: "wallet" })}>+ Wallet</button>
                </div>
            </div>
            <p className="small muted">All-time balance · {fmtCents(total)}</p>
            {pending && <p role="status" className="small">Custom wallets and their entries are saved on this device until wallet sync is enabled in Supabase.</p>}
            <div className="wallet-list">
                <div><span>Main</span><strong>{fmtCents(balances.get(null)!)}</strong></div>
                {wallets.map(wallet => (
                    <button key={wallet.id} onClick={() => setEditor({ mode: "wallet", wallet })}>
                        <span>{wallet.name} ↗</span><strong>{fmtCents(balances.get(wallet.id)!)}</strong>
                    </button>
                ))}
            </div>
            {transfers.length > 0 && (
                <details className="transfer-history">
                    <summary>Transfers ({transfers.length})</summary>
                    {transfers.map(row => (
                        <div key={row.id} className="between">
                            <span>{name(row.from_wallet_id)} → {name(row.to_wallet_id)}<br /><small>{row.transferred_on}</small></span>
                            <b>{fmtCents(row.amount_cents)}</b>
                            <button onClick={async () => {
                                if (!window.confirm("Delete this transfer and reverse both balance changes?")) return;
                                setError("");
                                try { await deleteTransfer(db, row.id); }
                                catch { setError("Could not delete the transfer. Please try again."); }
                            }}>Delete</button>
                        </div>
                    ))}
                    {error && <p role="alert" className="error">{error}</p>}
                </details>
            )}
            {editor && <WalletSheet editor={editor} wallets={wallets} close={() => setEditor(null)} />}
        </section>
    );
}
