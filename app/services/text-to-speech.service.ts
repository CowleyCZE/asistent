import { Application, knownFolders, path as nsPath, File } from '@nativescript/core';
import { SettingsService, TtsProvider } from './settings.service';
import { fetchWithTimeout } from '../utils/network';
import { Limits } from '../utils/constants';
declare var android: any;
declare var java: any;

/** Závislosti pro constructor injection (testy / serviceLocator). */
export interface TextToSpeechServiceDeps {
    settingsService?: SettingsService;
    /** Nahraditelný fetch s timeoutem (testy); výchozí fetchWithTimeout. */
    fetchFn?: (url: string, options: RequestInit, timeoutMs: number) => Promise<Response>;
    /** Nahraditelné přehrání MP3 base64 (testy); výchozí MediaPlayer. */
    playMp3?: (audioContentBase64: string) => Promise<boolean>;
}

export interface TTSConfig {
    enabled: boolean;
    language: string;
    pitch: number; // 0.5 - 2.0
    rate: number;  // 0.5 - 2.0
    volume: number; // 0.0 - 1.0
    provider: TtsProvider; // 'native' (výchozí) | 'google'
    googleVoice: string; // hlas Google Cloud TTS
}

/**
 * Hlasová zpětná vazba: výchozí nativní Android TTS (offline),
 * volitelně Google Cloud TTS (opt-in, kvalitnější cloudový hlas).
 * Při jakékoli chybě Google větve se tiše použije nativní TTS,
 * takže volající kód (AssistantService.speakSafely) se nemění.
 */
export class TextToSpeechService {
    private settingsService: SettingsService;
    private ttsEngine: any = null;
    private isInitialized: boolean = false;

    /** Čekající promises pro právě čtené utterance (id → resolve). */
    private pendingUtterances: Map<string, (success: boolean) => void> = new Map();
    /** Počítadlo pro unikátní utterance ID. */
    private utteranceCounter: number = 0;
    /** Bezpečnostní rezerva k odhadu délky čtení (ms). */
    private static readonly SPEAK_TIMEOUT_BASE_MS = 10000;
    /** Odhad čtení na znak textu (ms). */
    private static readonly SPEAK_TIMEOUT_PER_CHAR_MS = 120;
    /** REST endpoint Google Cloud Text-to-Speech. */
    private static readonly GOOGLE_TTS_ENDPOINT =
        'https://texttospeech.googleapis.com/v1/text:synthesize';
    /** Timeout syntézy Google TTS (ms) – pak fallback na nativní TTS. */
    private static readonly GOOGLE_TTS_TIMEOUT_MS = 10000;

    private fetchFn: (url: string, options: RequestInit, timeoutMs: number) => Promise<Response>;
    private playMp3Fn?: (audioContentBase64: string) => Promise<boolean>;
    /** Cache opakovaných frází: hash(text+hlas+rate) -> base64 MP3. */
    private googleAudioCache: Map<string, string> = new Map();
    /** Právě přehrávaný MediaPlayer Google audia (pro stop/dispose). */
    private googlePlayer: any = null;

    constructor(deps: TextToSpeechServiceDeps = {}) {
        // Constructor injection – sdílená instance SettingsService
        // (dříve vždy vlastní `new SettingsService()`).
        this.settingsService = deps.settingsService ?? new SettingsService();
        this.fetchFn = deps.fetchFn ?? fetchWithTimeout;
        this.playMp3Fn = deps.playMp3;
        this.initialize();
        // Registraci pro cleanup při exitu provádí serviceLocator
        // automaticky při vytvoření singletonu (viz ServiceLocator.get).
    }

