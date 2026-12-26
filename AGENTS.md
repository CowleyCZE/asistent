# AGENTS.md — asistent

Jediný zdroj pravdy pro pokyny agentům v tomto repozitáři (ASI-04).
Ostatní pokynové soubory (`AI-INSTRUKCE.md`, `PROJECT_INSTRUCTION.md`,
`ai-agent-prompt.md`) jsou historické; při rozporu platí tento soubor
a skutečný kód. Komunikuj česky, commit zprávy česky a krátce.
Nic si nevymýšlej: názvy uváděj jen podle přečteného kódu, neznámé
označ jako neznámé. Nevěř zaškrtnutí v todo souborech – ověř kód/testy.

## Projekt a struktura
Hlasový asistent pro Android (NativeScript + TypeScript): wake fráze,
rozpoznání řeči, akce (webhook, Tasker, IFTTT, Home Assistant, custom),
TTS zpětná vazba, historie, offline fronta, záloha nastavení.
- `app/services/` – služby (assistant, command-processor,
  intent-recognition, settings, backup, offline, text-to-speech, …),
  constructor injection kvůli testům;
- `app/*.xml` + `*-view-model.ts` – UI (NativeScript XML);
- `app/utils/` – validace, konstanty, síť, retry, logger;
- `tests/` – Jest + ts-jest, mocky NativeScriptu v `tests/mocks/`;
- nastavení a tajemství jen v ApplicationSettings na zařízení,
  nikdy do repozitáře, logů ani zálohy v čitelné podobě.

## Příkazy
- `npm test` (Jest), `npm run test:watch`, `npm run test:coverage`
- `npm run typecheck` (`tsc --noEmit`)
- Build/zařízení: NativeScript CLI (`ns run android`) jen se souhlasem
  vlastníka a připojeným zařízením; e2e `npm run e2e` (WebdriverIO).

## Pravidla práce
- Výchozí větev `main`; auditované dávky přes větev + PR, slučuje
  vlastník. Jeden bod = jeden malý commit. Žádné `--force`.
- Nové chování pokryj testem v `tests/`; test neoslabuj, aby prošel.
  Když testy nemohou běžet (prostředí, zařízení), napiš to výslovně.
- Citlivé akce (zámky, alarm, garáž, skripty) jen s potvrzením –
  viz `docs/povolene-akce.md` a `app/services/action-policy.ts`.
- Záloha musí být šifrovaná heslem uživatele; plaintext export
  nastavení s tokeny/klíči je chyba, ne funkce.
- NLP matice příkazů: `tests/services/nlp-matrix.spec.ts` – při změně
  intent pravidel aktualizuj matici ve stejném commitu.
