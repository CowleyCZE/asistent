/**
 * Síťové utility - timeout pro HTTP požadavky.
 */
export class NetworkTimeoutError extends Error {
    constructor(timeoutMs: number) {
        super(`Request timed out after ${timeoutMs} ms`);
        this.name = 'NetworkTimeoutError';
    }
}

/**
 * fetch s timeoutem - pokud požadavek trvá déle než timeoutMs,
 * rejectne s NetworkTimeoutError a požadavek se zároveň zruší přes
 * AbortController (pokud ho runtime podporuje a volající si nepředal
 * vlastní signal). Bez abortu by požadavek běžel dál na pozadí –
 * u placených API (Google Cloud TTS) by se syntéza mohla dokončit
 * a zaúčtovat, i když volající už dávno použil fallback.
 */
export async function fetchWithTimeout(
    url: string,
    options: RequestInit = {},
    timeoutMs: number = 15000
): Promise<Response> {
    const controller = typeof AbortController !== 'undefined' && !options.signal
        ? new AbortController()
        : null;
    const fetchOptions: RequestInit = controller
        ? { ...options, signal: controller.signal }
        : options;
    let timeoutId: any;
    const timeout = new Promise<Response>((_, reject) => {
        timeoutId = setTimeout(() => {
            if (controller) {
                try {
                    controller.abort();
                } catch (e) {
                    // Abort je best-effort; timeout chyba platí i bez něj.
                }
            }
            reject(new NetworkTimeoutError(timeoutMs));
        }, timeoutMs);
    });
    try {
        return await Promise.race([fetch(url, fetchOptions), timeout]);
    } finally {
        clearTimeout(timeoutId);
    }
}
