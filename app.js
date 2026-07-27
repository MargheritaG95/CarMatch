"use strict";

const WIKIDATA_ENDPOINT = "https://query.wikidata.org/sparql";
const COMMONS_ENDPOINT = "https://commons.wikimedia.org/w/api.php";

const MIN_YEAR = 1920;
const MIN_IMAGE_WIDTH = 700;
const MIN_IMAGE_HEIGHT = 400;
const MAX_CANDIDATES_TO_VALIDATE = 140;
const TARGET_VALIDATED_CARS = 65;

const FORBIDDEN_TERMS = [
  "logo", "emblem", "badge", "crest", "symbol",
  "drawing", "illustration", "diagram", "blueprint",
  "technical drawing", "schema", "sketch", "poster",
  "brochure", "advertisement", "catalogue", "manual",
  "toy", "model car", "scale model", "miniature",
  "video game", "screenshot", "render", "concept art",
  "interior", "dashboard", "steering wheel", "engine",
  "motor", "chassis", "wreck", "crash", "replica",
  "kit car", "slot car", "diecast", "lego", "hot wheels"
];

const REQUIRED_CONTEXT_TERMS = [
  "automobile", "car", "vehicle", "motorcar",
  "voiture", "auto", "coche", "wagen"
];

/*
  Archivio di emergenza (1920-2000).
  Questi URL usano Special:FilePath di Wikimedia Commons.
*/
const FALLBACK_CARS = [
  ["Alfa Romeo", "8C 2900B", 1937, "Alfa Romeo 8C 2900B Lungo Berlinetta Touring 1938.jpg"],
  ["Aston Martin", "DB5", 1963, "Aston Martin DB5.jpg"],
  ["BMW", "507", 1956, "BMW 507.jpg"],
  ["Bugatti", "Type 35", 1924, "Bugatti Type 35.jpg"],
  ["Chevrolet", "Corvette C1", 1953, "1953 Chevrolet Corvette.jpg"],
  ["Citroën", "DS", 1955, "Citroen DS.jpg"],
  ["Citroën", "Traction Avant", 1934, "Citroen Traction Avant.jpg"],
  ["Datsun", "240Z", 1969, "Datsun 240Z.jpg"],
  ["Ferrari", "250 GTO", 1962, "Ferrari 250 GTO.jpg"],
  ["Fiat", "500", 1957, "Fiat 500.jpg"],
  ["Ford", "Model T", 1908, "Ford Model T.jpg"],
  ["Ford", "Mustang", 1964, "1965 Ford Mustang.jpg"],
  ["Jaguar", "E-Type", 1961, "Jaguar E-Type.jpg"],
  ["Jaguar", "XK120", 1948, "Jaguar XK120.jpg"],
  ["Lamborghini", "Miura", 1966, "Lamborghini Miura.jpg"],
  ["Lancia", "Aurelia", 1950, "Lancia Aurelia.jpg"],
  ["Lotus", "Elan", 1962, "Lotus Elan.jpg"],
  ["Maserati", "Ghibli", 1967, "Maserati Ghibli.jpg"],
  ["Mercedes-Benz", "300 SL", 1954, "Mercedes-Benz 300 SL.jpg"],
  ["MG", "MGB", 1962, "MG MGB.jpg"],
  ["Mini", "Cooper", 1961, "Mini Cooper.jpg"],
  ["Porsche", "356", 1948, "Porsche 356.jpg"],
  ["Porsche", "911", 1964, "Porsche 911.jpg"],
  ["Renault", "Alpine A110", 1961, "Alpine A110.jpg"],
  ["Rolls-Royce", "Silver Ghost", 1906, "Rolls-Royce Silver Ghost.jpg"],
  ["Shelby", "Cobra", 1962, "AC Cobra.jpg"],
  ["Toyota", "2000GT", 1967, "Toyota 2000GT.jpg"],
  ["Triumph", "TR6", 1968, "Triumph TR6.jpg"],
  ["Volkswagen", "Maggiolino", 1938, "VW Beetle.jpg"],
  ["Volvo", "P1800", 1961, "Volvo P1800.jpg"]
].map(([make, model, year, file]) => ({
  make,
  model,
  year,
  image: `https://commons.wikimedia.org/wiki/Special:FilePath/${encodeURIComponent(file)}`,
  imagePage: `https://commons.wikimedia.org/wiki/File:${encodeURIComponent(file.replace(/ /g, "_"))}`,
  source: "Archivio di riserva Wikimedia Commons",
  validated: true
}));