    private initialize() {
        try {
            // Android TTS initialization
            const g: any = global;
            // Context získáváme z NativeScript Application (android.context neexistuje)
            if (g.android && Application.android && Application.android.context) {
                const TextToSpeech = android.speech.tts.TextToSpeech;
                const context = Application.android.context;

                this.ttsEngine = new TextToSpeech(context, (status: number) => {
                    if (status === TextToSpeech.SUCCESS) {
                        this.isInitialized = true;
                        this.setEngineConfig();
                    } else {
                        console.error('TTS initialization failed with status:', status);
                    }
                });
            }
        } catch (error) {
            console.error('Error initializing TTS:', error);
        }
    }

    private setEngineConfig() {
        if (!this.ttsEngine || !this.isInitialized) return;

        try {
            const config = this.settingsService.getTTSConfig();
            
            // Set language
            const locale = new java.util.Locale(config.language);
            this.ttsEngine.setLanguage(locale);

            // Set pitch
            this.ttsEngine.setPitch(config.pitch);

            // Set speech rate
            this.ttsEngine.setSpeechRate(config.rate);

            // Set volume (not directly supported, but we can use audio stream volume)
            // For simplicity, we'll use the default audio stream

            // Připojíme progress listener – bez něj speak() nemůže
            // rozpoznat dokončení/chybu čtení (viz speak()).
            this.attachProgressListener();
        } catch (error) {
            console.error('Error setting TTS config:', error);
        }
    }

    /**
     * Připojí UtteranceProgressListener k TTS enginu.
     *
     * Dříve se listener vytvářel lokálně v speak(), ale nikdy se
     * nepřipojil přes setOnUtteranceProgressListener – callbacky
     * (onDone/onError) tedy nikdy neodpálily a promise se řešil
     * okamžitě po volání speak(). Nyní jeden listener směruje
     * události podle utteranceId k čekajícím promises.
     */
    private attachProgressListener(): void {
        if (!this.ttsEngine || !this.isInitialized) {
            return;
        }
        try {
            const listener = new android.speech.tts.UtteranceProgressListener({
                onStart: (utteranceId: string) => {},
                onDone: (utteranceId: string) => {
                    this.finishUtterance(utteranceId, true);
                },
                onError: (utteranceId: string) => {
                    this.finishUtterance(utteranceId, false);
                }
            });
            this.ttsEngine.setOnUtteranceProgressListener(listener);
        } catch (error) {
            console.error('Chyba při připojování UtteranceProgressListener:', error);
        }
    }

    /** Vyřeší čekající promise pro dané utteranceId. */
    private finishUtterance(utteranceId: string, success: boolean): void {
        const resolve = this.pendingUtterances.get(utteranceId);
        if (resolve) {
            this.pendingUtterances.delete(utteranceId);
            resolve(success);
        }
    }

    /** Vyřeší všechny čekající promises (přerušení čtení). */
    private flushPendingUtterances(success: boolean): void {
        for (const [id, resolve] of this.pendingUtterances) {
            resolve(success);
        }
        this.pendingUtterances.clear();
    }

    /** Vrací aktuální konfiguraci TTS. */
    public getConfig(): TTSConfig {
        const settingsConfig = this.settingsService.getTTSConfig();
        return {
            enabled: settingsConfig.enabled,
            language: settingsConfig.language,
            pitch: settingsConfig.pitch,
            rate: settingsConfig.rate,
            volume: 1.0,
            provider: settingsConfig.provider,
            googleVoice: settingsConfig.googleVoice
        };
    }

    /** Uloží část konfigurace TTS a znovu nakonfiguruje engine. */
    public saveConfig(config: Partial<TTSConfig>) {
        if (config.enabled !== undefined) {
            this.settingsService.updateTTSEnabled(config.enabled);
        }
        if (config.language !== undefined) {
            this.settingsService.updateTTSLanguage(config.language);
        }
        if (config.pitch !== undefined) {
            this.settingsService.updateTTSPitch(config.pitch);
        }
        if (config.rate !== undefined) {
            this.settingsService.updateTTSRate(config.rate);
        }
        if (config.provider !== undefined) {
            this.settingsService.updateTtsProvider(config.provider);
        }
        if (config.googleVoice !== undefined) {
            this.settingsService.updateGoogleTtsVoice(config.googleVoice);
        }
        
        // Re-configure the engine if already initialized
        if (this.isInitialized) {
            this.setEngineConfig();
        }
    }

