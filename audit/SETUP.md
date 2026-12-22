# Test-Audit fortsetzen

Einstieg für eine neue Session. Regeln und Format: `audit/RUBRIC.md`. Stand: `node audit/check.mjs` zeigt, welche
Dateien noch fehlen.

## Regeln

- Branch `chore/test-audit`, Basis ist der `basisCommit` in `audit/inventory.json`. Nie auf `develop` committen, kein
  Pull Request.
- Außerhalb von `audit/` nichts ändern. `develop` nicht in den Branch mergen, sonst schlägt `check.mjs` an.
- Proben laufen nur in isolierten Kopien (unten), nie im Repo selbst.
- In der Cloud nach jedem Commit nur `chore/test-audit` pushen. Lokal nichts pushen.
- Bei Unklarheiten den User fragen, statt zu raten.

Alle Befehle laufen in Bash ab der Repo-Wurzel. `WORK` ist ein Ordner außerhalb des Repos und muss in jedem neuen
Shell-Aufruf gesetzt sein:

```bash
export WORK=/tmp/lifepoints-audit && mkdir -p "$WORK"
```

## 1. Installation

Node ≥ 22. Nur `npm ci`, nie `npm install`.

```bash
git fetch origin chore/test-audit && git switch chore/test-audit
```

Im frischen, flachen Klon (Cloud) fehlt der Basis-Commit, und `check.mjs` bricht ab. Deshalb einmal nachladen (ist er
schon da, passiert nichts):

```bash
BASE=$(node -p 'require("./audit/inventory.json").basisCommit')
git cat-file -e "$BASE^{commit}" 2>/dev/null || git fetch --depth=1 origin "$BASE"
```

```bash
(cd backend && npm ci) & (cd frontend && npm ci) & wait
```

## 2. Docker und Postgres

Nur für die Backend-Integrationstests. In der Cloud ist Docker installiert, der Daemon läuft aber nicht (lokal
stattdessen Docker Desktop starten):

```bash
docker info > /dev/null 2>&1 || (nohup dockerd > "$WORK/dockerd.log" 2>&1 &)
timeout 60 bash -c 'until docker info > /dev/null 2>&1; do sleep 1; done' && echo bereit
```

Nur Postgres aus dem Compose-Stack starten (Port 5432, eine `.env` ist nicht nötig):

```bash
(cd backend && docker compose up -d --wait postgres)
```

Lehnt Docker Hub den Download ab (`429 Too Many Requests`, in der Cloud vorgekommen), dasselbe Image vom Google-Spiegel holen
und den Befehl oben wiederholen:

```bash
docker pull mirror.gcr.io/library/postgres:16 && docker tag mirror.gcr.io/library/postgres:16 postgres:16
```

Das in der Cloud installierte Postgres (`pg_lsclusters`) nicht starten: Es belegt denselben Port.
Der Testlauf löscht die Datenbank `lifepoints_test` und legt sie neu an. Integrationstests deshalb nie doppelt
gleichzeitig gegen denselben Server laufen lassen.

## 3. Alle Tests

```bash
(cd frontend && npx jest --ci --json --outputFile="$WORK/jest.json" > "$WORK/jest.log" 2>&1; echo "jest $?") &
(cd backend && npx vitest run --project unit --reporter=json --outputFile="$WORK/unit.json" > "$WORK/unit.log" 2>&1; echo "unit $?") &
(cd backend && TEST_DATABASE_URL=postgres://lifepoints:lifepoints@localhost:5432/postgres npx vitest run --project integration --reporter=json --outputFile="$WORK/integration.json" > "$WORK/integration.log" 2>&1; echo "integration $?") &
wait
```

Erwartet: 855 + 21 + 29 = 905 Tests, alle grün, zusammen rund eine Minute.

Das Inventar ist fertig und muss nicht neu erzeugt werden. Zur Kontrolle (danach darf `git status` keine Änderung
zeigen):

```bash
node audit/tools/build-inventory.mjs "$WORK/jest.json" "$WORK/unit.json" "$WORK/integration.json" "$(node -p "require('./audit/inventory.json').basisCommit")"
```

