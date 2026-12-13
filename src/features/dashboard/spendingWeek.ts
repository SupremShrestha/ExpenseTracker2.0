// Anchor week navigation to the initial range. Only the displayed endpoints
// are clamped so moving back and forth at a month boundary is reversible.
export function spendingWeek(month: string, today: string, offset: number) {
    const [year, number] = month.split("-").map(Number);
    const last = new Date(year, number, 0).getDate();
    const currentMonth = today.slice(0, 7);
    const end = month === currentMonth ? Number(today.slice(8)) : month < currentMonth ? last : 7;
    const start = Math.max(1, Math.min(last - 6, Math.max(1, end - 6) + offset * 7));
    const days = Array.from({ length: 7 }, (_, i) => new Date(year, number - 1, start + i));
    return { start, last, days };
}
