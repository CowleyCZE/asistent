import { mockReset } from '../mocks/application-settings.mock';
import { TextToSpeechService } from '../../app/services/text-to-speech.service';
import { SettingsService } from '../../app/services/settings.service';

describe('TextToSpeechService', () => {
    let service: TextToSpeechService;

    beforeEach(() => {
        mockReset();
        (global as any).android = undefined;
        service = new TextToSpeechService();
    });

    it('getConfig vrací kompletní konfiguraci', () => {
        const config = service.getConfig();
        expect(typeof config.enabled).toBe('boolean');
        expect(typeof config.language).toBe('string');
        expect(typeof config.pitch).toBe('number');
        expect(typeof config.rate).toBe('number');
        expect(config.volume).toBe(1.0);
    });

    it('setEnabled přepne stav', () => {
        const before = service.isEnabled();
        service.setEnabled(!before);
        expect(service.isEnabled()).toBe(!before);
    });

    it('setLanguage uloží jazyk', () => {
        service.setLanguage('en-US');
        expect(service.getConfig().language).toBe('en-US');
    });

    it('setPitch omezí hodnotu na rozsah 0.5–2.0', () => {
        service.setPitch(3);
        expect(service.getConfig().pitch).toBe(2.0);
        service.setPitch(0.1);
        expect(service.getConfig().pitch).toBe(0.5);
        service.setPitch(1.25);
        expect(service.getConfig().pitch).toBe(1.25);
    });

    it('setRate omezí hodnotu na rozsah 0.5–2.0', () => {
        service.setRate(10);
        expect(service.getConfig().rate).toBe(2.0);
        service.setRate(0.1);
        expect(service.getConfig().rate).toBe(0.5);
    });

    it('speak vrací false, když TTS není inicializované', async () => {
        expect(await service.speak('ahoj')).toBe(false);
    });

    it('speak předá unikátní utteranceId a vyřeší se po onDone', async () => {
        // Simulace Android TTS API (jen části používané v speak())
        const seenIds: string[] = [];
        (global as any).android = {
            os: { Bundle: function (this: any) { this.putInt = () => {}; } }, // this: any – jinak TS odvodí typ bez putInt
            media: { AudioManager: { STREAM_MUSIC: 3 } },
            speech: { tts: { TextToSpeech: {
                QUEUE_FLUSH: 0,
                Engine: { KEY_PARAM_STREAM: 'stream' }
            } } }
        };
        (service as any).isInitialized = true;
        (service as any).ttsEngine = {
            speak: (_text: string, _q: number, _p: any, utteranceId: string) => {
                seenIds.push(utteranceId);
                // simulace dokončení čtení
                setTimeout(() => (service as any).finishUtterance(utteranceId, true), 0);
                return 0;
            }
        };
        service.setEnabled(true);

        const ok = await service.speak('ahoj');
        expect(ok).toBe(true);
        expect(seenIds.length).toBe(1);

        // Unikátní ID pro každé čtení (dříve pevný 'utterance_id')
        const ok2 = await service.speak('světe');
        expect(ok2).toBe(true);
        expect(seenIds.length).toBe(2);
        expect(seenIds[0]).not.toBe(seenIds[1]);

        delete (global as any).android;
    });

    it('speak se vyřeší false při chybě enginu (onError)', async () => {
        (global as any).android = {
            os: { Bundle: function (this: any) { this.putInt = () => {}; } }, // this: any – jinak TS odvodí typ bez putInt
            media: { AudioManager: { STREAM_MUSIC: 3 } },
            speech: { tts: { TextToSpeech: {
                QUEUE_FLUSH: 0,
                Engine: { KEY_PARAM_STREAM: 'stream' }
            } } }
        };
        (service as any).isInitialized = true;
        (service as any).ttsEngine = {
            speak: (_text: string, _q: number, _p: any, utteranceId: string) => {
                setTimeout(() => (service as any).finishUtterance(utteranceId, false), 0);
                return 0;
            }
        };
        service.setEnabled(true);

        expect(await service.speak('ahoj')).toBe(false);

        delete (global as any).android;
    });

    it('speak se vyřeší false, když engine odmítne zařadit do fronty', async () => {
        (global as any).android = {
            os: { Bundle: function (this: any) { this.putInt = () => {}; } }, // this: any – jinak TS odvodí typ bez putInt
            media: { AudioManager: { STREAM_MUSIC: 3 } },
            speech: { tts: { TextToSpeech: {
                QUEUE_FLUSH: 0,
                Engine: { KEY_PARAM_STREAM: 'stream' }
            } } }
        };
        (service as any).isInitialized = true;
        (service as any).ttsEngine = {
            speak: () => -1 // ERROR – nepodařilo se zařadit
        };
        service.setEnabled(true);

        expect(await service.speak('ahoj')).toBe(false);

        delete (global as any).android;
    });

    it('stop vyřeší čekající čtení jako přerušené', async () => {
        (global as any).android = {
            os: { Bundle: function (this: any) { this.putInt = () => {}; } }, // this: any – jinak TS odvodí typ bez putInt
            media: { AudioManager: { STREAM_MUSIC: 3 } },
            speech: { tts: { TextToSpeech: {
                QUEUE_FLUSH: 0,
                Engine: { KEY_PARAM_STREAM: 'stream' }
            } } }
        };
        (service as any).isInitialized = true;
        (service as any).ttsEngine = {
            speak: () => 0 // zařadí, ale nikdy nedokončí
        };
        service.setEnabled(true);

        const promise = service.speak('dlouhý text');
        service.stop();
        expect(await promise).toBe(false);
        expect((service as any).pendingUtterances.size).toBe(0);

        delete (global as any).android;
    });

    it('getAvailableLanguages vrací výchozí seznam bez Androidu', () => {
        const languages = service.getAvailableLanguages();
        expect(languages).toContain('cs-CZ');
        expect(languages).toContain('en-US');
        expect(languages).toContain('sk-SK');
    });

    it('isLanguageAvailable detekuje podporovaný jazyk', () => {
        expect(service.isLanguageAvailable('cs-CZ')).toBe(true);
        expect(service.isLanguageAvailable('xx-XX')).toBe(false);
    });

    it('dispose nevyhodí chybu bez inicializace', () => {
        expect(() => service.dispose()).not.toThrow();
    });
});

