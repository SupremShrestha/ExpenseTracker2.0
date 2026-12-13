import { today } from './db';

const amountFormat = new Intl.NumberFormat(undefined, {
    minimumFractionDigits: 2, maximumFractionDigits: 2,
});
const dateFormat = new Intl.DateTimeFormat(undefined, {
    weekday: 'short', day: 'numeric', month: 'short',
});
export const fmt = amountFormat.format;

export function shiftMonth(month: string, delta: number) {
    const [y, m] = month.split('-').map(Number);
    const d = new Date(y, m - 1 + delta, 1);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

export function monthLabel(month: string) {
    const [y, m] = month.split('-').map(Number);
    return new Date(y, m - 1, 1).toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
}

export function createDayLabel() {
    const t = today();
    const [ty, tm, td] = t.split('-').map(Number);
    const yesterday = new Date(ty, tm - 1, td - 1).toLocaleDateString('en-CA');
    return (date: string) => {
        if (date === t) return 'Today';
        if (date === yesterday) return 'Yesterday';
        const [y, m, d] = date.split('-').map(Number);
        return dateFormat.format(new Date(y, m - 1, d));
    };
}

// Ordered shades keep larger categories visually prominent in either theme.
export function categoryShade(rank: number) {
    return `color-mix(in srgb, var(--text) ${[100, 76, 58, 44, 31, 21][rank % 6]}%, var(--surface))`;
}
