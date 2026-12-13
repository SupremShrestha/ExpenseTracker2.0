import type { Ref } from "react";

type Props = {
    id?: string;
    ref?: Ref<HTMLInputElement>;
    keypad?: boolean;
    value: string;
    onChange: (value: string) => void;
};

export default function AmountInput({ id, value, onChange, ref, keypad }: Props) {
    return (
        <input
            id={id}
            ref={ref}
            className="amount-input"
            aria-label="Amount"
            inputMode={keypad ? "none" : "decimal"}
            placeholder="0.00"
            autoFocus
            value={value}
            onChange={event => onChange(event.target.value)}
        />
    );
}
