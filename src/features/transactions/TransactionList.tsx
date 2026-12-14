import { useWallets } from "../../hooks/useWallets";
import { memo } from "react";
import type { Transaction } from "../../domain/transactions";
import type { useCategoryLookup } from "../../hooks/useData";
import { useAmounts } from "../privacy/context";
import { createDayLabel } from "../../utils/format";
import TransactionRow from "./TransactionRow";
import type { TransactionActions } from "./TransactionSheet";

type Props = {
    compact?: boolean;
    receipts?: Set<string>;
    dailyNet?: Map<string, number>;
    lookup: ReturnType<typeof useCategoryLookup>;
    rows: Transaction[];
    actions: TransactionActions;
};

function TransactionList({ rows, actions, lookup, compact, dailyNet, receipts }: Props) {
    const { signedAmount } = useAmounts();
    const wallets = useWallets();
    const names = new Map(wallets.map(w => [w.id, w.name]));
    const dayLabel = createDayLabel();
    const groups = new Map<string, Transaction[]>();
    for (const row of rows) {
        const group = groups.get(row.date);
        if (group) group.push(row);
        else groups.set(row.date, [row]);
    }

    return [...groups].map(([date, entries]) => (
        <div className="daygroup" key={date}>
            {dailyNet && (
                <div className="dayhead">
                    <span>{dayLabel(date)}</span>
                    <span>{signedAmount(dailyNet.get(date) ?? 0)}</span>
                </div>
            )}
            <div className="rows">
                {entries.map(row => {
                    const label = row.kind === "income" ? "Income" : lookup.catName(row.categoryId);
                    const wallet = row.paidBy ? "Paid by " + row.paidBy : wallets.length ? names.get(row.walletId ?? "") ?? "Main" : "";
                    const receipt = row.kind === "expense" && receipts?.has(row.id);
                    const detail = [receipt && "Receipt", row.splitId && "Your share", row.note && label,
                        wallet, compact && dayLabel(row.date)].filter(Boolean).join(" · ");
                    return (
                        <TransactionRow key={`${row.kind}-${row.id}`} row={row}
                            label={label} detail={detail} actions={actions} />
                    );
                })}
            </div>
        </div>
    ));
}

export default memo(TransactionList);
