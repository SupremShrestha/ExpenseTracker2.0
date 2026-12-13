import { useRef, useState } from 'react';

// A ref locks immediately, even before React renders the disabled button.
export async function saveOnce(lock: { current: boolean }, write: () => Promise<void>) {
    if (lock.current) return;
    lock.current = true;
    try {
        await write();
    } finally {
        lock.current = false;
    }
}

export function useSave(setError: (message: string) => void) {
    const lock = useRef(false);
    const [saving, setSaving] = useState(false);

    function submit(write: () => Promise<void>) {
        return saveOnce(lock, async () => {
            setSaving(true);
            try {
                await write();
            } catch {
                setError('Could not save changes on this device. Please try again.');
            } finally {
                setSaving(false);
            }
        });
    }

    return { saving, submit };
}
