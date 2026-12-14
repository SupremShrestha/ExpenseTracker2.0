import { useState, type PointerEvent } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import type { Wish } from "../../database/schema";
import { orderWishes, prices, productLink, readWishlist, removeWish } from "../../database/wishlist";
import { useDb } from "../../hooks/useDb";
import { useSave } from "../../hooks/useSave";
import { useWallets } from "../../hooks/useWallets";
import { useAmounts } from "../privacy/context";
import { alternateDate } from "../../utils/region";
import { toCents } from "../../domain/money";
import { WishEditor, WishSavings, PurchasePreview } from "./WishSheets";

type Editor = { mode: "add" } | { mode: "edit" | "money" | "buy"; id: string };
type Mode = "list" | "order" | "share";

function Photo({ item }: { item: Wish }) {
    return item.photo ? <img className="wish-photo" src={item.photo} alt="" /> :
        <span className="wish-photo" aria-hidden="true">{Array.from(item.name)[0].toUpperCase()}</span>;
}

function WishDetails({ item }: { item: Wish }) {
    const { fmtCents } = useAmounts();
    const history = prices(item);
    const url = productLink(item.link);
    return (
        <details className="wish-details">
            <summary>Details &amp; price history</summary>
            {item.note && <p>{item.note}</p>}
            {url && <a href={url} rel="noopener noreferrer" target="_blank">Open product ↗</a>}
            {history.reverse().map((p, i) => <div className="between" key={i}>
                <small>{new Date(p.at).toLocaleDateString()}</small><b>{fmtCents(p.cents)}</b>
            </div>)}
        </details>
    );
}

