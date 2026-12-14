import { RECEIPT_LIMIT } from "../../database/receipts";

// Re-encode locally to discard camera metadata and flatten transparent scans.
export async function preparePhoto(file: File) {
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type) || file.size > 12 * 1024 * 1024)
        throw new Error("Choose a JPEG, PNG or WebP up to 12 MB.");
    const image = await createImageBitmap(file);
    try {
        const canvas = document.createElement("canvas");
        for (const edge of [2048, 1600, 1280, 960]) {
            const scale = Math.min(1, edge / Math.max(image.width, image.height));
            canvas.width = Math.max(1, Math.round(image.width * scale));
            canvas.height = Math.max(1, Math.round(image.height * scale));
            const ctx = canvas.getContext("2d")!;
            ctx.fillStyle = "white";
            ctx.fillRect(0, 0, canvas.width, canvas.height);
            ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
            const photo = canvas.toDataURL("image/jpeg", edge > 1280 ? .84 : .74);
            if (photo.length <= RECEIPT_LIMIT) return photo;
        }
        throw new Error("Crop the photo closer to the receipt and try again.");
    } finally {
        image.close();
    }
}