    /** Zjistí, zda je TTS povoleno. */
    public isEnabled(): boolean {
        return this.settingsService.getTTSConfig().enabled;
    }

    /** Povolí nebo zakáže TTS. */
    public setEnabled(enabled: boolean) {
        this.settingsService.updateTTSEnabled(enabled);
    }

    /** Nastaví jazyk TTS. */
    public setLanguage(language: string) {
        this.settingsService.updateTTSLanguage(language);
    }

    /** Nastaví výšku hlasu TTS (0.5–2.0). */
    public setPitch(pitch: number) {
        this.settingsService.updateTTSPitch(Math.max(0.5, Math.min(2.0, pitch)));
    }

    /** Nastaví rychlost řeči TTS (0.5–2.0). */
    public setRate(rate: number) {
        this.settingsService.updateTTSRate(Math.max(0.5, Math.min(2.0, rate)));
    }

    /** Nastaví hlasitost TTS (0.0–1.0). */
    public setVolume(volume: number) {
        this.saveConfig({ volume: Math.max(0.0, Math.min(1.0, volume)) });
    }

    /**
     * Přečte text nahlas.
     *
     * Promise se nyní vyřeší až po skutečném dokončení (nebo chybě)
     * čtení – dříve se resolve(true) volal okamžitě po speak(), takže
     * volající (např. AssistantService.speakSafely) nečekal konec řeči
     * a odpovědi se překrývaly. Události se rozlišují podle unikátního
     * utteranceId (dříve pevný řetězec pro všechna čtení).
     *
     * Obsahuje pojistný timeout (odhad délky čtení + rezerva),
     * aby promise nikdy nezůstal viset, když TTS engine nedorazí
     * žádnou událost.
     *
     * @returns true, pokud bylo čtení dokončeno bez chyby.
     */
    public async speak(text: string): Promise<boolean> {
        if (!text || !this.getConfig().enabled) {
            return false;
        }
        // Opt-in Google režim; při chybě/offline/stropu tichý fallback
        // na nativní Android TTS (výchozí chování se nemění).
        if (this.getConfig().provider === 'google') {
            if (await this.speakGoogle(text)) {
                return true;
            }
        }
        return this.speakNative(text);
    }

    /** Přečte text nativním Android TTS enginem. */
    private async speakNative(text: string): Promise<boolean> {
        if (!this.isInitialized || !this.ttsEngine) {
            return false;
        }

        const utteranceId = 'asistent_utt_' + Date.now() + '_' + (++this.utteranceCounter);

        return new Promise<boolean>((resolve) => {
            let settled = false;
            let timer: any = undefined;

            const finish = (success: boolean) => {
                if (settled) {
                    return;
                }
                settled = true;
                if (timer !== undefined) {
                    clearTimeout(timer);
                    timer = undefined;
                }
                this.pendingUtterances.delete(utteranceId);
                resolve(success);
            };

            this.pendingUtterances.set(utteranceId, finish);

            try {
                const queueMode = android.speech.tts.TextToSpeech.QUEUE_FLUSH;
                // any: na Androidu reálný android.os.Bundle; v testech/JSDOM může být
                // globální `android` typován odlišně (types-minimal), což způsobovalo
                // TS2339 na params.putInt – typ zde schválně tolerujeme.
                const params: any = new android.os.Bundle();

                // Set stream type for volume control
                params.putInt(android.speech.tts.TextToSpeech.Engine.KEY_PARAM_STREAM,
                    android.media.AudioManager.STREAM_MUSIC);

                // Pojistný timeout – TTS engine nemusí doručit žádnou událost
                // (např. při vypnutí enginu nebo chybném utteranceId).
                const timeoutMs = TextToSpeechService.SPEAK_TIMEOUT_BASE_MS +
                    text.length * TextToSpeechService.SPEAK_TIMEOUT_PER_CHAR_MS;
                timer = setTimeout(() => {
                    console.warn(`TTS čtení "${utteranceId}" vypršelo (timeout ${timeoutMs} ms).`);
                    finish(false);
                }, timeoutMs);

                // speak() vrací 0 (SUCCESS) při zařazení do fronty
                const queued = this.ttsEngine.speak(text, queueMode, params, utteranceId);
                if (queued !== 0) {
                    // Nepodařilo se ani zařadit do fronty – neregistrujeme se na události.
                    finish(false);
                }
            } catch (error) {
                console.error('Error speaking text:', error);
                finish(false);
            }
        });
    }