const elements = {
  newGame: document.querySelector("#new-game"),
  questionCount: document.querySelector("#question-count"),
  maxYear: document.querySelector("#max-year"),
  questionMode: document.querySelector("#question-mode"),
  progress: document.querySelector("#progress"),
  database: document.querySelector("#database"),
  score: document.querySelector("#score"),
  image: document.querySelector("#car-image"),
  loading: document.querySelector("#loading"),
  credit: document.querySelector("#photo-credit"),
  question: document.querySelector("#question"),
  answers: document.querySelector("#answers"),
  feedback: document.querySelector("#feedback"),
  next: document.querySelector("#next-question"),
  skip: document.querySelector("#skip-question")
};

const state = {
  cars: [],
  deck: [],
  currentIndex: 0,
  score: 0,
  answered: false,
  mode: "model",
  brokenImages: new Set()
};

function shuffle(items) {
  const copy = [...items];

  for (let index = copy.length - 1; index > 0; index -= 1) {
    const randomIndex = Math.floor(Math.random() * (index + 1));
    [copy[index], copy[randomIndex]] = [copy[randomIndex], copy[index]];
  }

  return copy;
}

function cleanText(value = "") {
  return String(value)
    .replace(/\s*\([^)]*\)\s*$/, "")
    .replace(/\s+/g, " ")
    .trim();
}

function stripHtml(value = "") {
  const node = document.createElement("div");
  node.innerHTML = value;
  return node.textContent || "";
}

function parseYear(value = "") {
  const match = String(value).match(/^(-?\d{1,4})/);
  return match ? Number(match[1]) : null;
}

function normalize(value = "") {
  return stripHtml(value)
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

function createSparqlQuery(maxYear) {
  return `
    SELECT DISTINCT
      ?car
      ?carLabel
      ?manufacturerLabel
      ?date
      ?image
    WHERE {
      ?car wdt:P31/wdt:P279* wd:Q3231690;
           wdt:P176 ?manufacturer;
           wdt:P18 ?image.

      {
        ?car wdt:P571 ?date.
      }
      UNION
      {
        ?car wdt:P577 ?date.
      }

      FILTER(YEAR(?date) >= 1920)
      FILTER(YEAR(?date) <= ${maxYear})

      SERVICE wikibase:label {
        bd:serviceParam wikibase:language "it,en".
      }
    }
    LIMIT 1000
  `;
}

async function fetchJson(url, options = {}, timeoutMs = 18000) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetch(url, {
      ...options,
      signal: controller.signal
    });

    if (!response.ok) {
      throw new Error(`Richiesta non riuscita: ${response.status}`);
    }

    return await response.json();
  } finally {
    clearTimeout(timeout);
  }
}

async function loadWikidataCandidates(maxYear) {
  const url = new URL(WIKIDATA_ENDPOINT);
  url.searchParams.set("query", createSparqlQuery(maxYear));
  url.searchParams.set("format", "json");

  const payload = await fetchJson(url, {
    headers: {
      Accept: "application/sparql-results+json"
    }
  }, 25000);

  const cars = [];
  const seen = new Set();

  for (const row of payload.results.bindings) {
    const make = cleanText(row.manufacturerLabel?.value);
    const model = cleanText(row.carLabel?.value);
    const year = parseYear(row.date?.value);
    const image = row.image?.value;
    const source = row.car?.value;

    if (!make || !model || !year || !image) {
      continue;
    }

    if (year < MIN_YEAR || year > maxYear) {
      continue;
    }

    if (make.toLowerCase() === model.toLowerCase()) {
      continue;
    }

    const key = `${make}|${model}`.toLowerCase();

    if (seen.has(key)) {
      continue;
    }

    seen.add(key);
    cars.push({
      make,
      model,
      year,
      originalImage: image,
      source
    });
  }

  return shuffle(cars);
}

