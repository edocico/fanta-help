---
name: verso-rotto
description: Esegue un harness di /prova-servizio nei due versi — con e senza una mutazione — e rifiuta l'esito se le due uscite coincidono. Usare dopo aver scritto un harness che prova un servizio, prima di credere ai numeri che stampa, e ogni volta che una prova "riesce" al primo colpo.
version: 0.1.0
---

# Provare l'harness, non solo il servizio

`/muta` esiste perché un test verde non dice se protegge qualcosa. Un harness ha
lo stesso bisogno, e fino a oggi non aveva l'equivalente — il `CLAUDE.md` lo dice
per nome nella riga «Un harness eseguito in un verso solo».

**Il caso vero.** L'harness che provava il `DELETE` delle statistiche stampava i
numeri giusti eseguendo un `DELETE` scritto a mano invece di quello del servizio.
Li avrebbe stampati identici col codice rotto. Si è visto solo rimettendo la riga
vecchia e guardando le tre stagioni storiche andare a `0 0 0`, cioè 893 righe di
storico. Il numero che vale è quello del **verso rotto**: quello giusto lo stampa
anche una prova che non prova niente.

## Uso

```
bash .claude/skills/verso-rotto/due-versi.sh <harness.ts> <file da mutare> <vecchio.txt> <nuovo.txt>
```

`vecchio.txt` e `nuovo.txt` contengono il testo **esatto**, non un'espressione
regolare: la mutazione è una sostituzione di stringa, e se non combacia lo script
si ferma con uscita 2 invece di dichiararla riuscita. È la trappola «`perl -0pi`
senza `/g`», tolta di mezzo per costruzione.

Tre esiti, e vanno letti così:

| uscita | cosa vuol dire |
|---|---|
| 0 | le due uscite differiscono: l'harness **vede** la mutazione, e i suoi numeri valgono |
| 1 | **SOSPETTA**: uscite identiche. L'harness non misura ciò che la mutazione cambia |
| 2 | la mutazione non combacia: il verso rotto non è mai esistito |

## Cosa fa, e perché così

Costruisce due copie dell'albero — `sano` e `rotto` — dai file **tracciati come
stanno sul disco**, applica la mutazione solo alla seconda, esegue lo stesso
harness su tutte e due con `run.sh` di `/prova-servizio` e confronta.

Un servizio appena scritto va `git add`-ato prima, o la copia non lo contiene:
è la stessa ragione della trappola «Un ripristino che legge dall'indice».

**I percorsi assoluti dell'harness vengono riscritti sulla copia.** Il modello di
`/prova-servizio` importa con percorsi assoluti di proposito, perché vive fuori
dall'albero. Copiato tale e quale, importerebbe il codice **vero** anche nel verso
rotto: le due uscite coinciderebbero sempre, e lo strumento accuserebbe di
inerzia un harness sano — un doppione più gentile della cosa che imita, proprio
dentro l'attrezzo che serve a smascherarli. Lo script stampa quante sostituzioni
ha fatto: se dice `0` su un harness che nomina la radice, guarda prima quello.

## Quando l'esito è SOSPETTA

Non è detto che l'harness sia inerte: può essere la mutazione a non toccare la
riga che il servizio esegue davvero. Due domande, in quest'ordine:

1. La riga mutata sta nel percorso che l'harness attraversa? Mettici dentro una
   sentinella — `process.stdout.write` e non `console.log`, che in Vitest non
   compare — e guarda se esce.
2. L'harness chiama il servizio, o rifà il suo lavoro a mano? È il difetto del
   `DELETE` qui sopra, e non si vede leggendo l'harness: si vede solo così.

## Limiti dichiarati

- Copia i file **tracciati**: un file non tracciato non entra nella copia.
- Confronta l'uscita standard. Un harness che scrive solo su stderr, o che
  scrive un file, va confrontato a mano.
- Una mutazione che rompe la compilazione fa fallire il verso rotto invece di
  cambiarne i numeri: l'uscita differisce, quindi lo script dice 0, ma quello che
  hai provato è il compilatore. Guarda le righe, non solo il codice d'uscita.
