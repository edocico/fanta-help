#!/usr/bin/env bash
# Esegue un harness di /prova-servizio nei due versi. Uso:
#   due-versi.sh <harness.ts> <file da mutare> <vecchio.txt> <nuovo.txt>
#
# `/muta` esiste perche' un test verde non dice se protegge qualcosa. Un harness
# ha lo stesso bisogno e non aveva l'equivalente: quello che provava il delete
# delle statistiche stampava i numeri giusti eseguendo un DELETE scritto a mano
# invece di quello del servizio, e li avrebbe stampati identici col codice rotto.
# Si e' visto solo rimettendo la riga vecchia e guardando le tre stagioni storiche
# andare a 0 0 0. Il numero che vale e' quello del **verso rotto**: quello giusto
# lo stampa anche una prova che non prova niente.
#
# Costruisce due copie dell'albero — `sano` e `rotto` — applica la mutazione solo
# alla seconda, esegue lo stesso harness su tutte e due e confronta l'uscita.
# **Se le due uscite coincidono l'harness non misura cio' che dichiara**, ed esce
# con 1.
#
# Due cose che qui fingono, e che lo script toglie di mezzo:
#
# 1. **Il modello di harness importa con percorsi assoluti**, di proposito,
#    perche' vive fuori dall'albero. Copiato tale e quale dentro la copia
#    importerebbe comunque il codice vero, la mutazione non avrebbe effetto, e i
#    due versi uscirebbero identici: lo strumento accuserebbe di inerzia un
#    harness sano. Nella copia quei percorsi vengono riscritti sulla copia, e lo
#    script stampa **quante** sostituzioni ha fatto.
# 2. **Una mutazione che non combacia** e' il difetto piu' comune (CLAUDE.md,
#    «perl -0pi senza /g»): qui la sostituzione e' una stringa esatta, il
#    conteggio e' obbligatorio e zero occorrenze fermano tutto.
#
# L'albero di lavoro non viene toccato: si copiano i file **tracciati come stanno
# sul disco**, quindi un servizio appena scritto va `git add`-ato prima — che e'
# gia' la regola della trappola «Un ripristino che legge dall'indice».
set -uo pipefail

HARNESS=${1:?serve il percorso del file .ts da eseguire}
BERSAGLIO=${2:?serve il file da mutare, relativo alla radice}
VECCHIO=${3:?serve il file col testo vecchio}
NUOVO=${4:?serve il file col testo nuovo}

ROOT=${CLAUDE_PROJECT_DIR:-$(cd "$(dirname "$0")/../../.." && pwd)}
QUI=$(cd "$(dirname "$0")" && pwd)
RUN="$QUI/../prova-servizio/run.sh"

cd "$ROOT" || exit 1
[ -f "$HARNESS" ] || { echo "non trovo l'harness: $HARNESS" >&2; exit 1; }
[ -f "$BERSAGLIO" ] || { echo "non trovo il file da mutare: $BERSAGLIO" >&2; exit 1; }
[ -f "$VECCHIO" ] && [ -f "$NUOVO" ] || { echo "servono due file col testo vecchio e nuovo" >&2; exit 1; }
[ -x "$RUN" ] || { echo "non trovo run.sh di prova-servizio: $RUN" >&2; exit 1; }

BASE=$(mktemp -d "${TMPDIR:-/tmp}/verso-rotto.XXXXXX")
trap 'rm -rf "$BASE"' EXIT

for verso in sano rotto; do
  mkdir -p "$BASE/$verso"
  # I file tracciati **come stanno sul disco**, non come stanno in HEAD.
  git ls-files -z | tar --null -T - -cf - | tar -xf - -C "$BASE/$verso" || exit 1
  ln -s "$ROOT/node_modules" "$BASE/$verso/node_modules"
  # L'harness entra nella copia, e i suoi percorsi assoluti puntano alla copia.
  python3 - "$HARNESS" "$BASE/$verso/harness-verso-rotto.ts" "$ROOT" "$BASE/$verso" <<'PY'
import io, sys
sorgente, destinazione, vecchia, nuova = sys.argv[1:5]
testo = io.open(sorgente, encoding='utf-8').read()
quante = testo.count(vecchia)
io.open(destinazione, 'w', encoding='utf-8').write(testo.replace(vecchia, nuova))
print('  percorsi riscritti verso la copia: %d' % quante, file=sys.stderr)
PY
done

echo "== mutazione su rotto/$BERSAGLIO"
python3 - "$BASE/rotto/$BERSAGLIO" "$VECCHIO" "$NUOVO" <<'PY'
import io, sys
percorso, vecchio, nuovo = sys.argv[1:4]
testo = io.open(percorso, encoding='utf-8').read()
v = io.open(vecchio, encoding='utf-8').read()
n = io.open(nuovo, encoding='utf-8').read()
quante = testo.count(v)
print('  occorrenze sostituite: %d' % quante)
if quante == 0:
    print('  FERMO: la mutazione non combacia, quindi il verso rotto non esiste.')
    raise SystemExit(2)
io.open(percorso, 'w', encoding='utf-8').write(testo.replace(v, n))
PY
[ $? -eq 0 ] || exit 2

for verso in sano rotto; do
  echo "== verso $verso"
  CLAUDE_PROJECT_DIR="$BASE/$verso" bash "$RUN" "$BASE/$verso/harness-verso-rotto.ts" \
    > "$BASE/$verso.out" 2> "$BASE/$verso.err"
  echo "  uscita $?, $(wc -l < "$BASE/$verso.out") righe"
done

if diff -q "$BASE/sano.out" "$BASE/rotto.out" >/dev/null; then
  echo
  echo "SOSPETTA: i due versi stampano la stessa cosa."
  echo "L'harness non sta misurando quello che la mutazione cambia — e coi numeri"
  echo "giusti sembrerebbe una prova riuscita. Prima di crederci: la mutazione ha"
  echo "toccato la riga che il servizio esegue davvero? L'harness chiama il"
  echo "servizio o rifa' il suo lavoro a mano?"
  echo
  echo "--- uscita (identica nei due versi)"
  head -20 "$BASE/sano.out"
  exit 1
fi

echo
echo "I due versi differiscono: l'harness vede la mutazione."
echo "--- sano | rotto"
diff -u "$BASE/sano.out" "$BASE/rotto.out" | tail -n +3
exit 0
