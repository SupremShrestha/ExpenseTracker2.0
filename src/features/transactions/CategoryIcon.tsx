const symbols: [RegExp, string][] = [
    [/^income$/i, "M18 5 6 17M6 7v10h10M4 21h16"],
    [/grocer|market/i, "M2 4h3l3 12h11l3-9H6 M10 20h.1 M18 20h.1 M12 4v6m-3-3h6"],
    [/dining|food|restaurant|lunch|dinner|meal/i, "M4 3v6a3 3 0 0 0 6 0V3M7 3v18M19 21V3q-5 3-5 10h5"],
    [/coffee|cafe|drink/i, "M3 8h14v7a5 5 0 0 1-5 5H8a5 5 0 0 1-5-5zM17 9h2a3 3 0 0 1 0 6h-2M7 3v2m4-2v2"],
    [/travel|transport|taxi|car|fuel|ride/i, "M4 10l2-6h12l2 6M3 11l1-1h16l1 1v7H3zM5 18v2m14-2v2M7 14h1m8 0h1"],
    [/shop|cloth/i, "M4 8h16l1 13H3zM8 10V7a4 4 0 0 1 8 0v3"],
    [/utilit|electr|bill/i, "M14 2 4 14h7l-1 8 10-12h-7z"],
    [/house|home|rent/i, "M2 11 12 3l10 8M5 9v12h5v-7h4v7h5V9"],
    [/health|medic|pharm/i, "M9 4h6v5h5v6h-5v5H9v-5H4V9h5z"],
];

export default function CategoryIcon({ name }: { name: string }) {
    const path = symbols.find(([pattern]) => pattern.test(name))?.[1] ??
        "M3 4h10l8 8-9 9-9-9zM8 8h.1";
    return (
        <span className="category-icon" aria-hidden="true">
            <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor"
                strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                <path d={path} />
            </svg>
        </span>
    );
}
