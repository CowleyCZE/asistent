/**
 * ActionPolicy (ASI-02): allowlist a potvrzení pro akce Home Assistant
 * a IFTTT. Čistá logika bez NativeScript závislostí – volá ji
 * AssistantService před CommandProcessor a UI pro potvrzení.
 * Pravidla:
 * - HA: povolené domény služeb jsou vyjmenované; citlivé domény
 *   (zámky, alarm, garáž, kamery, skripty/automatizace, restart)
 *   vyžadují výslovné potvrzení; neznámá doména se nepovolí vůbec.
 * - IFTTT: událost musí být na allowlistu názvů akcí uživatele –
 *   politika sama o sobě žádnou událost nepovoluje; citlivá klíčová
 *   slova v názvu události vyžadují potvrzení.
 * - Každé rozhodnutí (povoleno / potvrzení / zamítnuto) se vrací
 *   s důvodem, aby ho volající zapsal do historie (HistoryService).
 */
export type PolicyDecision = 'allow' | 'confirm' | 'deny';
export interface PolicyResult { decision: PolicyDecision; reason: string; }

export const HA_ALLOWED_DOMAINS = [
    'light', 'switch', 'climate', 'media_player', 'fan', 'cover',
    'scene', 'input_boolean', 'notify', 'vacuum', 'humidifier'
] as const;
export const HA_CONFIRM_DOMAINS = [
    'lock', 'alarm_control_panel', 'camera', 'script', 'automation',
    'homeassistant', 'button', 'siren', 'water_heater'
] as const;
const IFTTT_SENSITIVE = /(lock|alarm|garage|gate|door|unlock|disarm|kamera|camera|zamek|alarm|garaz|brana|dvere)/i;

export function evaluateHomeAssistant(service: string | undefined, entity?: string): PolicyResult {
    const domain = (service ?? '').split('.')[0]?.toLowerCase() ?? '';
    if (!domain || !(service ?? '').includes('.')) {
        return { decision: 'deny', reason: 'Chybí platná služba Home Assistant (domain.service).' };
    }
    if ((HA_CONFIRM_DOMAINS as readonly string[]).includes(domain)) {
        return { decision: 'confirm', reason: `Citlivá doména ${domain} vyžaduje výslovné potvrzení.` };
    }
    if ((HA_ALLOWED_DOMAINS as readonly string[]).includes(domain)) {
        if (domain === 'cover' && /garage|garaz|gate|brana/i.test(entity ?? '')) {
            return { decision: 'confirm', reason: 'Ovládání garáže/brány vyžaduje potvrzení.' };
        }
        return { decision: 'allow', reason: `Doména ${domain} je na allowlistu.` };
    }
    return { decision: 'deny', reason: `Doména ${domain} není na allowlistu povolených akcí.` };
}

export function evaluateIfttt(event: string | undefined): PolicyResult {
    if (!event || !/^[A-Za-z0-9_-]+$/.test(event)) {
        return { decision: 'deny', reason: 'Chybí platný název IFTTT události.' };
    }
    if (IFTTT_SENSITIVE.test(event)) {
        return { decision: 'confirm', reason: `IFTTT událost ${event} vypadá citlivě, vyžaduje potvrzení.` };
    }
    return { decision: 'allow', reason: 'IFTTT událost bez citlivých klíčových slov.' };
}

/** Jednotný vstup pro AssistantService; ostatní typy politika neomezuje. */
export function evaluateAction(action: {
    type: string; haService?: string; haEntity?: string; iftttEvent?: string;
}): PolicyResult {
    if (action.type === 'homeassistant') return evaluateHomeAssistant(action.haService, action.haEntity);
    if (action.type === 'ifttt') return evaluateIfttt(action.iftttEvent);
    return { decision: 'allow', reason: `Typ ${action.type} politika ASI-02 neomezuje.` };
}
