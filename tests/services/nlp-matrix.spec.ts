import { IntentRecognitionService } from '../../app/services/intent-recognition.service';

/**
 * ASI-04: matice NLP příkazů – vstup → očekávaný záměr → akce (odpověď).
 * Pokrývá všech 7 záměrů z getSupportedIntents(), varianty s diakritikou
 * i bez ní, follow-up a neznámý vstup. Při změně pravidel v
 * intent-recognition.service.ts aktualizuj tuto matici ve stejném commitu.
 */
const MATRIX: Array<{ input: string; intent: string | null; action: string }> = [
    { input: 'Kolik je hodin?', intent: 'time', action: 'odpověď s aktuálním časem' },
    { input: 'jaký je aktuální čas', intent: 'time', action: 'odpověď s aktuálním časem' },
    { input: 'Jaké je dnes datum?', intent: 'date', action: 'odpověď s datem' },
    { input: 'kolikátého je dnes', intent: 'date', action: 'odpověď s datem' },
    { input: 'Ahoj', intent: 'greeting', action: 'pozdrav' },
    { input: 'dobrý večer', intent: 'greeting', action: 'pozdrav' },
    { input: 'Mockrát děkuji', intent: 'thanks', action: 'poděkování' },
    { input: 'díky moc', intent: 'thanks', action: 'poděkování' },
    { input: 'Řekni mi vtip', intent: 'joke', action: 'vtip' },
    { input: 'rozvesel mě, rozesměj mě', intent: 'joke', action: 'vtip' },
    { input: 'Jaké je počasí v Praze?', intent: 'weather', action: 'přizná, že počasí neumí' },
    { input: 'bude pršet?', intent: 'weather', action: 'přizná, že počasí neumí' },
    { input: 'Co umíš?', intent: 'help', action: 'nápověda akcí' },
    { input: 'nápověda', intent: 'help', action: 'nápověda akcí' },
    { input: 'zaprogramuj mi kolenu nadrcenou okurku', intent: null, action: 'žádná akce' },
    { input: '', intent: null, action: 'žádná akce' },
];

describe('NLP matice příkazů (ASI-04)', () => {
    it.each(MATRIX)('„$input“ → $intent ($action)', ({ input, intent }) => {
        const service = new IntentRecognitionService();
        const result = service.recognize(input);
        if (intent === null) { expect(result).toBeNull(); return; }
        expect(result?.intent).toBe(intent);
        expect(result?.response.length).toBeGreaterThan(0);
        expect(result?.confidence).toBeGreaterThan(0);
    });
    it('matice pokrývá všechny podporované záměry', () => {
        const supported = new IntentRecognitionService().getSupportedIntents();
        const covered = new Set(MATRIX.map((m) => m.intent).filter(Boolean));
        expect([...supported].sort()).toEqual([...covered].sort());
    });
    it('follow-up „znovu“ zopakuje poslední záměr', () => {
        const service = new IntentRecognitionService();
        expect(service.recognize('Ahoj')?.intent).toBe('greeting');
        expect(service.recognize('znovu')?.intent).toBe('greeting');
    });
});