function getCommonsFileName(imageUrl) {
  try {
    const decoded = decodeURIComponent(imageUrl);
    const fileName = decoded.substring(decoded.lastIndexOf("/") + 1);
    return fileName.replace(/_/g, " ");
  } catch {
    return "";
  }
}

function buildCommonsInfoUrl(fileName) {
  const url = new URL(COMMONS_ENDPOINT);

  url.searchParams.set("origin", "*");
  url.searchParams.set("action", "query");
  url.searchParams.set("format", "json");
  url.searchParams.set("formatversion", "2");
  url.searchParams.set("titles", `File:${fileName}`);
  url.searchParams.set("prop", "imageinfo|categories");
  url.searchParams.set(
    "iiprop",
    "url|mime|size|mediatype|extmetadata"
  );
  url.searchParams.set("iiurlwidth", "1200");
  url.searchParams.set("cllimit", "100");

  return url;
}

function imageLooksRelevant(fileName, categories, metadata, car) {
  const searchableText = normalize([
    fileName,
    metadata.ImageDescription?.value,
    metadata.ObjectName?.value,
    metadata.Categories?.value,
    ...categories
  ].filter(Boolean).join(" "));

  if (FORBIDDEN_TERMS.some(term => searchableText.includes(normalize(term)))) {
    return false;
  }

  const make = normalize(car.make);
  const modelWords = normalize(car.model)
    .split(/\s+/)
    .filter(word => word.length >= 3 && !/^\d+$/.test(word));

  const mentionsMake = searchableText.includes(make);
  const modelMatches = modelWords.filter(word => searchableText.includes(word));
  const mentionsVehicle = REQUIRED_CONTEXT_TERMS.some(term =>
    searchableText.includes(term)
  );

  /*
    Accetta quando:
    - la marca è citata e almeno una parte significativa del modello è citata;
    - oppure marca/modello sono citati e il contesto indica un veicolo.
  */
  return (
    (mentionsMake && modelMatches.length >= 1) ||
    ((mentionsMake || modelMatches.length >= 2) && mentionsVehicle)
  );
}

async function validateCommonsImage(car) {
  const fileName = getCommonsFileName(car.originalImage);

  if (!fileName) {
    return null;
  }

  const payload = await fetchJson(buildCommonsInfoUrl(fileName), {}, 15000);
  const page = payload?.query?.pages?.[0];
  const info = page?.imageinfo?.[0];

  if (!info) {
    return null;
  }

  const metadata = info.extmetadata || {};
  const categories = (page.categories || []).map(item => item.title || "");

  if (!["image/jpeg", "image/png", "image/webp"].includes(info.mime)) {
    return null;
  }

  if ((info.width || 0) < MIN_IMAGE_WIDTH) {
    return null;
  }

  if ((info.height || 0) < MIN_IMAGE_HEIGHT) {
    return null;
  }

  if (!imageLooksRelevant(fileName, categories, metadata, car)) {
    return null;
  }

  return {
    ...car,
    image: info.thumburl || info.url,
    imagePage: info.descriptionurl || car.originalImage,
    artist: stripHtml(metadata.Artist?.value || "Autore non indicato"),
    license: stripHtml(
      metadata.LicenseShortName?.value ||
      metadata.UsageTerms?.value ||
      "Licenza indicata nella pagina del file"
    ),
    validated: true
  };
}

async function validateCandidates(candidates) {
  const selected = candidates.slice(0, MAX_CANDIDATES_TO_VALIDATE);
  const validCars = [];

  /*
    Piccoli gruppi riducono il rischio di sovraccaricare Wikimedia Commons.
  */
  for (let start = 0; start < selected.length; start += 4) {
    const batch = selected.slice(start, start + 4);

    elements.loading.textContent =
      `Verifica fotografie: ${Math.min(start + batch.length, selected.length)} ` +
      `su ${selected.length}. Auto accettate: ${validCars.length}.`;

    const results = await Promise.all(
      batch.map(async car => {
        try {
          return await validateCommonsImage(car);
        } catch (error) {
          console.warn("Foto scartata:", car.model, error);
          return null;
        }
      })
    );

    validCars.push(...results.filter(Boolean));

    if (validCars.length >= TARGET_VALIDATED_CARS) {
      break;
    }
  }

  return validCars;
}