describe('TextToSpeechService – Google Cloud TTS', () => {
    let settings: SettingsService;
    let fetchFn: jest.Mock;
    let playMp3: jest.Mock;
    let googleService: TextToSpeechService;

    const okResponse = (audioContent = 'ZmFrZS1tcDM=') => ({
        ok: true,
        status: 200,
        json: async () => ({ audioContent })
    });

    beforeEach(() => {
        mockReset();
        (global as any).android = undefined;
        settings = new SettingsService();
        settings.updateGoogleTtsApiKey('test-api-key');
        settings.updateTtsProvider('google');
        fetchFn = jest.fn(async () => okResponse());
        playMp3 = jest.fn(async () => true);
        googleService = new TextToSpeechService({
            settingsService: settings,
            fetchFn: fetchFn as any,
            playMp3
        });
    });

    it('výchozí poskytovatel je nativní, Google je opt-in', () => {
        mockReset();
        const fresh = new SettingsService();
        expect(fresh.getTTSConfig().provider).toBe('native');
        expect(fresh.getTTSConfig().googleVoice).toBe('cs-CZ-Chirp3-HD-Aoede');
    });

    it('úspěšná syntéza: POST na text:synthesize, přehrání a započtení znaků', async () => {
        const ok = await googleService.speak('Světlo je zapnuté.');
        expect(ok).toBe(true);
        expect(fetchFn).toHaveBeenCalledTimes(1);
        const [url, options] = fetchFn.mock.calls[0];
        expect(url).toBe('https://texttospeech.googleapis.com/v1/text:synthesize');
        expect(options.method).toBe('POST');
        expect(options.headers['X-Goog-Api-Key']).toBe('test-api-key');
        const body = JSON.parse(options.body);
        expect(body.input.text).toBe('Světlo je zapnuté.');
        expect(body.voice).toEqual({ languageCode: 'cs-CZ', name: 'cs-CZ-Chirp3-HD-Aoede' });
        expect(body.audioConfig.audioEncoding).toBe('MP3');
        expect(body.audioConfig.speakingRate).toBe(1.0);
        // Chirp 3: HD pitch v audioConfig nepodporuje – neposílá se.
        expect(body.audioConfig.pitch).toBeUndefined();
        expect(playMp3).toHaveBeenCalledWith('ZmFrZS1tcDM=');
        expect(settings.getGoogleTtsUsage().chars).toBe('Světlo je zapnuté.'.length);
    });

    it('opakovaná fráze se přehraje z cache bez volání API i bez znaků navíc', async () => {
        await googleService.speak('Hotovo.');
        const charsAfterFirst = settings.getGoogleTtsUsage().chars;
        const ok = await googleService.speak('Hotovo.');
        expect(ok).toBe(true);
        expect(fetchFn).toHaveBeenCalledTimes(1);
        expect(playMp3).toHaveBeenCalledTimes(2);
        expect(settings.getGoogleTtsUsage().chars).toBe(charsAfterFirst);
    });

    it('HTTP chyba (403) -> fallback na nativní TTS bez retry', async () => {
        fetchFn.mockResolvedValue({ ok: false, status: 403, json: async () => ({}) });
        // Nativní engine není inicializovaný, speak tedy vrátí false,
        // ale Google požadavek se nesmí opakovat.
        const ok = await googleService.speak('Ahoj.');
        expect(ok).toBe(false);
        expect(fetchFn).toHaveBeenCalledTimes(1);
        expect(playMp3).not.toHaveBeenCalled();
        // Znaky se rezervují před požadavkem (konzervativně), aby
        // timeout/chyba nemohly obejít měsíční strop.
        expect(settings.getGoogleTtsUsage().chars).toBe('Ahoj.'.length);
    });

    it('offline/timeout (fetch rejectne) -> fallback bez retry', async () => {
        fetchFn.mockRejectedValue(new Error('Network request failed'));
        const ok = await googleService.speak('Ahoj.');
        expect(ok).toBe(false);
        expect(fetchFn).toHaveBeenCalledTimes(1);
        // I při timeoutu se znaky počítají: syntéza se mohla na straně
        // Googlu dokončit a zaúčtovat, strop nesmí jít obejít.
        expect(settings.getGoogleTtsUsage().chars).toBe('Ahoj.'.length);
    });

    it('languageCode se odvozuje z hlasu, ne z jazyka nativního TTS', async () => {
        settings.updateTTSLanguage('en-US');
        const ok = await googleService.speak('Ahoj.');
        expect(ok).toBe(true);
        const body = JSON.parse(fetchFn.mock.calls[0][1].body);
        expect(body.voice).toEqual({ languageCode: 'cs-CZ', name: 'cs-CZ-Chirp3-HD-Aoede' });
    });

    it('chyba přehrávání po syntéze -> fallback na nativní', async () => {
        playMp3.mockResolvedValue(false);
        const ok = await googleService.speak('Ahoj.');
        expect(ok).toBe(false);
        expect(fetchFn).toHaveBeenCalledTimes(1);
    });

    it('dosažený měsíční strop -> API se vůbec nevolá', async () => {
        settings.recordGoogleTtsUsage(800000);
        const ok = await googleService.speak('Ahoj.');
        expect(ok).toBe(false);
        expect(fetchFn).not.toHaveBeenCalled();
    });

    it('bez API klíče Google režim nejde zapnout a API se nevolá', async () => {
        mockReset();
        const noKey = new SettingsService();
        expect(noKey.updateTtsProvider('google')).toBe(false);
        expect(noKey.getTTSConfig().provider).toBe('native');
        const svc = new TextToSpeechService({
            settingsService: noKey,
            fetchFn: fetchFn as any,
            playMp3
        });
        expect(await svc.speak('Ahoj.')).toBe(false);
        expect(fetchFn).not.toHaveBeenCalled();
    });

    it('smazání klíče přepne poskytovatele zpět na nativní', () => {
        expect(settings.getTTSConfig().provider).toBe('google');
        settings.updateGoogleTtsApiKey('');
        expect(settings.getGoogleTtsApiKey()).toBe('');
        expect(settings.getTTSConfig().provider).toBe('native');
    });
});
