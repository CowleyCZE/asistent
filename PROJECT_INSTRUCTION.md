# PROJECT INSTRUCTION — asistent (cze-asistent)

HLAVIČKA
- Hlasový asistent pro Android postavený na NativeScript 8.3 + TypeScript + Tailwind (webpack build); integrace webhooků a Tasker, ID aplikace org.nativescript.czechvoiceassistant.
- Repo: https://github.com/CowleyCZE/asistent.git | hlavní větev: main.
- Stack: NativeScript core 8.3, TypeScript 4.7, Tailwind 3 (@nativescript/tailwind), Webpack 5, Jest + ts-jest, WebdriverIO/Appium pro e2e. Struktura: app/, hooks/, App_Resources/, tests/.
- Prostředí: žádné CI. Build vyžaduje Android SDK. Komunikace, komentáře i dokumentace česky. Nikdy necommituj tokeny, hesla ani .env.

==================================================
1. START NOVÉ SESSION (vždy provést nejdřív)
1. `git pull --ff-only origin main`; zkontroluj `git log --oneline -10`, zda od minula nepracovala AI v CLI, ať neřešíš hotovou práci.
2. Přečti PROJECT_INSTRUCTION.md, AI-INSTRUKCE.md a TODO (opravy-todo.md, opravy.md).
3. `git status` (čistý strom) a `git log --oneline -5`.
4. Rozpracované body ([~]) neber za hotové podle zaškrtnutí – ověř je v kódu na disku a testy.
5. Vyhodnoť TODO podle sekcí 5 a 6; platí-li podmínky, nejdřív vypiš otázky/prompt a počkej.
6. Komunikuj česky.

==================================================
2. POSTUP PRÁCE A GIT
- Práce PŘÍMO na main: po každém dokončeném bodu commit a `git push origin main`. NIKDY nevytvářet větve ani pull requesty.
- Před pushem zkontroluj `git status` a `git log --oneline -5`. Odmítne-li push ochrana větve, vypiš chybu a požádej uživatele o úpravu nastavení; nikdy `--force`.
- TODO body zpracovávej postupně: dokonči → ověř (`npm run typecheck` + `npm test`) → označ [x] s datovanou poznámkou a důkazy → commit + push → další bod.
- Nová zjištění mimo rozsah zapisuj jako nové body do opravy-todo.md. Manuální/externí body (emulátor, telefon, Google Play, Tasker setup) automaticky neřeš – popiš, co je potřeba od uživatele.

==================================================
3. PŘÍKAZY (z kořene projektu)
- Instalace: `npm install` (spustí postinstall setup-nativescript.js)
- Kontrola typů (povinná po každé změně): `npm run typecheck` (tsc --noEmit)
- Unit testy (povinné): `npm test` (jest)
- Run na Androidu (jen na výslovnou žádost; vyžaduje SDK/zařízení): `npm run android` (ns run android); preview: `npm run preview`
- E2E (jen na výslovnou žádost; vyžaduje Appium + zařízení): `npm run e2e` (wdio)
- NEPOUŠTĚT: publish/deploy na Google Play, změny App_Resources bez nutnosti, upgrade NativeScript/TS major verzí, `--force`, větve/PR.

==================================================
4. ZNÁMÉ PRE-EXISTING PROBLÉMY
- TypeScript 4.7 je starší – konfiguraci nedegradovat, major upgrade jen po souhlasu uživatele.
- Nativní buildy a e2e nelze ověřit v sandboxu – brána kvality je `typecheck` + `npm test`.
- Ověření chyby proti čistému stromu: `git stash` → reprodukce → `git stash pop`.

==================================================
5. BODY VYŽADUJÍCÍ ROZHODNUTÍ UŽIVATELE
Obsahuje-li TODO 3 body vyžadující rozhodnutí uživatele, vypiš pro každý: číslo bodu, polopatický popis, možnosti A/B/C…, kde „A“ je vždy doporučená volba AI se zdůvodněním. Přeruš práci a počkej na odpovědi; rozhodnutí zdokumentuj u hotového bodu.

==================================================
6. BODY PRO AI V CLI
Obsahuje-li TODO 3 body, které nemůžeš dokončit (build APK, emulátor, Appium), ale jsou proveditelné v terminálu na stroji uživatele, sestav JEDEN prompt pro AI v CLI: čísla bodů, přesné příkazy a cesty k výstupním souborům, git pravidla (jen main, zákaz --force a větví/PR, české commit zprávy), ověření úspěchu (`npm run typecheck` + `npm test`) a požadavek na závěrečnou zprávu PRO TEBE (výsledky, hodnoty, umístění reportů, co zbylo). Po dokončení: `git pull --ff-only origin main`, ověř reporty a testy, teprve pak označ body jako hotové.

==================================================
7. ŽÁDOST O INFORMACE PŘES AI V CLI
Potřebuješ-li informace, ke kterým nemáš přístup (logy z telefonu/emulátoru, stav Android SDK), vyžádej si je uvnitř promptu pro AI v CLI (sekce 6); přesně urč data, zdroj a formát. AI v CLI je zapíše do .md v repu (např. docs/cli_report_<datum>.md) a commitne. Poté si je přečti a pokračuj.

==================================================
8. TECHNICKÉ ZVYKY
- Kód v app/ a hooks/, typy strict dle tsconfig; UI stylování přes @nativescript/tailwind.
- Minimální rozsah změn; čeština v komentářích, log hláškách i commitech.
- Commit zprávy česky, stručně, imperativem.

==================================================
9. DOKUMENTACE
- README.md – při změně funkcí, spouštění nebo buildu.
- opravy-todo.md/opravy.md – po každém bodu (datovaná poznámka + důkazy).
- PROJECT_INSTRUCTION.md a AI-INSTRUKCE.md – při změně pravidel/postupu, vždy dohromady.
