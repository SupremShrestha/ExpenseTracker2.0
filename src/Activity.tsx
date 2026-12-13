import { LIST_LIMIT, selectActivity } from "./expenses";
import { parseAmount } from "./validation";
import { useDeferredValue, useMemo, useState } from "react";
import { type Expense } from "./db";
import { useCategoryLookup, useExpenses } from "./useData";
import { fmt } from "./format";
import MonthNav from "./MonthNav";
import TransactionList from "./TransactionList";

type Props = {
    month: string;
    setMonth: (m: string) => void;
    onEdit: (e: Expense) => void;
};

export default function Activity({ month, setMonth, onEdit }: Props) {
    const lookup = useCategoryLookup();
    const { categories, catName } = lookup;
    const [search, setSearch] = useState("");
    const [filtersOpen, setFiltersOpen] = useState(false);
    const [filterCat, setFilterCat] = useState(""); // '' = all, 'none' = uncategorized, else id
    const [minAmt, setMinAmt] = useState("");
    const [maxAmt, setMaxAmt] = useState("");
    const [allMonths, setAllMonths] = useState(false);

    const rows = useExpenses(allMonths ? null : month);
    const q = useDeferredValue(search);
    const min = parseAmount(minAmt);
    const max = parseAmount(maxAmt);
    const invalidAmount =
        (!!minAmt && !Number.isFinite(min)) || (!!maxAmt && !Number.isFinite(max));
    const filtersActive =
        !!search.trim() || !!filterCat || !!minAmt || !!maxAmt;

    const { shown, count, total } = useMemo(
        () => selectActivity(rows ?? [], catName, { search: q, category: filterCat, min, max }),
        [rows, catName, q, filterCat, min, max],
    );

    function clearFilters() {
        setSearch("");
        setFilterCat("");
        setMinAmt("");
        setMaxAmt("");
    }

    return (
        <>
            {allMonths ? (
                <div className="monthnav">
                    <span className="label">All months</span>
                </div>
            ) : (
                <MonthNav month={month} onChange={setMonth} />
            )}

            <div className="searchbar">
                <input
                    type="search"
                    placeholder="Search notes or categories"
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
                    {filtersActive && (
                        <button onClick={clearFilters}>Clear filters</button>
                    )}
                </div>
            )}

            {!rows ? (
                <p role="status" className="muted center">Loading expenses…</p>
            ) : (
                <div aria-busy={search !== q}>
                    <p className="muted small" style={{ margin: "10px 4px 0" }}>
                        {count} expense{count === 1 ? "" : "s"} · {fmt(total)}
                    </p>
                    {count === 0 && (
                        <p className="muted center" style={{ marginTop: 24 }}>
                            {filtersActive ? "No matches." : "No expenses to show."}
                        </p>
                    )}
                    <TransactionList lookup={lookup} expenses={shown} onSelect={onEdit} />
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