    /**
     * Přečte text přes Google Cloud TTS (REST text:synthesize).
     *
     * Vrací false při jakékoli chybě (chybějící klíč, dosažený měsíční
     * strop, offline, timeout, HTTP 4xx/403/429, chyba přehrávání) –
     * volající speak() pak tiše použije nativní Android TTS. Požadavky
     * se nikdy neopakují (retry), aby nevznikaly placené duplicity.
     * Opakované fráze se přehrávají z cache bez volání API i bez
     * započtení znaků do měsíčního počítadla.
     */
    private async speakGoogle(text: string): Promise<boolean> {
        const config = this.settingsService.getTTSConfig();
        const apiKey = config.googleApiKey;
        if (!apiKey) {
            return false;
        }
        const voice = config.googleVoice;
        const cacheKey = TextToSpeechService.googleCacheKey(text, voice, config.rate);
        const cached = this.googleAudioCache.get(cacheKey);
        if (cached) {
            return this.playGoogleAudio(cached, text);
        }
        // Lokální strop pod free limitem (1 mil. znaků/měsíc) – nadlimit
        // by Google automaticky účtoval, proto dál raději nativní TTS.
        if (!this.settingsService.canUseGoogleTts(text.length)) {
            console.warn('Google TTS: dosažen lokální měsíční strop znaků, používám nativní TTS.');
            return false;
        }
        // Znaky rezervujeme PŘED odesláním požadavku, ne až po úspěchu:
        // při timeoutu/chybě sítě se syntéza mohla na straně Googlu
        // dokončit a zaúčtovat, i když odpověď nedorazila. Kdyby se
        // počítalo až po úspěchu, šlo by opakovanými timeouty strop
        // 800 000 znaků obejít. Rezervace je konzervativní – při HTTP
        // chybě (403 apod.) se znaky započtou, i když Google neúčtoval;
        // to je bezpečnější než podcenění spotřeby.
        this.settingsService.recordGoogleTtsUsage(text.length);
        try {
            const audioConfig: any = {
                audioEncoding: 'MP3',
                // Chirp 3: HD podporuje speakingRate (pace control) 0.25–4.0.
                speakingRate: Math.max(0.25, Math.min(2.0, config.rate))
            };
            // Pitch v audioConfig Chirp 3: HD nepodporuje; posíláme ho jen
            // pro ostatní hlasy (WaveNet/Standard), přepočtený na půltóny.
            if (!voice.includes('Chirp3-HD') && config.pitch !== 1.0) {
                audioConfig.pitch = Math.max(-20, Math.min(20,
                    12 * Math.log2(Math.max(0.5, Math.min(2.0, config.pitch)))));
            }
            const response = await this.fetchFn(
                TextToSpeechService.GOOGLE_TTS_ENDPOINT,
                {
                    method: 'POST',
                    headers: this.googleHeaders(apiKey),
                    body: JSON.stringify({
                        input: { text },
                        // languageCode odvozujeme z názvu hlasu (cs-CZ-…),
                        // ne z config.language: jazyk nativního TTS si
                        // uživatel může nastavit jinak (např. en-US) a
                        // nesoulad s českým Chirp hlasem Google odmítne.
                        voice: {
                            languageCode: TextToSpeechService.googleVoiceLanguageCode(voice),
                            name: voice
                        },
                        audioConfig
                    })
                },
                TextToSpeechService.GOOGLE_TTS_TIMEOUT_MS
            );
            if (!response || !response.ok) {
                console.warn(`Google TTS: HTTP ${response ? response.status : 'bez odpovědi'}, používám nativní TTS.`);
                return false;
            }
            const data: any = await response.json();
            const audioContent = data?.audioContent;
            if (typeof audioContent !== 'string' || !audioContent) {
                console.warn('Google TTS: odpověď bez audioContent, používám nativní TTS.');
                return false;
            }
            // Znaky už byly rezervovány před požadavkem (viz výše);
            // cache hit se nepočítá.
            this.cacheGoogleAudio(cacheKey, audioContent);
            return this.playGoogleAudio(audioContent, text);
        } catch (error) {
            // Offline, timeout i jiná síťová chyba – bez retry, fallback.
            console.warn('Google TTS: syntéza selhala, používám nativní TTS.', error);
            return false;
        }
    }

