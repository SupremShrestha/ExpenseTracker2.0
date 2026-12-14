import type { DeviceKey } from "./lock";

const random = () => crypto.getRandomValues(new Uint8Array(32));
const base64 = (bytes: ArrayBuffer) => btoa(String.fromCharCode(...new Uint8Array(bytes)));
const decode = (str: string) => Uint8Array.from(atob(str), c => c.charCodeAt(0));
const digest = (data: BufferSource) => crypto.subtle.digest("SHA-256", data);

export async function deviceAvailable() {
    try {
        return window.isSecureContext && !/^[\d.]+$|^\[/.test(location.hostname) && !!window.PublicKeyCredential
            && typeof AuthenticatorAttestationResponse.prototype.getPublicKey === "function"
            && await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable();
    } catch { return false; }
}

async function checkResponse(response: AuthenticatorResponse, data: ArrayBuffer, challenge: ArrayBuffer, type: string) {
    const client = JSON.parse(new TextDecoder().decode(response.clientDataJSON));
    const expected = base64(challenge).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
    const rpHash = await digest(new TextEncoder().encode(location.hostname));
    const flags = new Uint8Array(data)[32];
    if (client.type !== type || client.challenge !== expected || client.origin !== location.origin || client.crossOrigin
        || data.byteLength < 37 || base64(data.slice(0, 32)) !== base64(rpHash) || (flags & 5) !== 5)
        throw new Error("Device verification failed.");
}

export async function enrollDevice(signal: AbortSignal): Promise<DeviceKey> {
    const challenge = random();
    const credential = await navigator.credentials.create({ signal, publicKey: {
        challenge, rp: { name: "Khata" },
        user: { id: random(), name: "Khata app lock", displayName: "Khata app lock" },
        authenticatorSelection: { authenticatorAttachment: "platform", userVerification: "required", residentKey: "discouraged" },
        pubKeyCredParams: [{ type: "public-key", alg: -7 }], timeout: 60000, attestation: "none",
    } }) as PublicKeyCredential | null;
    const response = credential?.response as AuthenticatorAttestationResponse | undefined;
    const key = response?.getPublicKey();
    if (!credential || !response || !key || response.getPublicKeyAlgorithm() !== -7)
        throw new Error("Device registration failed.");
    await checkResponse(response, response.getAuthenticatorData(), challenge.buffer, "webauthn.create");
    return { id: base64(credential.rawId), publicKey: base64(key) };
}

// WebAuthn uses ASN.1 DER integers for ES256. Web Crypto expects fixed-width r || s.
function rawSignature(signature: ArrayBuffer) {
    const der = new Uint8Array(signature);
    if (der[0] !== 0x30 || der[1] !== der.length - 2) throw new Error("Invalid signature.");
    const raw = new Uint8Array(64);
    let offset = 2;
    for (const end of [32, 64]) {
        if (der[offset++] !== 2) throw new Error("Invalid signature.");
        const length = der[offset++];
        if (!length || length > 33 || offset + length > der.length || der[offset] >= 128
            || (length > 1 && der[offset] === 0 && der[offset + 1] < 128)) throw new Error("Invalid signature.");
        const value = der.slice(offset + Number(length === 33), offset + length);
        raw.set(value, end - value.length);
        offset += length;
    }
    if (offset !== der.length) throw new Error("Invalid signature.");
    return raw;
}

export async function verifyDevice(device: DeviceKey, signal: AbortSignal) {
    const challenge = random();
    const credential = await navigator.credentials.get({ signal, publicKey: {
        challenge, userVerification: "required", timeout: 60000,
        allowCredentials: [{ type: "public-key", id: decode(device.id), transports: ["internal"] }],
    } }) as PublicKeyCredential | null;
    if (!credential || base64(credential.rawId) !== device.id) return false;
    const response = credential.response as AuthenticatorAssertionResponse;
    await checkResponse(response, response.authenticatorData, challenge.buffer, "webauthn.get");
    const key = await crypto.subtle.importKey("spki", decode(device.publicKey),
        { name: "ECDSA", namedCurve: "P-256" }, false, ["verify"]);
    const signed = new Uint8Array([...new Uint8Array(response.authenticatorData),
        ...new Uint8Array(await digest(response.clientDataJSON))]);
    return crypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, key, rawSignature(response.signature), signed);
}
