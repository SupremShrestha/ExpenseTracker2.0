import History from "./History";
import { useLiveQuery } from "dexie-react-hooks";
import ReceiptPanel from "../receipts/ReceiptPanel";
import type { ReceiptFields } from "../receipts/parseReceipt";
import { useRef, useState } from "react";
import AmountInput from "../../components/ui/AmountInput";
import Sheet from "../../components/ui/Sheet";
import { saveTransaction } from "../../database/writes";
import { fromCents, parseCents } from "../../domain/money";
import type { Transaction, TransactionKind } from "../../domain/transactions";
import { useCategories } from "../../hooks/useData";
import { useDb } from "../../hooks/useDb";
import { useSave } from "../../hooks/useSave";
import { useWallets } from "../../hooks/useWallets";
import { alternateDate } from "../../utils/region";
import { today } from "../../utils/dates";
import { fmtCents } from "../../utils/format";
import { isDate } from "../../utils/validation";
import WalletSelect from "../wallets/WalletSelect";
import AmountKeypad from "./AmountKeypad";
import CategoryPicker from "./CategoryPicker";
import { parseEntry, suggestCategory } from "./entry";

export type Editor =
    | { editing: Transaction }
    | { editing: null; kind: TransactionKind; walletId?: string; copy?: Transaction };

export type TransactionActions = {
    edit: (entry: Transaction) => void;
    duplicate: (entry: Transaction) => void;
    remove: (entry: Transaction) => Promise<void>;
};

type Props = { editor: Editor; onClose: () => void; actions: TransactionActions };

