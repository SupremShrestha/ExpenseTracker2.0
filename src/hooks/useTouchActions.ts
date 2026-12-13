import { useEffect, useRef, type MouseEvent, type PointerEvent } from "react";

type Actions = {
    left: () => void;
    right: () => void;
    hold?: () => void;
};

export function useTouchActions({ left, right, hold }: Actions) {
    const pointer = useRef<{ id: number; x: number; y: number } | null>(null);
    const timer = useRef<number | undefined>(undefined);
    const suppressClick = useRef(false);

    function cancel() {
        window.clearTimeout(timer.current);
        pointer.current = null;
    }

    useEffect(() => cancel, []);

    function onPointerDown(event: PointerEvent) {
        cancel();
        suppressClick.current = false;
        if (event.pointerType !== "touch" || !event.isPrimary) return;
        pointer.current = { id: event.pointerId, x: event.clientX, y: event.clientY };
        if (hold) {
            timer.current = window.setTimeout(() => {
                cancel();
                suppressClick.current = true;
                navigator.vibrate?.(15);
                hold();
            }, 550);
        }
    }

    function onPointerMove(event: PointerEvent) {
        const start = pointer.current;
        if (!start || event.pointerId !== start.id) return;
        const dx = Math.abs(event.clientX - start.x);
        const dy = Math.abs(event.clientY - start.y);
        if (dx > 9 || dy > 9) window.clearTimeout(timer.current);
        if (dy > 14 && dy > dx) cancel();
    }

    function onPointerUp(event: PointerEvent) {
        const start = pointer.current;
        cancel();
        if (!start || event.pointerId !== start.id) return;
        const dx = event.clientX - start.x;
        const dy = event.clientY - start.y;
        if (Math.abs(dx) < 55 || Math.abs(dx) < 2 * Math.abs(dy)) return;
        suppressClick.current = true;
        if (dx < 0) left();
        else right();
    }

    function onClickCapture(event: MouseEvent) {
        if (suppressClick.current && event.detail !== 0) {
            event.stopPropagation();
            event.preventDefault();
        }
        suppressClick.current = false;
    }

    return { onPointerDown, onPointerMove, onPointerUp, onPointerCancel: cancel, onClickCapture };
}
