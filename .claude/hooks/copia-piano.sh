#!/usr/bin/env bash
# PostToolUse: la frase che stai cambiando vive anche nel piano.
#
# In questa repo i piani ricopiano il codice parola per parola, quindi un
# commento esiste in due posti. Misurato il 20-9-2026: delle 7163 righe di
# commento lunghe sotto `src/`, **2995 hanno una copia identica** in uno dei
# cinque piani di `docs/superpowers/plans/` — il 41%. `repair.ts` e' 288 su 288,
# `snapshot-io.ts` 181 su 217, `errors.ts` 333 su 523.
#
# E' la trappola «Una toppa data all'artefatto e non alla sorgente da cui e'
# copiato», dal lato opposto: correggi il codice, il piano resta vecchio, e il
# piano e' il documento da cui si ricopia. Nella chiusura della fase 10 questa
# famiglia ha prodotto circa meta' dei rilievi di tre giri di correzione.
#
# Guarda le righe che la modifica **toglie**, non quelle che aggiunge: e' il
# momento in cui una copia comincia a divergere. Per questo tratta solo `Edit` e
# `MultiEdit`, che nel payload portano `old_string`. Una `Write` sostituisce il
# file intero e non dice cosa c'era prima: cercare le righe *aggiunte* darebbe un
# avviso per ogni riga non toccata, cioe' rumore su tutto il file.
#
# Avvisa e basta, come palette, copy e tabella: una copia si puo' anche voler
# lasciare indietro — il piano fotografa quello che un task ha scritto, e a volte
# e' giusto che resti la fotografia. Questo fa guardare, non decide.
set -uo pipefail

payload=$(cat)
file=$(printf '%s' "$payload" | jq -r '.tool_response.filePath // .tool_input.file_path // empty')
[ -n "$file" ] || exit 0

case "$file" in
  *.ts | *.tsx) ;;
  *) exit 0 ;;
esac

root=${CLAUDE_PROJECT_DIR:-$PWD}
rel=${file#"$root"/}

# Solo il codice: un piano che cita un altro piano non e' una copia da tenere
# allineata, e i documenti li guarda gia' `deriva-documenti`.
case "$rel" in
  src/*) ;;
  *) exit 0 ;;
esac

# Le righe tolte, da Edit e da MultiEdit. Niente `.content`: vedi il commento in
# cima sul perche' una Write qui non si tratta.
tolte=$(printf '%s' "$payload" | jq -r '
  [ .tool_input.old_string?,
    ( .tool_input.edits[]?.old_string? )
  ] | map(select(. != null)) | join("\n")
')
[ -n "$tolte" ] || exit 0

# Le righe tolte passano da un file e non da stdin: con `python3 - <<PY` lo
# script *e'* stdin, e un secondo uso lo troverebbe gia' consumato.
tmp=$(mktemp "${TMPDIR:-/tmp}/copia-piano.XXXXXX") || exit 0
printf '%s' "$tolte" > "$tmp"

note=$(python3 - "$root" "$rel" "$tmp" <<'PY'
import glob, io, os, sys

radice, rel, sorgente = sys.argv[1], sys.argv[2], sys.argv[3]
tolte = io.open(sorgente, encoding='utf-8').read().split('\n')

# Una riga di commento vera, abbastanza lunga da essere una frase e non un
# frammento che combacerebbe dappertutto. La soglia di 45 caratteri e' la stessa
# con cui e' stato misurato il 41%.
def frase(riga):
    s = riga.strip()
    if len(s) < 45:
        return None
    if s.startswith('*/') or s.startswith('* ---') or s.startswith('// ---'):
        return None
    if s.startswith('* ') or s.startswith('// '):
        return s
    return None

candidate = []
for riga in tolte:
    s = frase(riga)
    if s and s not in candidate:
        candidate.append(s)
if not candidate:
    raise SystemExit(0)

piani = sorted(glob.glob(os.path.join(radice, 'docs/superpowers/plans/*.md')))
trovate = []
for percorso in piani:
    testo = io.open(percorso, encoding='utf-8').read().split('\n')
    for n, riga in enumerate(testo, 1):
        for s in candidate:
            if s in riga:
                trovate.append((s, os.path.relpath(percorso, radice), n))

if not trovate:
    raise SystemExit(0)

# Una riga per frase, col primo posto in cui compare: l'avviso serve a far
# aprire il file, non a elencare ogni occorrenza.
viste, righe = set(), []
for s, piano, n in trovate:
    if s in viste:
        continue
    viste.add(s)
    corta = s if len(s) <= 90 else s[:87] + '...'
    righe.append('  %s\n    anche in %s:%d' % (corta, piano, n))
    if len(righe) == 4:
        break

avanzo = len(viste) - len(righe)
coda = '\n  e altre %d.' % avanzo if avanzo > 0 else ''

print(
    'Modificando %s hai cambiato frasi che esistono anche in un piano:\n\n%s%s\n\n'
    'I piani ricopiano il codice, e sono la sorgente da cui si ricopia: se la\n'
    'copia resta vecchia, chi riesegue il piano rimette la frase che hai appena\n'
    'tolto. Si riestrae il blocco dal codice per ancora, non si riscrive a mano.\n\n'
    'Se la copia deve restare com\'e\' — il piano fotografa cosa scrisse quel task —\n'
    'va bene: questa riga non blocca niente.'
    % (rel, '\n'.join(righe), coda)
)
PY
)
rm -f "$tmp"

[ -n "$note" ] || exit 0

jq -cn --arg note "$note" '{
  hookSpecificOutput: {
    hookEventName: "PostToolUse",
    additionalContext: $note,
  },
}'
exit 0