export default function TransactionSheet({ editor, onClose, actions }: Props) {
    const db = useDb();
    const wallets = useWallets();
    const categories = useCategories();
    const { editing } = editor;
    const original = "kind" in editor ? editor.copy : editor.editing;
    const kind = "kind" in editor ? editor.kind : editor.editing.kind;
    const income = kind === "income";
    const expenseId = editing?.kind === "expense" ? editing.id : undefined;
    const stored = useLiveQuery(async () => expenseId ? (await db.receipts.get(expenseId))?.photo : null, [db, expenseId]);
    const [receipt, setReceipt] = useState<string | null>();
    const [historyOpen, setHistoryOpen] = useState(false);
    const [receiptOpen, setReceiptOpen] = useState(false);
    const [busy, setBusy] = useState(false);
    const photo = receipt === undefined ? stored || null : receipt;
    const [amount, setAmount] = useState(original ? String(fromCents(original.amountCents)) : "");
    const [note, setNote] = useState(original?.note ?? "");
    const [date, setDate] = useState(editing?.date ?? today());
    const [wallet, setWallet] = useState(original?.walletId ?? ("kind" in editor ? editor.walletId : "") ?? "");
    const [chosen, setChosen] = useState<string | undefined>(original ? original.categoryId ?? "" : undefined);
    const [quickText, setQuickText] = useState<string | null>(null);
    const [keypad, setKeypad] = useState(() => matchMedia("(pointer: coarse) and (max-width: 840px)").matches);
    const field = useRef<HTMLInputElement>(null);
    const [error, setError] = useState("");
    const { saving, submit } = useSave(setError);

    const quick = quickText === null ? null : parseEntry(quickText);
    const entryNote = quick?.note ?? note.trim();
    const categoryId = chosen ?? (income ? "" : suggestCategory(entryNote, categories));
    const title = editing ? "Edit" : original ? "Duplicate" : "Add";

    function changeMode() {
        setError("");
        if (quick) {
            // Keep a description typed before its amount when switching modes.
            const startsWithText = /^[^0-9.,]/.test(quick.amount);
            setAmount(startsWithText ? "" : quick.amount);
            setNote(startsWithText ? quickText!.trim() : quick.note);
            setQuickText(null);
        } else {
            setQuickText([amount, note].filter(Boolean).join(" "));
        }
    }

    function applyScan(fields: ReceiptFields) {
        if (quick) changeMode();
        if (fields.cents) setAmount(String(fromCents(fields.cents)));
        if (fields.merchant) setNote(fields.merchant);
        if (fields.date) setDate(fields.date);
        setReceiptOpen(false);
        setError("");
    }

    async function save() {
        const amountCents = quick?.cents ?? parseCents(amount);
        if (!Number.isFinite(amountCents) || amountCents <= 0)
            return setError(quick ? "Start with an amount, for example 250 coffee." : "Enter a valid amount of at least 0.01.");
        if (!isDate(date)) return setError("Pick a date.");

        await saveTransaction(db, {
            walletId: wallet || null, id: editing?.id, kind, amountCents, date,
            note: entryNote, categoryId: categoryId || null, receipt,
        });
        onClose();
    }

    async function remove() {
        if (!editing || !window.confirm(income ? "Delete this income entry?" : "Delete this expense?")) return;
        await actions.remove(editing);
        onClose();
    }

    return (
        <Sheet
            className="entry-sheet"
            title={`${title} ${kind}`}
            error={error}
            saving={saving || busy}
            onClose={onClose}
            onSave={() => submit(save)}
            onDelete={editing ? () => submit(remove) : undefined}
            saveLabel={editing ? "Save changes" : income ? "Add" : "Add expense"}
        >
            <div className="entry-modes between">
                <label className="eyebrow" htmlFor="entry-amount">{quick ? "Quick entry" : "Amount"}</label>
                {!income && (
                    <button type="button" className="link receipt-toggle" disabled={saving || busy}
                        aria-expanded={receiptOpen} onClick={() => setReceiptOpen(!receiptOpen)}>
                        <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" fill="none"
                            stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round">
                            <path d="M5 3h14v18l-3.5-2-3.5 2-3.5-2L5 21zM8 8h8M8 12h6" />
                        </svg>
                        {receiptOpen ? "Hide receipt" : photo ? "View receipt" : "Receipt"}
                    </button>
                )}
                {editing ? (
                    <button type="button" className="link" disabled={saving}
                        onClick={() => actions.duplicate(editing)}>Duplicate</button>
                ) : (
                    <button type="button" className="link" onClick={changeMode}>{quick ? "Use form" : "Quick entry"}</button>
                )}
            </div>
            {receiptOpen && <ReceiptPanel photo={photo} change={setReceipt} setBusy={setBusy} apply={applyScan} />}
            {quick ? (
                <>
                    <input id="entry-amount" autoFocus value={quickText ?? ""}
                        placeholder={income ? "5000 salary" : "250 coffee"}
                        onChange={event => { setQuickText(event.target.value); setError(""); }} />
                    <small className="entry-preview" aria-live="polite">
                        {Number.isFinite(quick.cents)
                            ? [fmtCents(quick.cents), quick.note].filter(Boolean).join(" · ")
                            : "Enter the amount first, then a description."}
                    </small>
                </>
            ) : (
                <div className="amount-field">
                    <AmountInput id="entry-amount" ref={field} keypad={keypad && !receiptOpen} value={amount}
                        onChange={value => { setAmount(value); setError(""); }} />
                    {amount && <button className="ghost" type="button" aria-label="Clear"
                        onClick={() => { setAmount(""); setError(""); field.current?.focus(); }}>×</button>}
                    <button type="button" className="ghost" disabled={busy} aria-label={keypad && !receiptOpen ? "Use keyboard" : "Show keypad"}
                        aria-pressed={keypad && !receiptOpen} onClick={() => {
                            field.current?.blur();
                            setKeypad(receiptOpen || !keypad);
                            setReceiptOpen(false);
                            requestAnimationFrame(() => field.current?.focus());
                        }}>
                        <svg viewBox="0 0 24 24" width="21" height="21" aria-hidden="true" fill="currentColor">
                            {[5, 12, 19].flatMap(x => [5, 12, 19].map(y => (
                                <circle key={x * 100 + y} cx={x} cy={y} r="1.9" />
                            )))}
                        </svg>
                    </button>
                </div>
            )}
            {!income && (
                <CategoryPicker categoryId={categoryId} setCategoryId={setChosen} saving={saving} submit={submit} />
            )}
            {!quick && (
                <input aria-label={income ? "Source" : "Note"} id="entry-note"
                    placeholder={income ? "Source (e.g. Salary, Freelance)" : "Note (optional)"}
                    value={note} onChange={event => setNote(event.target.value)} />
            )}
            <div className="entry-fields">
                {wallets.length > 0 && <WalletSelect wallets={wallets} value={wallet} onChange={setWallet} />}
                <label className="wallet-select">
                    <span className="eyebrow">{income ? "Date received" : "Date"}</span>
                    <input type="date" value={date} onChange={event => setDate(event.target.value)} />
                    {alternateDate(date) && <small>{alternateDate(date)}</small>}
                </label>
            </div>
            {editing && <button type="button" className="link entry-history" disabled={busy || saving}
                aria-expanded={historyOpen} onClick={() => setHistoryOpen(!historyOpen)}>
                {historyOpen ? "Hide edit history" : "View edit history"}
            </button>}
            {editing && historyOpen && <History entry={editing} onRestored={onClose} />}
            {!quick && keypad && !receiptOpen && (
                <AmountKeypad input={field} value={amount} onChange={value => { setAmount(value); setError(""); }} />
            )}
        </Sheet>
    );
}
