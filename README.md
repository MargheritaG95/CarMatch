# Quiz Auto d'Epoca filtrato

Questa versione cerca di evitare:

- loghi e stemmi;
- disegni e schemi tecnici;
- pubblicità e brochure;
- interni, motori e telai;
- modellini e giocattoli;
- rendering e schermate di videogiochi;
- repliche dichiarate nei metadati;
- auto prive di un anno storico verificabile.

## Avvio

1. Estrai lo ZIP.
2. Mantieni `index.html`, `style.css` e `app.js` nella stessa cartella.
3. Apri `index.html` in Chrome, Edge, Firefox o Safari.
4. Premi **Nuova partita**.

Serve una connessione internet per interrogare Wikidata e Wikimedia Commons.

## Come funziona il filtro

1. Wikidata restituisce soltanto modelli classificati come automobili.
2. L'anno deve essere compreso tra il 1920 e 2000 o quello scelto.
3. Wikimedia Commons restituisce MIME, dimensioni, categorie e metadati.
4. Il codice accetta JPEG, PNG o WebP di almeno 700 × 400 pixel.
5. Nome, descrizione e categorie devono contenere marca/modello o termini automobilistici.
6. Le immagini contenenti parole sospette vengono scartate.
7. Se una fotografia non viene caricata, la domanda viene sostituita.

## Limite

I metadati online non permettono di distinguere con certezza assoluta una vettura originale da una replica non dichiarata. Per un controllo editoriale totale, aggiungi fotografie approvate manualmente a `FALLBACK_CARS` in `app.js`.
