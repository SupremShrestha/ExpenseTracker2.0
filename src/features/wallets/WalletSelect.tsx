import type { Wallet } from "../../database/schema";

type Props = {
    wallets: Wallet[];
    value: string;
    onChange: (value: string) => void;
    label?: string;
    allowAll?: boolean;
};

export default function WalletSelect({ wallets, value, onChange, label = "Wallet", allowAll }: Props) {
    return (
        <label className="wallet-select">
            <span className="eyebrow">{label}</span>
            <select value={value} onChange={event => onChange(event.target.value)}>
                {allowAll && <option value="all">All wallets</option>}
                <option value="">Main</option>
                {wallets.map(wallet => <option key={wallet.id} value={wallet.id}>{wallet.name}</option>)}
            </select>
        </label>
    );
}
