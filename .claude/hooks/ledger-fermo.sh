#!/usr/bin/env bash
# SessionStart: il ledger non ha visto gli ultimi commit.
#
# Il 13 settembre 2026 la sessione della fase 10 ha committato il secondo giro di
# correzione alle 20.07, ha lanciato la ri-revisione in background alle 20.08 e si
# e' chiusa: l'agente ha lavorato 28 secondi e la riga che registrava il giro non
# e' mai arrivata sul disco. Il ledger e' rimasto fermo alle 20.04, e per cinque
# giorni ha continuato ad annunciare un passo mai avvenuto — «un commit, poi una
# ri-revisione indipendente» — mentre la memoria di sessione ne faceva «3rd
# pending». Nessuno dei due diceva che l'agente non c'era piu'.
#
# A distinguere i due casi bastavano due numeri gia' sul disco: l'ora di modifica
# del ledger contro quella dell'ultimo commit. Se il ledger e' piu' vecchio, non
# ha visto quei commit, e chi riprende da li' legge un piano che il ramo ha gia'
# superato. E' la trappola «Un agente in background che muore con la sessione».
#
# **Solo i ledger vivi**, cioe' toccati negli ultimi sette giorni. Un ledger di
# una fase chiusa resta indietro per sempre, e senza questa finestra l'avviso
# diventerebbe rumore a ogni avvio: si spegne da solo una settimana dopo l'ultima
# scrittura.
#
# Avvisa e basta — e' un `SessionStart`, non puo' fare altro.
set -uo pipefail

root=${CLAUDE_PROJECT_DIR:-$PWD}
cd "$root" 2>/dev/null || exit 0
command -v git >/dev/null 2>&1 || exit 0
git rev-parse --git-dir >/dev/null 2>&1 || exit 0

ultimo=$(git log -1 --format=%ct 2>/dev/null) || exit 0
[ -n "$ultimo" ] || exit 0

note=$(python3 - "$root" "$ultimo" <<'PY'
import glob, io, os, subprocess, sys

radice, ultimo = sys.argv[1], int(sys.argv[2])
SETTE_GIORNI = 7 * 24 * 3600

righe = []
for percorso in sorted(glob.glob(os.path.join(radice, '.superpowers/sdd/*/progress.md'))):
    mtime = int(os.path.getmtime(percorso))
    if ultimo - mtime > SETTE_GIORNI:
        continue  # ledger di una fase chiusa: tace da solo
    if mtime >= ultimo:
        continue  # ha visto tutto
    dopo = subprocess.run(
        ['git', '-C', radice, 'log', '--oneline', '--since', '@%d' % mtime],
        capture_output=True, text=True,
    ).stdout.strip()
    if not dopo:
        continue
    quanti = len(dopo.split('\n'))
    capo = dopo.split('\n')[0]
    nome = os.path.relpath(percorso, radice)
    righe.append(
        '  %s\n    fermo da %d minuti, non ha visto %d commit; l\'ultimo e\' %s'
        % (nome, (ultimo - mtime) // 60, quanti, capo[:80])
    )

if not righe:
    raise SystemExit(0)

print(
    'Un ledger e\' piu\' vecchio degli ultimi commit:\n\n%s\n\n'
    'Un passo annunciato in fondo a un ledger non e\' un passo fatto: il 13-9 la\n'
    'riga «poi una ri-revisione indipendente» ha retto per cinque giorni mentre\n'
    'l\'agente che doveva farla era morto con la sessione. Prima di riprendere da\n'
    'quella riga, si guarda cosa dicono i commit — e, se il passo era di un\n'
    'agente, la coda del suo trascritto in subagents/agent-*.jsonl.'
    % '\n'.join(righe)
)
PY
)

[ -n "$note" ] || exit 0

jq -cn --arg note "$note" '{
  hookSpecificOutput: {
    hookEventName: "SessionStart",
    additionalContext: $note,
  },
}'
exit 0
