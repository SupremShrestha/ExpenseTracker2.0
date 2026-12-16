/// <reference types="vite/client" />
import { createWorker, OEM, PSM } from "tesseract.js";
import workerPath from "tesseract.js/dist/worker.min.js?url";
import corePath from "tesseract.js-core/tesseract-core-lstm.wasm.js?url";
import model from "@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz?url";

// All three assets are served by Khata. Only the local worker sees the photo.
export async function scan(photo: string, signal: AbortSignal, report: (status: string) => void, fail: () => void) {
    signal.throwIfAborted();
    const langPath = new URL(".", new URL(model, location.href)).href;
    const worker = await createWorker("eng", OEM.LSTM_ONLY, {
        workerPath, corePath, langPath, workerBlobURL: false, cacheMethod: "none",
        gzip: import.meta.env.MODE !== "android",
        logger: ({ status, progress }) => {
            if (status === "recognizing text" && !signal.aborted)
                report("Reading receipt · " + Math.round(progress * 100) + "%");
        },
        errorHandler: fail,
    });
    const stop = () => { void worker.terminate(); };
    signal.addEventListener("abort", stop, { once: true });
    try {
        signal.throwIfAborted();
        await worker.setParameters({ tessedit_pageseg_mode: PSM.SINGLE_BLOCK });
        const { data } = await worker.recognize(photo);
        return data.text.trim();
    } finally {
        signal.removeEventListener("abort", stop);
        stop();
    }
}
