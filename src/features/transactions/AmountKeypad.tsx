import { keypadInput } from "./entry";
import type { RefObject } from "react";

type Props = {
    input: RefObject<HTMLInputElement | null>;
    value: string;
    onChange: (value: string) => void;
};

export default function AmountKeypad({ input, value, onChange }: Props) {
    function press(key: string) {
        const field = input.current;
        if (!field) return;
        const result = keypadInput(value, key, field.selectionStart ?? value.length, field.selectionEnd ?? value.length);
        if (!result) return;
        onChange(result.value);
        field.focus({ preventScroll: true });
        requestAnimationFrame(() => field.setSelectionRange(result.caret, result.caret));
        navigator.vibrate?.(6);
    }

    return (
        <div role="group" aria-label="Number pad" className="amount-pad">
            {["1","2","3","4","5","6","7","8","9",".","0","erase"].map(key => (
                <button key={key} type="button" tabIndex={-1}
                    aria-label={key === "erase" ? "Backspace" : key === "." ? "Decimal point" : key}
                    onMouseDown={e => e.preventDefault()} onClick={() => press(key)}>
                    {key === "erase" ? (
                        <svg aria-hidden="true" viewBox="0 0 24 24" width="23" height="23" fill="none"
                            stroke="currentColor" strokeWidth="1.65" strokeLinejoin="round" strokeLinecap="round">
                            <path d="M9 5h12v14H9l-7-7zM12 9l6 6m0-6-6 6" />
                        </svg>
                    ) : key}
                </button>
            ))}
        </div>
    );
}
