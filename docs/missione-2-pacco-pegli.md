# Seconda missione — «Il pacco di Piazza Pegli»

Design approvato da Andrea (2026-12-15). Implementazione locale in
`client/src/mission2.ts`, screenshot prima di pubblicare.

## Storia

Finita la prima missione (volo), la compagna più vicina (Lisanna di default,
altrimenti Valeria/Elena/Sara con battute proprie) viene incontro al giocatore,
nervosa. Suo cugino, che lavora sulle barche al porto, ha trovato un pacco
sigillato nascosto sotto una panchina di Piazza Pegli: nastro nero, un sigillo
con una stella, nessun nome. Da giorni in paese si parla di soldi segnati
spariti da un furgone portavalori attraccato col traghetto. Il cugino non vuole
toccarlo più del necessario e le ha chiesto di portarlo ai Carabinieri senza
aprirlo. Lei non vuole andarci da sola e in paese, in scooter, si perde.

1. **Lo scooter** — si va insieme a prendere lo scooter sul lungomare
   (fila scooter del Napoleone, 3433.9, −685.5, veicolo parcheggiato reale napoleone3). Il giocatore guida, lei sale dietro
   e si tiene. Insegna: salire su un mezzo, passeggero, navigatore.
2. **Piazza Pegli** (3241.5, −342.5) — il pacco è sotto la panchina, visibile.
   Si scende, si raccoglie con E, resta in mano/in grembo, sigillato. C'è il
   pulsante tentazione «Apri il pacco»: lei lo impedisce, con battute diverse
   a ogni tentativo.
3. **I Carabinieri** — Stazione di Carloforte, **Via Salvo D'Acquisto 54**
   (coordinate reali 39.149422, 8.306373 → gioco 3313.9, −1087.4; fonti:
   Comune di Carloforte e indice IPA, cercate il 2026-12-15). Insegna
   procedurale «CARABINIERI» e un carabiniere in divisa fuori dalla stazione.
   Durante il tragitto arrivano messaggi strani sul telefono di lei:
   «Non fermarti», «Non dire chi te l'ha dato», «Se ti segue una macchina
   grigia, gira al porto». Nessuna macchina grigia compare: o è paranoia, o no.
4. **Lo scambio** — il carabiniere prende il pacco, lo pesa in mano, guarda
   lei: «Questo non è quello che stavamo aspettando.» Poi consegna un secondo
   pacco, identico ma più leggero, nastro chiaro: «Buttatelo in mare vicino
   all'eliporto. Nessuno deve vederlo galleggiare.» Nessuna spiegazione.
5. **Il mare** — diga/eliporto (3796, −835). Si scende, si lancia il pacco
   con E: parabola, schizzo, affonda. Lei: «Non so se abbiamo aiutato i
   Carabinieri o i ladri.»
6. **Il bar** — Bar Napoleone, tavolo fisso degli NPC: lei si siede davvero
   (sequenza bar esistente), il giocatore si siede di fronte con E, caffè,
   battute finali diverse secondo come ha guidato. Missione completata,
   salvata per profilo; sblocca in prospettiva la missione fenicottero (#247).

## Regole

- Personale e locale come la missione volo: compagna copia locale, pacco e
  carabiniere solo su questo client, niente dati agli altri giocatori.
- Proposta solo a giocatore libero, dopo la missione volo (o a chi l'ha già
  fatta in passato); «Più tardi» rimanda di 10 minuti, senza insistere.
- Nessun fallimento duro: cadute, urti, strada sbagliata, morte o abbandono
  fanno riprendere dalla tappa corrente (checkpoint per tappa, in memoria;
  il completamento è persistente in localStorage per profilo).
- Timer generoso solo come valutazione finale (guida prudente / spericolata /
  da incubo), mai come scadenza.
- Reazioni: velocità alta, urto, caduta, direzione sbagliata, lentezza,
  tentativo di aprire il pacco, guida pulita. Ogni compagna ha voce propria:
  Lisanna organizzata e ironica, Valeria istintiva e marina, Elena calma e
  precisa (conosce le scorciatoie), Sara meccanica (commenta lo scooter).
- HUD obiettivo con freccia e distanza, dialoghi in pannello + chat, pacco
  visibile in mano, navigatore impostato a ogni tappa.

## Modelli e animazioni (procedurali, nessuna licenza)

- Pacco prova: scatola carta da pacchi, nastro nero a croce, sigillo rosso
  con stella (canvas). Copia: stessa forma, carta più chiara, nastro chiaro,
  nessun sigillo — si deve notare lo scambio.
- Insegna Carabinieri: palo + pannello blu con scritta e stella (canvas).
- Carabiniere: personaggio del gioco con tinta divisa scura + berretto
  procedurale con visiera e banda rossa.
- Animazioni riusate: `scooter_ride` per la passeggera (si tiene, si spaventa
  con emote), sit al bar, wave; lancio del pacco con parabola + anelli di
  schizzo + gocce, affondamento con dissolvenza. Tazza sul tavolo al bar.