export default function Wishlist({ date }: { date: string }) {
    const { fmtCents } = useAmounts();
    const db = useDb();
    const list = useLiveQuery(() => readWishlist(db), [db]);
    const pending = useLiveQuery(async () => (await db.meta.get("wishlist-sync"))?.value === "unavailable", [db]);
    const wallets = useWallets();
    const [editor, setEditor] = useState<Editor | null>(null);
    const [mode, setMode] = useState<Mode>("list");
    const [selected, setSelected] = useState<string[]>([]);
    const [drop, setDrop] = useState<number | null>(null);
    const [notice, setNotice] = useState("");
    const [error, setError] = useState("");
    const { saving, submit } = useSave(setError);

    if (!list) return <p role="status">Loading wishlist…</p>;
    const items = list.filter(w => !w.payment).map(w => w.item);
    const archive = list.filter(w => w.payment).sort((a, b) => b.payment!.spent_on.localeCompare(a.payment!.spent_on));
    const total = items.reduce((sum, w) => sum + w.price_cents, 0);
    const saved = items.reduce((sum, w) => sum + w.saved_cents, 0);
    const remaining = items.reduce((sum, w) => sum + Math.max(0, w.price_cents - w.saved_cents), 0);
    const percent = total ? Math.floor(100 * (total - remaining) / total) : 0;
    const current = editor && editor.mode !== "add" ? items.find(w => w.id === editor.id) : undefined;
    const close = () => setEditor(null);
    const walletName = (id?: string | null) => wallets.find(w => w.id === id)?.name ?? "Main";

    function changeMode(next: Mode) {
        setNotice("");
        setSelected([]);
        setMode(next);
        setError("");
    }
    function move(from: number, to: number) {
        if (from === to || to < 0 || to >= items.length) return;
        const ids = items.map(w => w.id);
        ids.splice(to, 0, ...ids.splice(from, 1));
        submit(() => orderWishes(db, ids));
    }
    function drag(e: PointerEvent<HTMLButtonElement>) {
        if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
        const target = document.elementFromPoint(e.clientX, e.clientY)?.closest<HTMLElement>("[data-order]");
        setDrop(target ? Number(target.dataset.order) : null);
    }
    const shared = items.filter(item => selected.includes(item.id)).map(item =>
        [item.name + " · " + fmtCents(item.price_cents), productLink(item.link)].filter(Boolean).join("\n")
    ).join("\n\n");
    async function share() {
        try {
            if (navigator.share) await navigator.share({ title: "My wishlist", text: shared });
            else await navigator.clipboard.writeText(shared);
            changeMode("list");
            setNotice(typeof navigator.share === "function" ? "Wishlist shared." : "Copied to clipboard.");
        } catch (err) {
            if (!(err instanceof DOMException && err.name === "AbortError"))
                setError("Select and copy the text below to share it.");
        }
    }

    return (
        <section className="wishlist" aria-label="Wishlist">
            <div className="wish-heading between">
                <h2>Wishlist</h2>
                <button className="primary" onClick={() => { changeMode("list"); setEditor({ mode: "add" }); }}>+ Add item</button>
            </div>
            {pending && list.length > 0 && <p role="status" className="muted small">Wishlist changes stay on this device until the wishlist migration runs in Supabase.</p>}
            {items.length === 0 ? (
                <div className="wish-empty">
                    <svg width="48" height="58" viewBox="0 0 48 58" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                        <path d="M8 4h32v48L24 41 8 52Z" /><path d="M17 21h14m-7-7v14" />
                    </svg>
                    <h3>What are you saving for?</h3>
                    <p>Add a future purchase to track its price, set money aside and see how it fits your budget.</p>
                </div>
            ) : (
                <>
                    <div className="wish-summary">
                        <div><span>Left to save · {items.length} {items.length === 1 ? "item" : "items"}</span>
                            <strong>{fmtCents(remaining)}</strong></div>
                        <div className="wish-ring" style={{ background: `conic-gradient(white ${percent}%, #454545 0)` }}>
                            <b>{percent}%</b>
                        </div>
                        <div className="wish-totals"><span>Set aside <b>{fmtCents(saved)}</b></span>
                            <span>Estimated total <b>{fmtCents(total)}</b></span></div>
                    </div>
                    <div className="wish-tools">
                        {mode === "list" ? <>
                            {items.length > 1 && <button className="ghost" onClick={() => changeMode("order")}>Reorder</button>}
                            <button className="ghost" onClick={() => changeMode("share")}>Share</button>
                        </> : <>
                            <button className="ghost" onClick={() => changeMode("list")}>{mode === "order" ? "Done" : "Cancel"}</button>
                            {mode === "share" && <button disabled={!shared} onClick={share}>
                                {typeof navigator.share === "function" ? "Share" : "Copy"} selected ({selected.length})
                            </button>}
                        </>}
                    </div>
                    {mode === "share" && <small>Only item names, estimated prices and product links are included.</small>}
                </>
            )}
            {notice && <p role="status">{notice}</p>}
            {error && <p role="alert" className="error">{error}</p>}
            {mode === "share" && error && <textarea readOnly aria-label="Wishlist text" value={shared} />}
            <div className="wish-list">
                {items.map((w, index) => {
                    const left = Math.max(0, w.price_cents - w.saved_cents);
                    return (
                        <article key={w.id} aria-label={w.name} data-order={index} className={drop === index ? "drop" : ""}>
                            <div className="wish-top">
                                <Photo item={w} />
                                <div><small>{w.priority} · {walletName(w.wallet_id)}</small>
                                    <h3>{w.name}</h3>
                                    <b>{fmtCents(w.price_cents)}</b>
                                </div>
                                {mode === "list" && <button className="ghost" onClick={() => setEditor({ mode: "edit", id: w.id })}>Edit</button>}
                                {mode === "share" && <input type="checkbox" aria-label={"Select " + w.name}
                                    checked={selected.includes(w.id)} onChange={e => setSelected(e.target.checked
                                        ? [...selected, w.id] : selected.filter(id => id !== w.id))} />}
                                {mode === "order" && <div className="wish-order">
                                    <button disabled={saving || !index} aria-label={"Move " + w.name + " up"} onClick={() => move(index, index - 1)}>↑</button>
                                    <button disabled={saving || index === items.length - 1} aria-label={"Move " + w.name + " down"} onClick={() => move(index, index + 1)}>↓</button>
                                    <button className="grip" aria-label={"Drag " + w.name} onPointerDown={e => e.currentTarget.setPointerCapture(e.pointerId)}
                                        onPointerMove={drag} onPointerCancel={() => setDrop(null)} onPointerUp={() => {
                                            if (drop !== null) move(index, drop);
                                            setDrop(null);
                                        }}>⠿</button>
                                </div>}
                            </div>
                            {mode === "list" && <>
                                <progress aria-label={"Savings for " + w.name} value={Math.min(w.saved_cents, w.price_cents)} max={w.price_cents} />
                                <div className="between small"><span>{fmtCents(w.saved_cents)} saved</span>
                                    <b>{left ? fmtCents(left) + " left" : "Fully saved"}</b></div>
                                {w.target_on && <small>{[w.target_on < date ? "Target passed" : "Target", w.target_on, alternateDate(w.target_on)].filter(Boolean).join(" · ")}</small>}
                                <WishDetails item={w} />
                                <div className="wish-actions">
                                    <button onClick={() => setEditor({ mode: "money", id: w.id })}>Set aside</button>
                                    <button className="primary" onClick={() => setEditor({ mode: "buy", id: w.id })}>Review purchase</button>
                                </div>
                            </>}
                        </article>
                    );
                })}
            </div>
            {archive.length > 0 && <section className="card wish-archive" aria-label="Purchased">
                <h3>Purchased · {archive.length}</h3>
                <small>Edit the expense in Activity. Deleting it returns the item to your wishlist.</small>
                {archive.map(({ item, payment }) => payment && (
                    <div key={item.id} className="wish-record">
                        <div className="wish-top">
                            <Photo item={item} />
                            <div><b>{item.name}</b><small>{payment.spent_on} · {walletName(payment.wallet_id)}</small></div>
                            <div><b>{fmtCents(toCents(payment.amount))}</b><small>Est. {fmtCents(item.price_cents)}</small></div>
                        </div>
                        <WishDetails item={item} />
                        <button className="ghost" onClick={() => {
                            if (window.confirm("Remove from purchase history? The expense stays in Activity."))
                                submit(async () => { await removeWish(db, item.id); });
                        }}>Remove from history</button>
                    </div>
                ))}
            </section>}
            {editor?.mode === "add" && <WishEditor close={close} />}
            {current && editor?.mode === "edit" && <WishEditor item={current} close={close} />}
            {current && editor?.mode === "money" && <WishSavings item={current} close={close} />}
            {current && editor?.mode === "buy" && <PurchasePreview item={current} date={date} close={close}
                purchased={() => { close(); setNotice("Purchase recorded in Activity."); }} />}
        </section>
    );
}
