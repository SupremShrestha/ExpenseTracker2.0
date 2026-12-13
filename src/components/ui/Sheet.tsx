import { useId, useLayoutEffect, useRef, type ReactNode } from "react";

type Props = {
    title: string;
    children: ReactNode;
    error: string;
    saving: boolean;
    saveLabel: string;
    onSave: () => void;
    onClose: () => void;
    onDelete?: () => void;
    secondaryAction?: ReactNode;
    className?: string;
};

export default function Sheet({
    title, children, error, saving, saveLabel, onSave, onClose, onDelete, secondaryAction, className = "",
}: Props) {
    const titleId = useId();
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
            aria-labelledby={titleId}
            onCancel={onClose}
            onClick={event => {
                if (event.target === event.currentTarget) onClose();
            }}
        >
            <form className={`sheet ${className}`} onSubmit={event => {
                event.preventDefault();
                if (!saving) onSave();
            }}>
                <div className="sheet-handle" />
                <div className="sheet-title" id={titleId}>{title}</div>
                {children}
                {error && <p className="error" role="alert" style={{ margin: 0 }}>{error}</p>}
                <div className="sheet-actions">
                    {onDelete && (
                        <button type="button" className="danger" disabled={saving} onClick={onDelete}>
                            Delete
                        </button>
                    )}
                    <button type="button" onClick={onClose}>Cancel</button>
                    {secondaryAction}
                    <button type="submit" className="primary" disabled={saving}>{saveLabel}</button>
                </div>
            </form>
        </dialog>
    );
}
