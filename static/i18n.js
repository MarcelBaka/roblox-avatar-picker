// Teksty interfejsu po polsku i angielsku. Nowy język = nowy blok w TEXTS i przycisk w index.html.

const DASHBOARD = "https://create.roblox.com/dashboard/credentials";

const TEXTS = {
  pl: {
    group_id: "ID grupy Roblox",
    load: "Wczytaj",
    ranks: "Rangi do przejrzenia",
    start: "Zacznij przeglądanie",
    everyone: "Wszyscy członkowie",
    default_rank: "domyślna ranga, często puste konta",
    count: "{n}",
    reject: "Odrzuć",
    undo: "Cofnij",
    accept: "Dodaj do gry",
    in_game: "W grze: {n}",
    accepted_empty: "Dodane postacie pojawią się tutaj.",
    export: "Eksportuj do Luau",
    forget_rejected: "Zapomnij odrzuconych ({n})",
    remove: "Usuń {name} z listy",

    welcome: "Wczytaj grupę i wybierz rangi, żeby zacząć.",
    loading_members: "Wczytuję członków…",
    loading_avatar: "Wczytuję avatar…",
    finished: "To już wszyscy z wybranych rang. Zaznacz inne rangi albo wczytaj kolejną grupę.",
    no_preview: "Roblox nie ma podglądu tego avatara.",
    retry: "Spróbuj ponownie",
    back_to_player: "Wróć do gracza",

    notice_no_key: "Render 2D. Podgląd 3D wymaga darmowego klucza Roblox.",
    notice_bad_key: "Render 2D. Roblox odrzucił zapisany klucz.",
    notice_no_model: "Render 2D. Ten avatar nie ma modelu 3D.",
    add_key: "Dodaj klucz",

    key_title: "Klucz do podglądu 3D",
    key_intro: "Od marca 2026 Roblox udostępnia modele 3D tylko z kluczem Open Cloud. Klucz jest darmowy.",
    key_step1: `Otwórz <a href="${DASHBOARD}" target="_blank" rel="noopener">Creator Dashboard, API Keys</a> i kliknij <b>Create API Key</b>.`,
    key_step2: "W <b>Access Permissions</b> dodaj <b>thumbnails</b> z operacją <b>read</b>.",
    key_step3: "Wygeneruj klucz i wklej go poniżej.",
    key_label: "Klucz API",
    key_hint: "Zapisze się w pliku .env na tym komputerze i będzie wysyłany tylko do Robloxa.",
    cancel: "Anuluj",
    key_save: "Zapisz klucz",

    server_offline: "Aplikacja nie odpowiada. Uruchom ją ponownie.",
    server_error: "Coś poszło nie tak. Spróbuj ponownie.",
    rate_limited: "Roblox ogranicza liczbę zapytań. Odczekaj minutę i spróbuj ponownie.",
    roblox_unreachable: "Nie udało się połączyć z Robloxem. Sprawdź internet i spróbuj ponownie.",
    group_not_found: "Nie ma grupy o takim ID.",
    members_hidden: "Ta grupa ukrywa listę członków, więc nie da się jej wczytać.",
    members_failed: "Roblox nie zwrócił listy członków. Spróbuj ponownie.",
    key_malformed: "To nie wygląda na klucz API. Skopiuj go jeszcze raz w całości.",
    key_rejected: "Roblox odrzucił klucz. Sprawdź, czy ma uprawnienie thumbnails: read i czy ograniczenia adresów IP obejmują ten komputer.",
  },

  en: {
    group_id: "Roblox group ID",
    load: "Load",
    ranks: "Ranks to browse",
    start: "Start browsing",
    everyone: "All members",
    default_rank: "default rank, often empty accounts",
    count: "{n}",
    reject: "Reject",
    undo: "Undo",
    accept: "Add to game",
    in_game: "In game: {n}",
    accepted_empty: "Characters you add will show up here.",
    export: "Export to Luau",
    forget_rejected: "Forget rejected ({n})",
    remove: "Remove {name} from the list",

    welcome: "Load a group and pick ranks to get started.",
    loading_members: "Loading members…",
    loading_avatar: "Loading avatar…",
    finished: "That's everyone in the selected ranks. Pick other ranks or load another group.",
    no_preview: "Roblox has no preview of this avatar.",
    retry: "Try again",
    back_to_player: "Back to player",

    notice_no_key: "2D render. The 3D preview needs a free Roblox key.",
    notice_bad_key: "2D render. Roblox rejected the saved key.",
    notice_no_model: "2D render. This avatar has no 3D model.",
    add_key: "Add key",

    key_title: "3D preview key",
    key_intro: "Since March 2026 Roblox only serves 3D models to requests with an Open Cloud key. The key is free.",
    key_step1: `Open <a href="${DASHBOARD}" target="_blank" rel="noopener">Creator Dashboard, API Keys</a> and click <b>Create API Key</b>.`,
    key_step2: "Under <b>Access Permissions</b> add <b>thumbnails</b> with the <b>read</b> operation.",
    key_step3: "Generate the key and paste it below.",
    key_label: "API key",
    key_hint: "It is saved to an .env file on this computer and sent only to Roblox.",
    cancel: "Cancel",
    key_save: "Save key",

    server_offline: "The app is not responding. Please restart it.",
    server_error: "Something went wrong. Please try again.",
    rate_limited: "Roblox is limiting requests. Wait a minute and try again.",
    roblox_unreachable: "Could not reach Roblox. Check your internet connection and try again.",
    group_not_found: "There is no group with this ID.",
    members_hidden: "This group hides its member list, so it can't be loaded.",
    members_failed: "Roblox did not return the member list. Please try again.",
    key_malformed: "This doesn't look like an API key. Copy the whole key again.",
    key_rejected: "Roblox rejected the key. Check that it has the thumbnails: read permission and that its IP restrictions include this computer.",
  },
};

