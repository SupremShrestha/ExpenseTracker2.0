export const today = () => new Date().toLocaleDateString('en-CA'); // local YYYY-MM-DD

// Use UTC for date-only arithmetic so DST never changes a day boundary.
export const addDays = (date: string, days: number) =>
    new Date(Date.parse(date + "T00:00:00Z") + days * 86400000).toISOString().slice(0, 10);