    /** Hlavičky pro omezený API klíč (jen toto API + tato Android aplikace). */
    private googleHeaders(apiKey: string): Record<string, string> {
        const headers: Record<string, string> = {
            'Content-Type': 'application/json',
            'X-Goog-Api-Key': apiKey
        };
        try {
            const g: any = global;
            const context = g.android && Application.android ? Application.android.context : null;
            if (context && typeof context.getPackageName === 'function') {
                headers['X-Android-Package'] = context.getPackageName();
                const cert = this.androidCertFingerprint(context);
                if (cert) {
                    headers['X-Android-Cert'] = cert;
                }
            }
        } catch (error) {
            // Hlavičky aplikace jsou best-effort; bez nich omezený klíč
            // Google odmítne (403) a nastoupí nativní fallback.
            console.warn('Google TTS: nepodařilo se zjistit identitu aplikace.', error);
        }
        return headers;
    }

    /** SHA-1 otisk podpisového certifikátu aplikace (hex bez oddělovačů). */
    private androidCertFingerprint(context: any): string | null {
        try {
            const packageManager = context.getPackageManager();
            const packageName = context.getPackageName();
            let signature: any = null;
            const sdkInt = android.os.Build.VERSION.SDK_INT;
            if (sdkInt >= 28) {
                const info = packageManager.getPackageInfo(
                    packageName, android.content.pm.PackageManager.GET_SIGNING_CERTIFICATES);
                const signers = info?.signingInfo?.getApkContentsSigners?.()
                    ?? info?.signingInfo?.apkContentsSigners;
                signature = signers && signers.length > 0 ? signers[0] : null;
            } else {
                const info = packageManager.getPackageInfo(
                    packageName, android.content.pm.PackageManager.GET_SIGNATURES);
                signature = info?.signatures && info.signatures.length > 0
                    ? info.signatures[0] : null;
            }
            if (!signature) {
                return null;
            }
            const digest = java.security.MessageDigest.getInstance('SHA-1');
            const bytes = digest.digest(signature.toByteArray());
            let hex = '';
            for (let i = 0; i < bytes.length; i++) {
                // Java byte je signed; převod na unsigned hex.
                hex += ('0' + (bytes[i] & 0xff).toString(16)).slice(-2);
            }
            return hex || null;
        } catch (error) {
            console.warn('Google TTS: nepodařilo se spočítat otisk certifikátu.', error);
            return null;
        }
    }