function chooseQuestionMode(car) {
  const selected = elements.questionMode.value;

  if (selected !== "mixed") {
    return selected;
  }

  const modes = ["model", "make"];

  if (car.year) {
    modes.push("year");
  }

  return modes[Math.floor(Math.random() * modes.length)];
}

function answerValue(car, mode) {
  if (mode === "make") {
    return car.make;
  }

  if (mode === "year") {
    return String(car.year);
  }

  return `${car.make} ${car.model}`;
}

function questionText(mode) {
  if (mode === "make") {
    return "Qual è la marca dell'auto nella fotografia?";
  }

  if (mode === "year") {
    return "In quale anno è stato introdotto questo modello?";
  }

  return "Qual è il modello esatto dell'auto nella fotografia?";
}

function createOptions(correctCar, mode) {
  const correct = answerValue(correctCar, mode);

  const candidates = state.cars.filter(car => {
    const value = answerValue(car, mode);

    if (!value || value === correct) {
      return false;
    }

    if (mode === "year") {
      return Boolean(car.year);
    }

    if (mode === "model" && correctCar.year && car.year) {
      return Math.abs(car.year - correctCar.year) <= 15;
    }

    return true;
  });

  const wrong = [];

  for (const car of shuffle(candidates)) {
    const value = answerValue(car, mode);

    if (!wrong.includes(value)) {
      wrong.push(value);
    }

    if (wrong.length === 2) {
      break;
    }
  }

  if (mode === "year" && wrong.length < 2) {
    for (const difference of shuffle([-10, -7, -5, -3, 3, 5, 7, 10])) {
      const value = String(correctCar.year + difference);

      if (value !== correct && !wrong.includes(value)) {
        wrong.push(value);
      }

      if (wrong.length === 2) {
        break;
      }
    }
  }

  return shuffle([correct, ...wrong.slice(0, 2)]);
}

function renderCredit(car) {
  const parts = [];

  if (car.artist) {
    parts.push(`Foto: ${car.artist}`);
  }

  if (car.license) {
    parts.push(car.license);
  }

  const text = parts.length
    ? parts.join(" · ")
    : "Fonte fotografica: Wikimedia Commons";

  elements.credit.innerHTML =
    `${text} · <a href="${car.imagePage}" target="_blank" ` +
    `rel="noopener noreferrer">pagina originale</a>`;
}

function renderAnswerButtons(car) {
  elements.answers.innerHTML = "";

  const correct = answerValue(car, state.mode);

  for (const option of createOptions(car, state.mode)) {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = option;
    button.dataset.correct = String(option === correct);

    button.addEventListener("click", () => {
      selectAnswer(button, option, correct, car);
    });

    elements.answers.appendChild(button);
  }
}

function renderQuestion() {
  state.answered = false;

  const car = state.deck[state.currentIndex];

  if (!car) {
    showResult();
    return;
  }

  state.mode = chooseQuestionMode(car);

  elements.progress.textContent =
    `Domanda ${state.currentIndex + 1} di ${state.deck.length}`;

  elements.score.textContent = `Punteggio: ${state.score}`;
  elements.question.textContent = questionText(state.mode);
  elements.answers.innerHTML = "";
  elements.feedback.textContent = "";
  elements.credit.textContent = "";
  elements.next.hidden = true;
  elements.skip.hidden = true;

  elements.image.hidden = true;
  elements.loading.hidden = false;
  elements.loading.textContent = "Controllo e caricamento della fotografia...";

  elements.image.onload = () => {
    elements.loading.hidden = true;
    elements.image.hidden = false;
    elements.skip.hidden = true;
    renderCredit(car);
    renderAnswerButtons(car);
  };

  elements.image.onerror = () => {
    state.brokenImages.add(car.image);
    elements.image.hidden = true;
    elements.loading.hidden = false;
    elements.loading.textContent =
      "La fotografia non è stata caricata. Puoi saltarla senza perdere punti.";
    elements.skip.hidden = false;
  };

  elements.image.alt = "Automobile d'epoca reale da riconoscere";
  elements.image.src = car.image;
}

