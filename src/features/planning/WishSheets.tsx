import { useEffect, useState } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import Sheet from "../../components/ui/Sheet";
import AmountInput from "../../components/ui/AmountInput";
import WalletSelect from "../wallets/WalletSelect";
import { useDb } from "../../hooks/useDb";
import { useSave } from "../../hooks/useSave";
import { useWallets } from "../../hooks/useWallets";
import { useCategories } from "../../hooks/useData";
import { useAmounts } from "../privacy/context";
import { alternateDate } from "../../utils/region";
import { fromCents, parseCents } from "../../domain/money";
import type { Wish } from "../../database/schema";
import { adjustWish, cooldownEnd, priorities, purchaseWish, removeWish, saveWish } from "../../database/wishlist";
import { forecast, readPurchasePlan } from "../../database/purchasePlan";

type Props = { item: Wish; close: () => void };

function useWishSave(close: () => void) {
    const [error, setError] = useState("");
    const { saving, submit } = useSave(setError);
    function commit(write: () => Promise<unknown>) {
        return submit(async () => {
            try {
                await write();
                close();
            } catch (e) {
                if (e instanceof Error && e.name === "Error") setError(e.message);
                else throw e;
            }
        });
    }
    return { error, setError, saving, commit };
}

// Store one small self-contained thumbnail for offline access and JSON backups.
async function thumbnail(file: File) {
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type) || file.size > 12 * 1024 * 1024)
        throw new Error("Unsupported photo");
    const image = await createImageBitmap(file);
    try {
        const canvas = document.createElement("canvas");
        const scale = Math.min(1, 224 / Math.max(image.width, image.height));
        canvas.width = Math.max(1, Math.round(image.width * scale));
        canvas.height = Math.max(1, Math.round(image.height * scale));
        const ctx = canvas.getContext("2d")!;
        ctx.fillStyle = "white";
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
        return canvas.toDataURL("image/jpeg", .77);
    } finally { image.close(); }
}

export function WishEditor({ item, close }: { item?: Wish; close: () => void }) {
    const db = useDb();
    const wallets = useWallets();
    const { error, setError, saving, commit } = useWishSave(close);
    const [name, setName] = useState(item?.name ?? "");
    const [price, setPrice] = useState(item ? String(fromCents(item.price_cents)) : "");
    const [saved, setSaved] = useState(item ? String(fromCents(item.saved_cents)) : "");
    const [priority, setPriority] = useState<Wish["priority"]>(item?.priority ?? "Want");
    const [date, setDate] = useState(item?.target_on ?? "");
    const [wallet, setWallet] = useState(item?.wallet_id ?? "");
    const [link, setLink] = useState(item?.link ?? "");
    const [note, setNote] = useState(item?.note ?? "");
    const [photo, setPhoto] = useState(item?.photo ?? "");
    const [working, setWorking] = useState(false);
    const [cooling, setCooling] = useState(item?.cooling ?? false);

    async function upload(file?: File) {
        if (!file) return;
        setWorking(true);
        setError("");
        try { setPhoto(await thumbnail(file)); }
        catch { setError("Choose a JPEG, PNG or WebP image up to 12 MB."); }
        finally { setWorking(false); }
    }

    return (
        <Sheet title={item ? "Edit wishlist item" : "New wishlist item"} saving={saving || working}
            error={error} onClose={close} saveLabel={item ? "Save changes" : "Add to wishlist"}
            className="wish-sheet" onSave={() => commit(() => saveWish(db, {
                name, price_cents: parseCents(price), saved_cents: parseCents(saved || "0"),
                priority, target_on: date || null, wallet_id: wallet || null, link: link.trim(), note: note.trim(), photo, cooling,
            }, item))}
            onDelete={item ? () => {
                if (window.confirm("Delete this item and release its savings allocation?"))
                    commit(() => removeWish(db, item.id));
            } : undefined}>
            <label>Item name<input autoFocus value={name} maxLength={100} placeholder="What are you saving for?"
                onChange={e => setName(e.target.value)} /></label>
            <div className="entry-fields">
                <label>Estimated price<input inputMode="decimal" value={price} placeholder="0.00" onChange={e => setPrice(e.target.value)} /></label>
                <label>Already saved<input inputMode="decimal" value={saved} placeholder="0.00" onChange={e => setSaved(e.target.value)} /></label>
            </div>
            <div className="entry-fields">
                <label>Priority<select value={priority} onChange={e => setPriority(e.target.value as Wish["priority"])}>
                    {priorities.map(p => <option key={p}>{p}</option>)}
                </select></label>
                <label>Target date<input type="date" value={date} onChange={e => setDate(e.target.value)} /></label>
            </div>
            {alternateDate(date) && <small>{alternateDate(date)}</small>}
            {wallets.length > 0 && <WalletSelect label="Preferred wallet" wallets={wallets} value={wallet} onChange={setWallet} />}
            <label>Product link<input type="url" placeholder="https://" maxLength={2048} value={link} onChange={e => setLink(e.target.value)} /></label>
            <label>Notes<textarea rows={2} value={note} maxLength={1000} onChange={e => setNote(e.target.value)} /></label>
            <div className="photo-picker">
                {photo && <img src={photo} alt="Item preview" />}
                <label className="photo-input">{photo ? "Change photo" : "+ Add photo"}
                    <input type="file" aria-label="Item photo" disabled={working} accept="image/jpeg,image/png,image/webp"
                        onChange={e => { upload(e.target.files?.[0]); e.target.value = ""; }} />
                </label>
                {photo && <button className="ghost" type="button" onClick={() => setPhoto("")}>Remove</button>}
            </div>
            <label className="check-line"><input type="checkbox" checked={cooling} onChange={e => setCooling(e.target.checked)} />
                Wait 48 hours from creation before buying</label>
            <small>Set aside money here or in Goals. Entering it in both counts it twice. Wallet balances change when you record the purchase.</small>
        </Sheet>
    );
}

