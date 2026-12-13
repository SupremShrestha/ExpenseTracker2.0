// The same linework spans the sign-in panel and the monthly balance.
export default function Flow() {
    return (
        <svg className="flow" aria-hidden="true" viewBox="0 0 640 480"
            preserveAspectRatio="none" fill="none" stroke="currentColor" strokeWidth="0.85">
            {Array.from({ length: 75 }, (_, i) => (
                <path key={i} d={`M-10 ${295 + i * 2.7}
                    C 165 ${280 - i * 2.6}, 208 ${70 + i * 5}, 350 ${206 + i * 1.8}
                    S 540 ${345 - i * 5.9}, 650 ${72 + i * 2.4}`} />
            ))}
        </svg>
    );
}