function selectAnswer(button, selected, correct, car) {
  if (state.answered) {
    return;
  }

  state.answered = true;
  const isCorrect = selected === correct;

  if (isCorrect) {
    state.score += 1;
  }

  elements.score.textContent = `Punteggio: ${state.score}`;

  for (const answerButton of elements.answers.children) {
    answerButton.disabled = true;

    if (answerButton.dataset.correct === "true") {
      answerButton.classList.add("correct");
    }
  }

  if (!isCorrect) {
    button.classList.add("wrong");
  }

  const detail = `${car.make} ${car.model}, ${car.year}.`;

  elements.feedback.innerHTML = isCorrect
    ? `<strong>Corretto.</strong> ${detail}`
    : `<strong>Risposta sbagliata.</strong> La risposta corretta è ${correct}. ${detail}`;

  elements.next.textContent =
    state.currentIndex === state.deck.length - 1
      ? "Mostra il risultato"
      : "Prossima domanda";

  elements.next.hidden = false;
}

function skipQuestion() {
  state.deck.splice(state.currentIndex, 1);

  const replacement = state.cars.find(car =>
    !state.deck.includes(car) &&
    !state.brokenImages.has(car.image)
  );

  if (replacement) {
    state.deck.push(replacement);
  }

  if (state.currentIndex >= state.deck.length) {
    showResult();
  } else {
    renderQuestion();
  }
}

function showResult() {
  elements.progress.textContent = "Partita completata";
  elements.question.textContent =
    `Hai ottenuto ${state.score} punti su ${state.deck.length}.`;

  elements.answers.innerHTML = "";
  elements.credit.textContent = "";
  elements.image.hidden = true;
  elements.loading.hidden = false;
  elements.loading.textContent = "Partita conclusa.";
  elements.skip.hidden = true;

  elements.feedback.innerHTML =
    state.score >= state.deck.length * 0.8
      ? "<strong>Ottimo risultato: sei un esperto di auto storiche.</strong>"
      : "<strong>Partita terminata.</strong> Genera una nuova partita per riprovare.";

  elements.next.textContent = "Genera una nuova partita";
  elements.next.hidden = false;
}

function nextQuestion() {
  if (state.currentIndex >= state.deck.length - 1) {
    showResult();
    return;
  }

  state.currentIndex += 1;
  renderQuestion();
}

async function startGame() {
  elements.newGame.disabled = true;
  elements.next.hidden = true;
  elements.skip.hidden = true;
  elements.answers.innerHTML = "";
  elements.feedback.textContent = "";
  elements.image.hidden = true;
  elements.loading.hidden = false;
  elements.loading.textContent =
    "Recupero dei modelli storici da Wikidata...";

  const maxYear = Number(elements.maxYear.value);
  let validCars = [];

  try {
    const candidates = await loadWikidataCandidates(maxYear);

    if (!candidates.length) {
      throw new Error("Nessun modello storico trovato.");
    }

    validCars = await validateCandidates(candidates);
  } catch (error) {
    console.warn(error);
  }

  const fallbackForPeriod = FALLBACK_CARS.filter(car => car.year <= maxYear);

  /*
    Se il filtro automatico produce pochi risultati, completa il database
    con le fotografie dell'archivio controllato.
  */
  const merged = [...validCars];

  for (const fallback of fallbackForPeriod) {
    const exists = merged.some(car =>
      car.make === fallback.make && car.model === fallback.model
    );

    if (!exists) {
      merged.push(fallback);
    }
  }

  state.cars = shuffle(merged);
  state.brokenImages.clear();

  const requestedCount = Number(elements.questionCount.value);
  const count = Math.min(requestedCount, state.cars.length);

  state.deck = state.cars.slice(0, count);
  state.currentIndex = 0;
  state.score = 0;
  state.answered = false;

  elements.database.textContent = `Auto validate: ${state.cars.length}`;
  elements.newGame.disabled = false;

  if (state.deck.length < 3) {
    elements.loading.textContent =
      "Non ci sono abbastanza fotografie valide per creare il quiz.";
    return;
  }

  renderQuestion();
}

elements.newGame.addEventListener("click", startGame);

elements.next.addEventListener("click", () => {
  if (elements.next.textContent === "Genera una nuova partita") {
    startGame();
  } else {
    nextQuestion();
  }
});

elements.skip.addEventListener("click", skipQuestion);
