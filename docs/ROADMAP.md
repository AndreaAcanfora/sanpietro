# San Pietro — roadmap

Idee e prossimi task per far crescere il gioco, in ordine di priorità. La direzione è
**Carloforte sociale e giocabile**: il valore unico del progetto è l'isola reale 1:1, quindi
le feature devono dare motivi ricorrenti per esplorarla insieme, non trasformarla in uno
sparatutto generico.

Ogni punto ha una issue GitHub collegata; quando un punto è fatto, spuntarlo qui e chiudere
la issue. I dettagli sotto ogni titolo sono il punto di partenza, non una specifica chiusa.

## Priorità alta

- [ ] **1. Trovare gli amici e giocare insieme** ([#127](https://github.com/AndreaAcanfora/sanpietro/issues/127)) *(fatto: manca solo il deploy del server, `cd server && npx wrangler deploy`)*
  - Marker degli altri giocatori su minimappa e mappa grande.
  - Lista giocatori online con distanza, “raggiungi”, invito e link di gruppo.
  - All'avvio si entra nel server globale; in alto nella schermata di caricamento due
    pulsanti: **Nuovo server** (crea un server privato con codice da condividere) e
    **Join** (entra in un server privato con il codice di un amico).
  - Nei server privati si può cambiare l'orario (giorno/notte) per tutti i presenti.
  - Emote, sedersi su panchine e ai tavolini, indicare un punto, foto di gruppo.
  - Modalità pacifica, o PvP solo in zone/modalità dedicate: chi esplora con amici non
    deve essere costretto alla sparatoria.

- [ ] **2. Gare in auto** ([#128](https://github.com/AndreaAcanfora/sanpietro/issues/128))
  Fisica, passeggeri, controller e volante ci sono già: è la feature con il miglior
  rapporto impatto/sforzo.
  - Percorsi con checkpoint: Carloforte–Capo Sandalo, lungomare, salita panoramica, sterrato.
  - Cronometro, miglior tempo personale, ghost, classifica persistente, gare multiplayer
    sincronizzate con partenza insieme.
  - Penalità per i tagli, respawn sul percorso.
  - In seguito: scooter e biciclette, più adatti alle vie strette del centro.

- [ ] **3. Esplorazione con obiettivi** ([#129](https://github.com/AndreaAcanfora/sanpietro/issues/129))
  159 luoghi teleportabili, ma solo 3 POI veri sulla mappa.
  - Scheda per ogni luogo: nome, foto reale, breve storia, scoperto/non scoperto.
  - Caccia al tesoro giornaliera e tour fotografici (“fotografa il faro al tramonto”,
    “raggiungi cinque cale”).
  - Waypoint e navigazione stradale sulla mappa, non solo teletrasporto.
  - Album personale e progressione salvata nell'account (oggi conserva solo nome e
    personaggio).

- [ ] **4. Sparatoria più strutturata** ([#130](https://github.com/AndreaAcanfora/sanpietro/issues/130))
  Il server già conta uccisioni e morti; manca la parte competitiva visibile.
  - Tabellone punteggi, kill feed, round a tempo, squadre.
  - “Conquista la piazza” o cattura la bandiera tra Piazza Pegli, Repubblica e
    Carlo Emanuele III.
  - Ricompense non letali: punti esplorazione, colori auto/personaggi, titoli.

## Mondo più vivo

- [ ] **5. Audio ambientale procedurale** ([#131](https://github.com/AndreaAcanfora/sanpietro/issues/131))
  Mare vicino alla costa, gabbiani al porto, vento tra i pini, cicale in campagna,
  campane di San Carlo, rumori dei bar in piazza, pioggia. Oggi ci sono soprattutto
  auto, pistola e voce.

- [ ] **6. Meteo sincronizzato** ([#132](https://github.com/AndreaAcanfora/sanpietro/issues/132))
  Maestrale, nuvole, pioggia, nebbia e mare mosso uguali per tutti, collegati al ciclo
  giorno/notte. Il vento muove alberi, bandiere e ombrelloni e increspa il mare; la
  pioggia rende le strade più scivolose.

- [ ] **7. Mezzi marini e traghetto vero** ([#133](https://github.com/AndreaAcanfora/sanpietro/issues/133))
  - Barche guidabili dal porto, con passeggeri e ancoraggio nelle cale.
  - Pesca, immersioni con fauna marina, tesori sommersi.
  - Il traghetto GB Conte parte davvero a orari prestabiliti, con annuncio in banchina.

- [ ] **8. NPC e traffico leggeri** ([#134](https://github.com/AndreaAcanfora/sanpietro/issues/134))
  Pedoni e auto solo nel centro e sulle strade principali, deterministici dal seed del
  server, LOD aggressivo: poche decine di presenze credibili vicino al giocatore.

- [ ] **9. Interni e landmark interattivi** ([#135](https://github.com/AndreaAcanfora/sanpietro/issues/135))
  Chiesa di San Carlo, salita al faro di Capo Sandalo, Torre San Vittorio, tonnara,
  museo, qualche bar/negozio “hero”. Anche 5–10 interni curati danno destinazioni reali
  alle passeggiate.

## UX, mobile e qualità

- [ ] **10. Onboarding e impostazioni** ([#136](https://github.com/AndreaAcanfora/sanpietro/issues/136))
  Tutorial di un minuto, obiettivi iniziali, rimappatura tasti, sensibilità mouse, FOV,
  volumi separati, preset grafici Basso/Medio/Alto/Auto, riduzione del motion sickness,
  interfaccia IT/EN coerente.

- [ ] **11. Modalità foto e condivisione** ([#137](https://github.com/AndreaAcanfora/sanpietro/issues/137))
  Camera libera, nascondi HUD, scelta dell'ora, profondità di campo semplice, link che
  apre il gioco esattamente in quel punto.

- [ ] **12. Caricamento e cache** ([#138](https://github.com/AndreaAcanfora/sanpietro/issues/138))
  Il primo caricamento da 30–60 MB è pesante su mobile: progresso in MB, risparmio dati,
  cache persistente delle tile visitate, prefetch lungo direzione di marcia e strada.

- [ ] **13. Segnalazione bug dentro il gioco** ([#139](https://github.com/AndreaAcanfora/sanpietro/issues/139))
  Pulsante “segnala questo punto”: screenshot, coordinate, ora del gioco, dispositivo e
  FPS allegati a una issue GitHub già compilata.

## Tecnica e scalabilità

- [ ] **14. Interest management multiplayer** ([#140](https://github.com/AndreaAcanfora/sanpietro/issues/140))
  Oggi le pose vanno a tutti: griglia spaziale, aggiornamenti frequenti solo ai vicini,
  radi per chi è lontano sulla mappa, protocollo binario/delta invece di JSON.

- [ ] **15. Moderazione e anti-cheat** ([#141](https://github.com/AndreaAcanfora/sanpietro/issues/141))
  Mute/block/report per chat e voce; limiti a velocità e teletrasporto in PvP e gare;
  validazione server dei checkpoint. Estendere i limiti anti-vandalismo dell'editor.

- [ ] **16. Telemetria e test visivi** ([#142](https://github.com/AndreaAcanfora/sanpietro/issues/142))
  Misure anonime opt-in di FPS, caricamento, dispositivo e crash; screenshot automatici
  in CI da più punti di vista, giorno/notte e mobile; budget per draw call, triangoli e
  peso scaricato, così le ottimizzazioni non regrediscono.

## Ordine consigliato

Amici su mappa e server privati (1) → gare con checkpoint (2) → luoghi da scoprire (3) →
audio ambientale (5) → barche (7). Le prime tre trasformano il sandbox in un gioco con
obiettivi senza perdere ciò che lo rende unico.
