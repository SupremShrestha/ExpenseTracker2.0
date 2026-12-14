import { useEffect, useRef, useState } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { useDb } from "../../hooks/useDb";
import { fmtCents } from "../../utils/format";
import { preparePhoto } from "./photo";
import { parseReceipt, type ReceiptFields } from "./parseReceipt";
import "./receipt.css";

type Props = {
    photo: string | null;
    change: (photo: string | null) => void;
    apply: (fields: ReceiptFields) => void;
    setBusy: (busy: boolean) => void;
};

export default function ReceiptPanel({ photo, change, apply, setBusy }: Props) {
    const db = useDb();
    const pending = useLiveQuery(async () => (await db.meta.get("receipt-sync"))?.value === "unavailable", [db]);
    const [status, setStatus] = useState("");
    const [error, setError] = useState("");
    const [zoom, setZoom] = useState(false);
    const [text, setText] = useState("");
    const [scanning, setScanning] = useState(false);
    const upload = useRef<HTMLInputElement>(null);
    const camera = useRef<HTMLInputElement>(null);
    const job = useRef<AbortController | null>(null);
    const fields = parseReceipt(text);

    useEffect(() => () => { job.current?.abort(); }, []);

    function replace(value: string | null) {
        setText("");
        setError("");
        setZoom(false);
        change(value);
    }

    async function choose(input: HTMLInputElement) {
        const file = input.files?.[0];
        input.value = "";
        if (!file) return;
        setBusy(true);
        setStatus("Preparing photo…");
        setError("");
        try {
            replace(await preparePhoto(file));
        } catch (err) {
            setError(err instanceof Error && err.name === "Error" ? err.message : "Couldn’t open this photo. Choose another image.");
        } finally {
            setBusy(false);
            setStatus("");
        }
    }

    function stop() {
        job.current?.abort();
        job.current = null;
        setStatus("");
        setScanning(false);
        setBusy(false);
    }

    async function recognize() {
        if (!photo || job.current) return;
        const controller = new AbortController();
        job.current = controller;
        setBusy(true);
        setScanning(true);
        setStatus("Starting scanner…");
        setError("");
        setText("");
        const fail = () => {
            if (job.current !== controller || controller.signal.aborted) return;
            stop();
            setError("Couldn’t scan the receipt. You can still attach it and enter details manually.");
        };
        const timer = window.setTimeout(fail, 60000);
        controller.signal.addEventListener("abort", () => clearTimeout(timer), { once: true });
        try {
            const { scan } = await import("./scan");
            const result = await scan(photo, controller.signal, setStatus, fail);
            if (controller.signal.aborted) return;
            setText(result);
            if (!result) setError("No text found. Try a brighter photo with the receipt facing upright.");
        } catch {
            fail();
        } finally {
            if (job.current === controller) stop();
        }
    }

    return (
        <section className="receipt" aria-label="Expense receipt">
            <input type="file" hidden ref={upload} aria-label="Receipt file" accept="image/png,image/jpeg,image/webp"
                onChange={e => choose(e.currentTarget)} />
            <input type="file" hidden ref={camera} aria-label="Receipt camera" accept="image/*" capture="environment"
                onChange={e => choose(e.currentTarget)} />
            {photo ? (
                <>
                    <div className="receipt-top">
                        <button type="button" className="receipt-thumb" aria-label="Enlarge receipt" aria-expanded={zoom}
                            onClick={() => setZoom(!zoom)}>
                            <img src={photo} alt="Receipt" />
                        </button>
                        <div>
                            <b>Receipt attached</b>
                            <div className="receipt-links">
                                <button type="button" disabled={!!status} onClick={() => upload.current?.click()}>Replace</button>
                                <button type="button" disabled={!!status} onClick={() => replace(null)}>Remove</button>
                            </div>
                        </div>
                        {scanning ? <button type="button" onClick={stop}>Stop</button> :
                            <button type="button" disabled={!!status} className="primary" onClick={recognize}>Scan</button>}
                    </div>
                    {zoom && <button type="button" className="receipt-large" onClick={() => setZoom(false)}>
                        <img src={photo} alt="Close full receipt" /></button>}
                    {!text && !status && <small>Tap the photo to enlarge. Scan reads printed English on this device.</small>}
                </>
            ) : (
                <>
                    <div className="receipt-choices">
                        <button type="button" disabled={!!status} onClick={() => upload.current?.click()}>Choose photo</button>
                        <button type="button" disabled={!!status} onClick={() => camera.current?.click()}>Take photo</button>
                    </div>
                    <small>JPEG, PNG or WebP up to 12 MB. Photos sync with your account when available.</small>
                </>
            )}
            {status && <small role="status">{status}</small>}
            {error && <small className="error" role="alert">{error}</small>}
            {text && (
                <div className="receipt-result">
                    <b>Review scan</b>
                    {fields.merchant && <div className="between">Note <b>{fields.merchant}</b></div>}
                    {fields.date && <div className="between">Date <b>{fields.date}</b></div>}
                    {fields.cents && <div className="between">Amount <b>{fmtCents(fields.cents)}</b></div>}
                    <details><summary>Scanned text</summary><p>{text}</p></details>
                    {Object.keys(fields).length > 0
                        ? <button type="button" className="primary" onClick={() => apply(fields)}>Apply these fields</button>
                        : <small>No matching fields. Use the text above to enter details manually.</small>}
                </div>
            )}
            {pending && <small>Receipt sync is unavailable. Photos stay on this device until the migration runs.</small>}
        </section>
    );
}
