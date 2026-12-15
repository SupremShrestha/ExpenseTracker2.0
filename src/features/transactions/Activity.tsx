import History from "./History";
import type { TransactionActions } from "../transactions/TransactionSheet";
import WalletSelect from "../wallets/WalletSelect";
import { useWallets } from "../../hooks/useWallets";
import { LIST_LIMIT, selectActivity } from "./selectActivity";
import { parseCents } from "../../domain/money";
import { useDeferredValue, useMemo, useState } from "react";
import type { TransactionKind } from "../../domain/transactions";
import { useCategoryLookup, useReceiptIds, useTransactions } from "../../hooks/useData";
import { useAmounts } from "../privacy/context";
import MonthNav from "../../components/ui/MonthNav";
import TransactionList from "./TransactionList";

type Props = {
    month: string;
    setMonth: (m: string) => void;
    actions: TransactionActions;
    onAdd: (kind: TransactionKind, walletId: string) => void;
};

export default function Activity({ month, setMonth, actions, onAdd }: Props) {
    const { fmtCents, signedAmount } = useAmounts();
    const [view, setView] = useState<"Transactions" | "History" | "Recycle bin">("Transactions");
    const wallets = useWallets();
    const [wallet, setWallet] = useState("all");
    const lookup = useCategoryLookup();
    const { categories, catName } = lookup;
    const [kind, setKind] = useState<"all" | TransactionKind>("all");
    const [search, setSearch] = useState("");
    const [filtersOpen, setFiltersOpen] = useState(false);
    const [filterCat, setFilterCat] = useState(""); // '' = all, 'none' = uncategorized, else id
    const [minAmt, setMinAmt] = useState("");
    const [maxAmt, setMaxAmt] = useState("");
    const [withReceipt, setWithReceipt] = useState(false);
    const [allMonths, setAllMonths] = useState(false);

    const receipts = useReceiptIds();
    const rows = useTransactions(allMonths ? null : month);
    const q = useDeferredValue(search);
    const min = parseCents(minAmt);
    const max = parseCents(maxAmt);
    const invalidAmount =
        (!!minAmt && !Number.isFinite(min)) || (!!maxAmt && !Number.isFinite(max));
    const filtersActive =
        withReceipt || wallet !== "all" || kind !== "all" || !!search.trim() || !!filterCat || !!minAmt || !!maxAmt;

    const { shown, count, incomeCents, spentCents, netCents, dailyNet } = useMemo(
        () => selectActivity(withReceipt
            ? (rows ?? []).filter(r => r.kind === "expense" && receipts?.has(r.id))
            : rows ?? [], catName, {
            kind, wallet, search: q, category: filterCat, minCents: min, maxCents: max,
        }),
        [rows, catName, kind, wallet, q, filterCat, min, max, withReceipt, receipts],
    );

    function clearFilters() {
        setWithReceipt(false);
        setWallet("all");
        setKind("all");
        setSearch("");
        setFilterCat("");
        setMinAmt("");
        setMaxAmt("");
    }

    const defaultWallet = wallets.some(w => w.id === wallet) ? wallet : "";
    const header = (
        <>
            <div className="page-heading">
                <h1>Activity</h1>
                <div className="entry-actions">
                    <button className="new-entry" aria-label="Add income" onClick={() => onAdd("income", defaultWallet)}>
                        <span aria-hidden="true">+</span> Income
                    </button>
                    <button className="primary new-entry" aria-label="Add expense" onClick={() => onAdd("expense", defaultWallet)}>
                        <span aria-hidden="true">+</span> Expense
                    </button>
                </div>
            </div>
            <div className="history-tabs" role="group" aria-label="Activity view">
                {(["Transactions", "History", "Recycle bin"] as const).map(tab =>
                    <button key={tab} aria-pressed={view === tab} onClick={() => setView(tab)}>{tab}</button>)}
            </div>
        </>
    );

    if (view !== "Transactions") {
        return <>{header}<History key={view} bin={view === "Recycle bin"} /></>;
    }

    return (
        <>
            {header}
            {allMonths ? (
                <div className="monthnav">
                    <span className="label">All months</span>
                </div>
            ) : (
                <MonthNav month={month} onChange={setMonth} />
            )}

            {(wallets.length > 0 || wallet !== "all") && (
                <WalletSelect allowAll label="Filter by wallet" value={wallet} onChange={setWallet} wallets={wallets} />
            )}
            <div className="activity-kinds" role="group" aria-label="Transaction type">
                {(["all", "expense", "income"] as const).map(value => (
                    <button key={value} aria-pressed={kind === value} onClick={() => {
                        setKind(value);
                        if (value === "income") { setFilterCat(""); setWithReceipt(false); }
                    }}>
                        {{ all: "All", expense: "Expenses", income: "Income" }[value]}
                    </button>
                ))}
            </div>
            {rows && (
                <div className="activity-totals" aria-label="Matching totals" role="group">
                    <div><span>Income</span><strong>{fmtCents(incomeCents)}</strong></div>
                    <div><span>Spent</span><strong>{fmtCents(spentCents)}</strong></div>
                    <div><span>Net</span><strong>{signedAmount(netCents)}</strong></div>
                </div>
            )}
            <div className="searchbar">
                <input
                    type="search"
                    aria-label="Search activity"
                    placeholder="Search notes, sources or categories"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                />
                <button
                    aria-expanded={filtersOpen}
                    className={
                        filtersOpen || filtersActive || allMonths
                            ? "active"
                            : ""
                    }
                    onClick={() => setFiltersOpen(!filtersOpen)}
                >
                    Filters
                </button>
            </div>

            {filtersOpen && (
                <div className="card filters">
                    <div className="frow">
                        <select
                            disabled={kind === "income"}
                            aria-label="Filter by category"
                            value={filterCat}
                            onChange={(e) => setFilterCat(e.target.value)}
                            style={{ flex: 1 }}
                        >
                            <option value="">All categories</option>
                            <option value="none">Uncategorized</option>
                            {categories.map((c) => (
                                <option key={c.id} value={c.id}>
                                    {c.name}
                                </option>
                            ))}
                        </select>
                    </div>
                    <div className="frow">
                        <input
                            inputMode="decimal"
                            placeholder="Min amount"
                            value={minAmt}
                            style={{ flex: 1 }}
                            onChange={(e) => setMinAmt(e.target.value)}
                        />
                        <input
                            inputMode="decimal"
                            placeholder="Max amount"
                            value={maxAmt}
                            style={{ flex: 1 }}
                            onChange={(e) => setMaxAmt(e.target.value)}
                        />
                    </div>
                    {invalidAmount && (
                        <small className="error">Invalid amount filters are ignored.</small>
                    )}
                    <label className="check-line">
                        <input type="checkbox" disabled={kind === "income"} checked={withReceipt}
                            onChange={e => setWithReceipt(e.target.checked)} />
                        Only expenses with receipts
                    </label>
                    <label
                        style={{
                            display: "flex",
                            gap: 8,
                            alignItems: "center",
                        }}
                    >
                        <input
                            type="checkbox"
                            checked={allMonths}
                            onChange={(e) => setAllMonths(e.target.checked)}
                        />
                        Search all months
                    </label>
                </div>
            )}

            {!rows ? (
                <p role="status" className="muted center">Loading transactions…</p>
            ) : (
                <div aria-busy={search !== q}>
                    <div className="between result-count">
                        <span role="status">{count} transaction{count === 1 ? "" : "s"}</span>
                        {filtersActive && <button className="link" onClick={clearFilters}>Clear filters</button>}
                    </div>
                    {count === 0 && (
                        <p className="muted center" style={{ marginTop: 24 }}>
                            {filtersActive ? "No matches." : "No transactions to show."}
                        </p>
                    )}
                    <TransactionList receipts={receipts} lookup={lookup} dailyNet={dailyNet} rows={shown} actions={actions} />
                    {count > LIST_LIMIT && (
                        <p className="muted small center">
                            Showing the newest {LIST_LIMIT} of {count}. Narrow
                            the search to see the rest.
                        </p>
                    )}
                </div>
            )}
        </>
    );
}