    /**
     * Jazykový kód hlasu Google TTS z jeho názvu, např.
     * 'cs-CZ-Chirp3-HD-Aoede' -> 'cs-CZ'. Když název nemá očekávaný
     * tvar, vrací 'cs-CZ' (výchozí hlas aplikace je český).
     */
    private static googleVoiceLanguageCode(voice: string): string {
        const match = /^([a-z]{2,3}-[A-Z]{2})-/.exec(voice || '');
        return match ? match[1] : 'cs-CZ';
    }

    /** Klíč cache fráze: hash textu + hlasu + rychlosti. */
    private static googleCacheKey(text: string, voice: string, rate: number): string {
        const source = `${voice}|${rate}|${text}`;
        let hash = 5381;
        for (let i = 0; i < source.length; i++) {
            hash = ((hash << 5) + hash + source.charCodeAt(i)) >>> 0;
        }
        return `${hash.toString(16)}_${source.length}`;
    }

    /** Uloží MP3 (base64) do cache frází s omezenou velikostí (FIFO). */
    private cacheGoogleAudio(cacheKey: string, audioContent: string): void {
        this.googleAudioCache.set(cacheKey, audioContent);
        while (this.googleAudioCache.size > Limits.MaxGoogleTtsCacheEntries) {
            const oldest = this.googleAudioCache.keys().next().value;
            if (oldest === undefined) {
                break;
            }
            this.googleAudioCache.delete(oldest);
        }
    }

    /**
     * Přehraje MP3 z Google TTS (base64) přes MediaPlayer.
     * V testech lze přehrávání nahradit přes deps.playMp3.
     */
    private async playGoogleAudio(audioContent: string, text: string): Promise<boolean> {
        if (this.playMp3Fn) {
            try {
                return await this.playMp3Fn(audioContent);
            } catch (error) {
                console.warn('Google TTS: přehrávání selhalo.', error);
                return false;
            }
        }
        return this.playMp3WithMediaPlayer(audioContent, text);
    }

    /**
     * Dekóduje base64 MP3 do dočasného souboru a přehraje MediaPlayerem
     * (vzor z feedback.service.ts) včetně úklidu souboru a pojistného
     * timeoutu, aby promise nikdy nezůstal viset.
     */
    private playMp3WithMediaPlayer(audioContent: string, text: string): Promise<boolean> {
        return new Promise<boolean>((resolve) => {
            let settled = false;
            let timer: any = undefined;
            let player: any = null;
            let tempFilePath: string | null = null;

            const finish = (success: boolean) => {
                if (settled) {
                    return;
                }
                settled = true;
                if (timer !== undefined) {
                    clearTimeout(timer);
                    timer = undefined;
                }
                if (this.googlePlayer === player) {
                    this.googlePlayer = null;
                }
                try {
                    if (player) {
                        player.release();
                    }
                } catch (e) { /* úklid nesmí shodit volajícího */ }
                try {
                    if (tempFilePath && File.exists(tempFilePath)) {
                        File.fromPath(tempFilePath).removeSync();
                    }
                } catch (e) { /* dočasný soubor uklidí systém */ }
                resolve(success);
            };

            try {
                const g: any = global;
                if (!g.android) {
                    finish(false);
                    return;
                }
                // Base64 -> bajty -> dočasný MP3 soubor v cache složce.
                const bytes = android.util.Base64.decode(audioContent, android.util.Base64.DEFAULT);
                const cacheDir = knownFolders.temp();
                tempFilePath = nsPath.join(cacheDir.path,
                    `google-tts-${Date.now()}-${++this.utteranceCounter}.mp3`);
                const out = new java.io.FileOutputStream(tempFilePath);
                try {
                    out.write(bytes);
                } finally {
                    out.close();
                }

                // Předchozí Google přehrávání zastavíme (QUEUE_FLUSH obdoba).
                this.stopGooglePlayer();
                player = new android.media.MediaPlayer();
                this.googlePlayer = player;
                const input = new java.io.FileInputStream(tempFilePath);
                try {
                    player.setDataSource(input.getFD());
                } finally {
                    input.close();
                }

                const timeoutMs = TextToSpeechService.SPEAK_TIMEOUT_BASE_MS +
                    text.length * TextToSpeechService.SPEAK_TIMEOUT_PER_CHAR_MS;
                timer = setTimeout(() => {
                    console.warn('Google TTS: přehrávání vypršelo (timeout).');
                    finish(false);
                }, timeoutMs);

                player.setOnCompletionListener(
                    new android.media.MediaPlayer.OnCompletionListener({
                        onCompletion: () => finish(true)
                    }));
                player.setOnErrorListener(
                    new android.media.MediaPlayer.OnErrorListener({
                        onError: (_mp: any, what: any, extra: any) => {
                            console.warn('Google TTS: chyba MediaPlayeru', what, extra);
                            finish(false);
                            return true;
                        }
                    }));
                player.setOnPreparedListener(
                    new android.media.MediaPlayer.OnPreparedListener({
                        onPrepared: (mp: any) => mp.start()
                    }));
                player.prepareAsync();
            } catch (error) {
                console.warn('Google TTS: přehrávání MP3 selhalo.', error);
                finish(false);
            }
        });
    }

