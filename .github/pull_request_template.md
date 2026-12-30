<!--
Standardvorlage für alle PRs. Titel auf Englisch als Conventional Commit, Text auf Deutsch.
Nicht Zutreffendes löschen, diese Kommentare auch.
Ausführlichere Vorlagen: an die URL dieser Seite `?expand=1&template=feature.md` (`mvp/…`),
`?expand=1&template=fix.md` (`fix/…`) oder `?expand=1&template=chore.md` (`chore/…`, `test/…`) anhängen (enthält die URL
schon ein `?`, stattdessen `&template=…`) und neu laden.
Claude Code nimmt die passende Vorlage nach Branch-Präfix selbst.
-->

Trello: <!-- Link zur Karte; ohne Ticket diese Zeile löschen -->

## Warum

<!-- Nutzerproblem, Anlass oder Schritt im Core Loop. Bei Fixes: was passiert, wo, Ursache. -->

## Änderungen

-

## Screenshots

<!-- Nur bei sichtbaren Änderungen, sonst Abschnitt löschen. Plattform angeben (Web / Android / iOS). -->

## Geprüft

<!-- Ergebnis ehrlich angeben, auch Fehlschläge (siehe .claude/rules/verification.md). -->

- Backend: `npm run lint`, `npm run typecheck`, `npm test` (mit Integrationstests):
- Frontend: `npm run lint`, `npm run format:check`, `npm test`, `EXPO_OFFLINE=1 npx expo install --check`:
- Nicht geprüft:

## Noch zu prüfen (manuell)

<!-- Konkrete Klickpfade auf Gerät/Web, Produktentscheidungen. Ohne manuellen Test löschen. -->

- [ ] Web:
- [ ] Android:
- [ ] iOS:

## Risiko & Rollback

<!-- Was kann kaputtgehen? Migration umkehrbar? Betrifft es Daten oder persistierten Store? -->

## Checkliste

<!-- Nur was die CI nicht prüft. Nicht Zutreffendes löschen. -->

- [ ] Fehlercode neu: in `src/http/errors.ts` gemappt und im Frontend per `code` behandelt
- [ ] Neue Texte in `de` und `en`
- [ ] Schema geändert: Migration mit `npm run db:generate`, nichts in `drizzle/` von Hand
- [ ] Keine neuen npm-Abhängigkeiten ohne Absprache; Lockfile nur mit passenden Zeilen
- [ ] `CLAUDE.md` / `.claude/rules/` / Doku angepasst, falls sich Konventionen ändern
