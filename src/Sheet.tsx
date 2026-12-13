import { useLayoutEffect, useRef, type ReactNode } from "react";

export default function Sheet({ children, onClose }: {
    children: ReactNode;
    onClose: () => void;
}) {
    const ref = useRef<HTMLDialogElement>(null);
    useLayoutEffect(() => {
        const dialog = ref.current!;
        const previous = document.body.style.overflow;
        document.body.style.overflow = "hidden";
        dialog.showModal();
        return () => {
            dialog.close();
            document.body.style.overflow = previous;
        };
    }, []);

    return (
        <dialog
            className="sheet-backdrop"
            ref={ref}
            aria-labelledby="sheet-title"
            onCancel={onClose}
            onClick={event => {
                if (event.target === event.currentTarget) onClose();
            }}
        >
            {children}
        </dialog>
    );
}