export function WishSavings({ item, close }: Props) {
    const { fmtCents } = useAmounts();
    const db = useDb();
    const [amount, setAmount] = useState("");
    const { error, saving, commit } = useWishSave(close);
    const move = (sign: number) => commit(() => adjustWish(db, item.id, sign * parseCents(amount)));
    return (
        <Sheet title="Set aside money" saving={saving} error={error} onClose={close} saveLabel="Add" onSave={() => move(1)}
            secondaryAction={<button type="button" disabled={saving || !item.saved_cents} onClick={() => move(-1)}>Take out</button>}>
            <strong>{item.name}</strong>
            <small>{fmtCents(item.saved_cents)} saved of {fmtCents(item.price_cents)}</small>
            <AmountInput value={amount} onChange={setAmount} />
            <small>This updates the amount reserved for this item. Your wallet balance stays the same.</small>
        </Sheet>
    );
}

export function PurchasePreview({ item, date, close, purchased }: Props & { date: string; purchased: () => void }) {
    const { fmtCents } = useAmounts();
    const db = useDb();
    const wallets = useWallets();
    const categories = useCategories();
    const [text, setText] = useState(String(fromCents(item.price_cents)));
    const [wallet, setWallet] = useState(item.wallet_id ?? "");
    const [category, setCategory] = useState("");
    const { error, saving, commit } = useWishSave(purchased);
    const plan = useLiveQuery(() => readPurchasePlan(db, item.id, date), [db, item.id, date]);
    const price = parseCents(text);
    const valid = Number.isFinite(price) && price > 0;
    const end = cooldownEnd(item);
    const [waiting, setWaiting] = useState(() => end > Date.now());
    useEffect(() => {
        if (!waiting) return;
        const timer = window.setTimeout(() => setWaiting(false), end - Date.now());
        return () => window.clearTimeout(timer);
    }, [end, waiting]);
    const estimate = forecast(price, item.saved_cents, plan?.average ?? 0, date, item.target_on);
    const balance = plan?.balances.get(wallet || null) ?? 0;
    const left = plan ? plan.total - price - plan.reserved - plan.commitments : 0;

    return (
        <Sheet title="Purchase preview" className="wish-sheet" saving={saving || !plan || waiting || !valid} error={error}
            onClose={close} saveLabel="Record purchase" onSave={() => commit(() =>
                purchaseWish(db, item.id, price, wallet || null, category || null, date))}>
            <div className="between"><strong>{item.name}</strong><small>Saved {fmtCents(item.saved_cents)}</small></div>
            <label>Actual price<input value={text} inputMode="decimal" onChange={e => setText(e.target.value)} /></label>
            <div className="entry-fields">
                <WalletSelect wallets={wallets} value={wallet} onChange={setWallet} />
                <label><span className="eyebrow">Category</span>
                    <select value={category} onChange={e => setCategory(e.target.value)}>
                        <option value="">Uncategorized</option>
                        {categories.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
                    </select>
                </label>
            </div>
            {!valid ? <small>Enter a positive price to preview this purchase.</small> : !plan ? <p role="status">Calculating…</p> : (
                <>
                    <div className="purchase-math">
                        <div><span>Selected wallet now</span><b>{fmtCents(balance)}</b></div>
                        <div><span>Wallet after purchase</span><b>{fmtCents(balance - price)}</b></div>
                        <div><span>All wallets after purchase</span><b>{fmtCents(plan.total - price)}</b></div>
                        <div><span>Bills · next 30 days</span><b>{fmtCents(plan.commitments)}</b></div>
                        <div><span>Goals &amp; other items</span><b>{fmtCents(plan.reserved)}</b></div>
                        <div><span>Left after commitments</span><b>{fmtCents(left)}</b></div>
                    </div>
                    {(balance < price || left < 0) && <strong className="danger small">
                        {balance < price ? "This wallet would go negative." : "This purchase would use money reserved for other plans or bills."}
                    </strong>}
                    <small>Counts expenses, subscriptions, debt repayments and recurring bills separately through {plan.end}. Excludes future income.</small>
                    <div className="saving-pace">
                        <b>{estimate.months === 0 ? "Fully saved" : fmtCents(estimate.remaining) + " left to save"}</b>
                        {estimate.remaining > 0 && <small>{estimate.months === null
                            ? "No positive savings average for the last three full months."
                            : "About " + estimate.months + (estimate.months === 1 ? " month" : " months") +
                                " at " + fmtCents(plan.average) + "/month, your average across the last three full months."}</small>}
                        {estimate.required !== null && <small>{estimate.required === estimate.remaining
                            ? "Set aside " + fmtCents(estimate.required) + " by " + item.target_on + "."
                            : "Set aside " + fmtCents(estimate.required) + " each month starting today to reach " + item.target_on + "."}</small>}
                    </div>
                </>
            )}
            <small>{waiting ? "Waiting period ends " + new Date(end).toLocaleString() :
                "Recording adds one expense dated " + date + " and moves the item to Purchased."}</small>
        </Sheet>
    );
}
