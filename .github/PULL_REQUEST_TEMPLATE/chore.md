<!--
Chore-PR (`chore/…`, `test/…`): Tooling, CI, Doku, Abhängigkeiten, Claude-Code-Setup, reine Test-Änderungen.
Titel auf Englisch als Conventional Commit, z. B. „chore: …“, „docs: …“ oder „test: …“.
Text auf Deutsch. Nicht zutreffende Abschnitte und Checklistenpunkte löschen, diese Kommentare auch.
-->

Trello: <!-- Link zur Karte; ohne Ticket diese Zeile löschen -->

## Warum

<!-- Anlass: z. B. rote Dependabot-PR, fehlender CI-Check, veraltete Doku. Mit Link. -->

## Änderungen

-

## Checkliste

<!-- Nicht Zutreffendes löschen. -->

- [ ] Abhängigkeiten: nur abgesprochene Pakete; Lockfile nur mit passenden Zeilen, mit `npm ci --dry-run` geprüft
- [ ] Expo-SDK-Pakete nur per `npx expo install`; `better-auth` in Backend und Frontend auf derselben Version
- [ ] CI-Workflow geändert: läuft auf dieser PR durch (oder begründet, warum nicht)
- [ ] `.github/dependabot.yml` geändert: Kommentar nennt, wann die Regel wieder weg kann
- [ ] `CLAUDE.md`, `.claude/rules/` oder `.claude/settings.json` geändert: keine widersprüchlichen Regeln, TDD-Freeze nicht aktiv
- [ ] Doku (`README.md`, `backend/README.md`, `DESIGN.md`, `MVP-SCOPE.md`) passt zum Code

## Geprüft

<!-- Ergebnis ehrlich angeben. Ändert sich kein Code, das sagen statt Checks zu erfinden. -->

- Backend: `npm run lint`, `npm run typecheck`, `npm test` (mit Integrationstests):
- Frontend: `npm run lint`, `npm run format:check`, `npm test`, `EXPO_OFFLINE=1 npx expo install --check`:
- `npx expo export --platform web` (bei Imports, Routen, Plattform-Code):
- Nicht geprüft:

## Risiko & Rollback

<!-- Kann das CI, Builds oder lokale Setups anderer brechen? -->

## Bewusst nicht geändert

## Folgeschritte nach dem Merge

<!-- z. B. offene Dependabot-PR schließen, Regel beim nächsten SDK-Upgrade entfernen. -->

- [ ]
