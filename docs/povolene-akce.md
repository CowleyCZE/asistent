# Povolené akce Home Assistant a IFTTT (ASI-02)

Implementuje `app/services/action-policy.ts`, testy
`tests/services/action-policy.spec.ts`. Politika se vyhodnocuje
v AssistantService **před** provedením; rozhodnutí i důvod se zapisují
do historie příkazů (HistoryService), takže je dohledatelné, co proběhlo
a co bylo zamítnuto/čekalo na potvrzení.

## Home Assistant
- **Povoleno bez potvrzení (allowlist domén):** light, switch, climate,
  media_player, fan, cover (kromě garáže/brány), scene, input_boolean,
  notify, vacuum, humidifier.
- **Jen s výslovným potvrzením:** lock, alarm_control_panel, camera,
  script, automation, homeassistant (restart apod.), button, siren,
  water_heater; cover pro garáž/bránu.
- **Zamítnuto:** každá jiná doména (např. shell_command) a neplatná
  služba. Nová doména se přidává vědomě do allowlistu v kódu + sem.

## IFTTT
- Událost musí mít platný název; události s citlivými klíčovými slovy
  (lock/unlock, alarm/disarm, garage/gate/door, camera a české tvary
  zamek/garaz/brana/dvere/kamera) vyžadují potvrzení.
- IFTTT klíč se nikdy neloguje ani nezapisuje do historie.

## Potvrzení
Citlivá akce bez potvrzení neproběhne: asistent se zeptá (TTS + dialog)
a provede ji jen po kladné odpovědi; odmítnutí i timeout = neprovedeno
a záznam v historii se stavem error a důvodem „bez potvrzení“.
Offline fronta citlivé akce neřadí – vyžaduje online potvrzení
(AssistantService už dnes IFTTT/HA offline odmítá).
