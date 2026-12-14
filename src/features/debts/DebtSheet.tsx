import { useState } from "react";
import Sheet from "../../components/ui/Sheet";
import WalletSelect from "../wallets/WalletSelect";
import { useWallets } from "../../hooks/useWallets";
import { useCategories } from "../../hooks/useData";
import { useDb } from "../../hooks/useDb";
import { useSave } from "../../hooks/useSave";
import { fmtCents } from "../../utils/format";
import { alternateDate } from "../../utils/region";
import { fromCents, parseCents } from "../../domain/money";
import { equalShares, otherShares, ownShare, saveDebt, settleDebt, type Debt } from "../../database/debts";

export type Editor =
    | { mode: "loan" | "split"; debt?: Debt }
    | { mode: "settle"; debt: Debt; person: string };

type Props = { editor: Editor; today: string; close: (saved?: boolean) => void };
const units = (cents: number) => String(fromCents(cents));

export default function DebtSheet({ editor, today, close }: Props) {
    const db = useDb();
    const wallets = useWallets();
    const categories = useCategories();
    const payment = editor.mode === "settle";
    const split = editor.mode === "split";
    const entry = editor.debt?.entry;
    const account = payment ? editor.debt.accounts.find(p => p.name === editor.person)! : null;
    const [lent, setLent] = useState(entry?.kind !== "borrowed");
    const [person, setPerson] = useState(entry?.person ?? "");
    const [amount, setAmount] = useState(account ? units(account.remaining) : entry ? units(entry.amount_cents) : "");
    const [date, setDate] = useState(payment ? today : entry?.recorded_on ?? today);
    const [due, setDue] = useState(entry?.due_on ?? "");
    const [wallet, setWallet] = useState(entry?.wallet_id ?? "");
    const [category, setCategory] = useState(categories.some(c => c.id === entry?.category_id) ? entry!.category_id! : "");
    const [note, setNote] = useState(entry?.note ?? "");
    const [parts, setParts] = useState(() => split && entry
        ? otherShares(entry).map(p => ({ name: p.name, value: units(p.cents) })) : [{ name: "", value: "" }]);
    const [payer, setPayer] = useState(() => parts.findIndex(p => p.name && p.name === entry?.person));
    const [custom, setCustom] = useState(!!entry);
    const [error, setError] = useState("");
    const { submit, saving } = useSave(setError);
    const total = parseCents(amount);
    const names = parts.map(p => p.name.trim());
    const shares = custom ? parts.map((p, i) => ({ name: names[i], cents: parseCents(p.value) }))
        : equalShares(total, names);
    const mine = ownShare(total, shares);
    const title = payment ? editor.debt.owedToMe ? "Record receipt" : "Record repayment"
        : split ? entry ? "Edit split bill" : "Split bill" : entry ? "Edit loan" : "New loan";
    const otherPaid = split && payer >= 0;

    async function save() {
        try {
            if (payment) {
                await settleDebt(db, editor.debt.entry.id, editor.person, total, date, wallet || null);
            } else {
                await saveDebt(db, {
                    kind: split ? "split" : lent ? "lent" : "borrowed",
                    person: split ? otherPaid ? names[payer] : "" : person.trim(),
                    amount_cents: total, recorded_on: date, due_on: due || null, note: note.trim(),
                    wallet_id: otherPaid ? null : wallet || null, category_id: split ? category || null : null,
                    shares: split ? JSON.stringify(shares) : "[]", parent_id: null,
                }, entry?.id);
            }
            close(true);
        } catch (e) {
            if (e instanceof Error && e.name === "Error") setError(e.message);
            else throw e;
        }
    }

    function changePart(i: number, field: "name" | "value", value: string) {
        setParts(parts.map((p, n) => n === i ? { ...p, [field]: value } : p));
    }

    return (
        <Sheet className="debt-sheet" title={title} saving={saving} error={error} onClose={() => close()}
            saveLabel={payment ? "Save payment" : entry ? "Save changes" : split ? "Save split" : "Save loan"}
            onSave={() => submit(save)}>
            {payment && account && <div className="between">
                <b>{editor.person}</b><small>{fmtCents(account.remaining)} outstanding</small>
            </div>}
            {editor.mode === "loan" && <>
                <div className="debt-switch">
                    <button type="button" aria-pressed={lent} onClick={() => setLent(true)}>I lent</button>
                    <button type="button" aria-pressed={!lent} onClick={() => setLent(false)}>I borrowed</button>
                </div>
                <label>{lent ? "Lent to" : "Borrowed from"}
                    <input placeholder="Name" value={person} maxLength={80} onChange={e => setPerson(e.target.value)} />
                </label>
            </>}
            {!payment && <label>{split ? "Bill name" : "Note (optional)"}
                <input value={note} maxLength={300} placeholder={split ? "Dinner, groceries, trip…" : "What was this for?"}
                    onChange={e => setNote(e.target.value)} />
            </label>}
            <div className="entry-fields">
                <label>{split ? "Total bill" : "Amount"}
                    <input inputMode="decimal" placeholder="0.00" value={amount} onChange={e => setAmount(e.target.value)} />
                </label>
                <label>Date<input type="date" min={payment ? entry?.recorded_on : undefined} max={today}
                    value={date} onChange={e => setDate(e.target.value)} /></label>
            </div>
            {split && <>
                <div className="debt-switch">
                    <button type="button" aria-pressed={!custom} onClick={() => setCustom(false)}>Equal split</button>
                    <button type="button" aria-pressed={custom} onClick={() => {
                        if (!custom) setParts(parts.map((p, i) => ({ ...p, value: shares[i].cents > 0 ? units(shares[i].cents) : "" })));
                        setCustom(true);
                    }}>Custom amounts</button>
                </div>
                <small>{custom ? "Enter each friend’s share. The rest is yours." : "Split equally with you. Extra cents go to you first, then down the list."}</small>
                {parts.map((part, i) => (
                    <div className="split-part" key={i}>
                        <input aria-label={"Friend " + (i + 1)} placeholder="Friend’s name" maxLength={80}
                            value={part.name} onChange={e => changePart(i, "name", e.target.value)} />
                        {custom ? <input aria-label={"Share " + (i + 1)} inputMode="decimal" placeholder="0.00"
                            value={part.value} onChange={e => changePart(i, "value", e.target.value)} />
                            : <span>{total > 0 ? fmtCents(shares[i].cents) : "—"}</span>}
                        {parts.length > 1 && <button type="button" aria-label={"Remove friend " + (i + 1)}
                            onClick={() => {
                                setParts(parts.filter((_, n) => n !== i));
                                if (payer >= i) setPayer(payer === i ? -1 : payer - 1);
                            }}>×</button>}
                    </div>
                ))}
                <div className="between">
                    <button type="button" className="link" disabled={parts.length >= 30}
                        onClick={() => setParts([...parts, { name: "", value: "" }])}>+ Add friend</button>
                    <b>Your share {Number.isFinite(mine) ? fmtCents(mine) : "—"}</b>
                </div>
                <div className="entry-fields">
                    <label>Paid by<select value={payer} onChange={e => setPayer(Number(e.target.value))}>
                        <option value={-1}>Me</option>
                        {names.map((name, i) => <option key={i} value={i}>{name || "Friend " + (i + 1)}</option>)}
                    </select></label>
                    <label>Category<select value={category} onChange={e => setCategory(e.target.value)}>
                        <option value="">Uncategorized</option>
                        {categories.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
                    </select></label>
                </div>
            </>}
            {!otherPaid && <WalletSelect wallets={wallets} value={wallet} onChange={setWallet} />}
            {!payment && <label>Due date (optional)<input type="date" value={due} min={date} onChange={e => setDue(e.target.value)} />
                {alternateDate(due) && <small>{alternateDate(due)}</small>}
            </label>}
            <small>{payment ? "This updates the wallet and outstanding balance only." :
                otherPaid ? "Only your share is tracked as spending and owed to the payer. Your wallet changes when you repay." :
                split ? "The full bill leaves your wallet. Only your share counts as spending." :
                lent ? "The loan leaves your wallet without adding spending." : "The loan enters your wallet without adding income."}</small>
        </Sheet>
    );
}