## 4. Isolierte Kopien

Eine Kopie pro parallelem Lauf, nie zwei Läufe in derselben Kopie. `node_modules` sind Hardlinks: schnell und ohne
Platzbedarf, aber dort nie etwas ändern, das träfe auch das Repo. `$WORK` muss auf demselben Dateisystem liegen,
sonst `cp -a` statt `cp -al`.

```bash
for lane in a b c; do
  mkdir -p "$WORK/lanes/$lane"
  git archive "$(node -p "require('./audit/inventory.json').basisCommit")" | tar -x -C "$WORK/lanes/$lane"
  for project in frontend backend; do
    [ -d "$WORK/lanes/$lane/$project/node_modules" ] || cp -al "$project/node_modules" "$WORK/lanes/$lane/$project/node_modules"
  done
done
```

## 5. Proben

`audit/tools/probe.mjs` prüft die Basis, baut jede Probe einzeln ein, führt die Testdatei aus und nimmt die Probe
sofort zurück. Es zeigt rote Tests mit gescheiterter Zeile; nicht genannte Tests blieben grün. Ist schon die Basis nicht
grün, bricht es ab. `ABSTURZ` und `NICHT GELAUFEN` sind kein Beweis. Frontend läuft mit Jest, Backend mit Vitest.
Beispiel für `$WORK/spec.json`:

```json
{
  "testdatei": "frontend/src/utils/taskHelpers.test.js",
  "proben": [
    {
      "name": "rundet-ab",
      "datei": "frontend/src/utils/taskHelpers.js",
      "vorher": "Math.round(lp / substeps.length)",
      "nachher": "Math.floor(lp / substeps.length)"
    }
  ]
}
```

```bash
node audit/tools/probe.mjs "$WORK/lanes/a" "$WORK/spec.json" "$WORK/out.json"
```

`vorher` muss genau einmal in der Datei stehen. Dauer je Probe: Frontend rund 3 Sekunden, Backend-Unit unter 2,
Integration rund 12. Große Dateien auf mehrere Kopien verteilen (3 parallel bei 4 Kernen).

Integrationstests (`*.int.test.ts`) brauchen das Postgres aus Abschnitt 2. Ohne `TEST_DATABASE_URL` nutzt das Werkzeug
`localhost:5432`. Weil sie alle dieselbe Datenbank neu anlegen, lässt es pro Postgres-Server nur einen Lauf zu.

**Danach** prüfen, dass die Kopie wieder dem Repo entspricht (keine Ausgabe = gleich):

```bash
diff -rq frontend/src "$WORK/lanes/a/frontend/src"; diff -rq backend/src "$WORK/lanes/a/backend/src"
```

## 6. Ablauf je Testdatei

1. Test, Produktivcode, Aufrufer und verwandte Tests lesen. Anforderungen in `frontend/DESIGN.md`, `MVP-SCOPE.md` und
   den drei `CLAUDE.md` suchen.
2. Proben nach Rubrik: je Assertion, ein naheliegender Fehler, bei `fireEvent`/`userEvent` die Handler-Weitergabe,
   bei Negativtests stattdessen die entfernte Sperre. Was außerhalb des abgesicherten Verhaltens liegt, in `luecken`.
3. Ergebnis nach `audit/results/<Pfad der Testdatei>.json` schreiben, IDs aus dem Inventar kopieren.
4. `node audit/check.mjs`: Solange Tests fehlen, darf nur die Regel `[fehlt]` erscheinen.
5. Nur `audit/` committen.

## Erkenntnisse aus dem Probelauf

- `fireEvent.press` (Testing Library 14) ruft den Handler ersatzweise direkt an der umgebenden Komponente auf. Tests
  bleiben dadurch grün, obwohl die Komponente den Handler nicht weitergibt.
- `toEqual` ignoriert Felder mit `undefined`, `toMatchObject` alle nicht genannten Felder.
- Tests, die ihre Eingaben selbst bauen (z. B. Navbar-Routen), sagen nichts über die echte Konfiguration aus.
