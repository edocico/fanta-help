---
name: chiudi-giro
description: Il perimetro e la regola di arresto di un giro di correzione dopo una revisione. Usare quando i rilievi di una revisione sono stati corretti e si sta per rivedere la correzione, o quando un ciclo «correggi, ri-rivedi, correggi» ha già fatto due giri e il conteggio dei rilievi non scende.
version: 0.1.0
---

# Chiudere un giro di correzione

`/chiudi-fase` dice come si chiude una fase. Questa dice come si chiude il
**giro** che segue una revisione, che è il posto dove si perde più tempo: un
rilievo verificato non rende verificata la sua toppa, e la toppa scrive testo
nuovo che nessuno ha ancora guardato.

**Il caso vero, misurato.** La chiusura della fase 10 ha fatto tre giri in ciclo
automatico: **14, 9 e 9** rilievi confermati, senza convergere, e il terzo ne
conteneva uno *Important scritto dal giro stesso* — un commento ristretto per
diventare vero, e diventato falso in un altro modo. Le due lenti ne hanno dati
sedici ciascuna; i blocchi vecchi del piano ne spiegavano sei; il terzo giro ha
cambiato 140 righe contro le 263 del secondo e ha dato lo stesso numero. Il
ciclo si è fermato quando è cambiato il **criterio**, non quando i revisori sono
migliorati.

## Le due regole

**1. Il perimetro è il diff del giro più le copie delle frasi che il giro ha
cambiato.** Nient'altro. La deriva che c'era prima va nel ledger come debito,
con la riga, e non nel giro dopo: una lente che rivede l'intero piano trova
sempre qualcosa, e ogni cosa trovata fa scrivere altro testo.

**2. Si corregge solo una frase falsa.** Imprecisioni, stile, a capo, frasi vere
ma migliorabili: nel ledger. La regola si **dichiara prima** di far partire il
controllo, non dopo aver visto i rilievi — altrimenti è una scusa e non un
criterio.

## Procedura

1. **Dichiara la base.** Uno sha, non un ramo. Ogni agente che dispacci misura da
   sé quanti commit ci sono sopra quella base invece di ricevere uno sha già
   masticato: uno sha che viaggia da un agente all'altro non si inoltra, si
   rimisura.
2. **Correggi alla sorgente e in tutte le copie.** Per ogni frase che cambi:
   `git grep -n -F` di un frammento distintivo **prima**, per trovare chi la
   ricopia; poi la correzione; poi lo stesso grep, che deve dare zero. Le copie
   nei piani si riestraggono dal codice per ancora, mai a mano. Il hook
   `copia-piano` avvisa mentre scrivi.
3. **Misura ogni frase nuova prima del commit**, come quella che sostituisce.
   Qui nascono i rilievi del giro dopo: nella fase 10 due Important erano misure
   vere **estese di un passo** — «anche `electron-updater`», «anche attraverso
   `openDb()`» — nessuna delle due misurata.
4. **Preferisci togliere o restringere ad aggiungere.** Una frase in meno non può
   essere falsa. Il conteggio delle righe cambiate è il miglior indicatore di
   quanti rilievi produrrà il giro.
5. **Un controllo solo, in sola lettura, con la regola scritta nel prompt.**
   Chiedi frasi false, e chiedi che i Minor arrivino separati, in una lista che
   va nel ledger. Ogni rilievo passa a un verificatore avversario che **esegue**.
6. **Chiudi.** Se restano zero frasi false, il giro è chiuso anche se la lista
   dei Minor non è vuota. Scrivila nel ledger sotto «Debiti dichiarati», con
   file e riga, e dillo nel rapporto: un elenco di verifiche senza il suo buco è
   indistinguibile da un elenco completo.

## Il segnale da guardare

**Il conteggio che non scende.** Due giri con lo stesso numero di rilievi non
vogliono dire che il codice è pieno di difetti: vogliono dire che il giro sta
producendo il proprio lavoro. Quando succede, la risposta non è un giro più
accurato — è questo perimetro e questa regola.