let language = localStorage.getItem("language");
if (!(language in TEXTS)) language = navigator.language.toLowerCase().startsWith("pl") ? "pl" : "en";

function translate(key, params = {}) {
  const text = TEXTS[language][key] ?? TEXTS[language].server_error;
  return text.replace(/\{(\w+)\}/g, (_, name) =>
    typeof params[name] === "number" ? params[name].toLocaleString(language) : params[name]);
}

function render(element) {
  const { i18n, i18nLabel, i18nHtml, i18nParams } = element.dataset;
  const params = i18nParams ? JSON.parse(i18nParams) : undefined;
  if (i18n) element.textContent = translate(i18n, params);
  if (i18nLabel) {
    element.title = translate(i18nLabel, params);
    element.setAttribute("aria-label", element.title);
  }
  // Tylko stałe teksty z tego pliku, nigdy dane graczy.
  if (i18nHtml) element.innerHTML = TEXTS[language][i18nHtml];
}

/** Wstawia tekst i zapamiętuje klucz, żeby zmiana języka przetłumaczyła go na żywo. */
export function setText(element, key, params, target = "i18n") {
  element.dataset[target] = key;
  if (params) element.dataset.i18nParams = JSON.stringify(params);
  else delete element.dataset.i18nParams;
  render(element);
}

export function setLanguage(next = language) {
  language = next;
  document.documentElement.lang = language;
  document.querySelectorAll("[data-i18n], [data-i18n-label], [data-i18n-html]").forEach(render);
  for (const button of document.querySelectorAll("[data-lang]")) {
    button.setAttribute("aria-pressed", String(button.dataset.lang === language));
  }
}

for (const button of document.querySelectorAll("[data-lang]")) {
  button.addEventListener("click", () => {
    localStorage.setItem("language", button.dataset.lang);
    setLanguage(button.dataset.lang);
  });
}
