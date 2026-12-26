import { evaluateAction, evaluateHomeAssistant, evaluateIfttt } from '../../app/services/action-policy';

describe('ActionPolicy (ASI-02)', () => {
    it('běžné HA domény povoluje bez potvrzení', () => {
        expect(evaluateHomeAssistant('light.turn_on', 'light.obyvak').decision).toBe('allow');
        expect(evaluateHomeAssistant('climate.set_temperature').decision).toBe('allow');
    });
    it('citlivé HA domény vyžadují potvrzení, bez něj se neprovedou', () => {
        for (const s of ['lock.unlock', 'alarm_control_panel.alarm_disarm', 'script.otevri', 'homeassistant.restart']) {
            expect(evaluateHomeAssistant(s).decision).toBe('confirm');
        }
        expect(evaluateHomeAssistant('cover.open_cover', 'cover.garage_door').decision).toBe('confirm');
    });
    it('neznámou HA doménu zamítne (allowlist, ne denylist)', () => {
        expect(evaluateHomeAssistant('shell_command.run').decision).toBe('deny');
        expect(evaluateHomeAssistant(undefined).decision).toBe('deny');
        expect(evaluateHomeAssistant('turn_on').decision).toBe('deny');
    });
    it('IFTTT: běžná událost projde, citlivá vyžaduje potvrzení, neplatná se zamítne', () => {
        expect(evaluateIfttt('camera_on').decision).toBe('confirm');
        expect(evaluateIfttt('unlock_front_door').decision).toBe('confirm');
        expect(evaluateIfttt('light_on').decision).toBe('allow');
        expect(evaluateIfttt('spatny nazev!').decision).toBe('deny');
        expect(evaluateIfttt(undefined).decision).toBe('deny');
    });
    it('evaluateAction směruje podle typu a ostatní typy neomezuje', () => {
        expect(evaluateAction({ type: 'homeassistant', haService: 'lock.lock' }).decision).toBe('confirm');
        expect(evaluateAction({ type: 'ifttt', iftttEvent: 'garage_open' }).decision).toBe('confirm');
        expect(evaluateAction({ type: 'custom' }).decision).toBe('allow');
    });
});