    /** Zastaví právě přehrávané Google audio (pokud nějaké běží). */
    private stopGooglePlayer(): void {
        if (this.googlePlayer) {
            try {
                if (this.googlePlayer.isPlaying()) {
                    this.googlePlayer.stop();
                }
                this.googlePlayer.release();
            } catch (e) { /* přehrávač už může být uvolněný */ }
            this.googlePlayer = null;
        }
    }

    /** Přečte text s volitelnou dočasnou výškou/rychlostí hlasu. */
    public async speakWithConfig(text: string, pitch?: number, rate?: number): Promise<boolean> {
        if (pitch !== undefined) {
            this.setPitch(pitch);
        }
        if (rate !== undefined) {
            this.setRate(rate);
        }
        return this.speak(text);
    }

    /** Zastaví aktuální čtení (nativní i Google). */
    public stop() {
        this.stopGooglePlayer();
        if (this.ttsEngine && this.isInitialized) {
            try {
                this.ttsEngine.stop();
            } catch (error) {
                console.error('Error stopping TTS:', error);
            }
        }
        // Čekající promises se vyřeší jako přerušené – TTS po stop()
        // nemusí pro všechna utterance doručit onError.
        this.flushPendingUtterances(false);
    }

    /** Ukončí TTS engine. */
    public shutdown() {
        if (this.ttsEngine && this.isInitialized) {
            try {
                this.ttsEngine.shutdown();
                this.isInitialized = false;
            } catch (error) {
                console.error('Error shutting down TTS:', error);
            }
        }
    }

    /** Kompletní úklid – zastaví čtení a ukončí engine. */
    public dispose(): void {
        this.stop();
        this.shutdown();
    }

    /** Vrací seznam jazyků dostupných v TTS enginu. */
    public getAvailableLanguages(): string[] {
        if (!this.ttsEngine || !this.isInitialized) {
            return ['cs-CZ', 'en-US', 'sk-SK', 'de-DE', 'fr-FR'];
        }

        try {
            const available = this.ttsEngine.getAvailableLanguages();
            const languages: string[] = [];
            const iterator = available.iterator();

            while (iterator.hasNext()) {
                const locale = iterator.next();
                languages.push(locale.toString());
            }

            return languages;
        } catch (error) {
            console.error('Error getting available languages:', error);
            return ['cs-CZ', 'en-US', 'sk-SK', 'de-DE', 'fr-FR'];
        }
    }

    /** Zjistí, zda je daný jazyk k dispozici v TTS enginu. */
    public isLanguageAvailable(language: string): boolean {
        const available = this.getAvailableLanguages();
        return available.includes(language) || available.includes(language.split('-')[0]);
    }
}

