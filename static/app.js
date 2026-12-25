// Interfejs: grupa i rangi, kolejka graczy, decyzje, lista zaakceptowanych.
import { setLanguage, setText } from "/static/i18n.js";
import { Viewer, disposeModel, loadModel } from "/static/viewer.js";

const $ = (id) => document.getElementById(id);
const profileUrl = (userId) => `https://www.roblox.com/users/${userId}/profile`;

const QUEUE_MIN = 10; // poniżej tylu osób dociągamy kolejną stronę
const PRELOAD = 2;    // tylu następnych graczy wczytujemy z wyprzedzeniem

/** Zapytanie do lokalnego backendu. Treść błędu to klucz tekstu z i18n.js. */
async function api(url, method = "GET", body) {
  let response;
  try {
    response = await fetch(url, {
      method,
      headers: body ? { "Content-Type": "application/json" } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new Error("server_offline");
  }
  const data = await response.json().catch(() => null);
  if (!response.ok) {
    throw new Error(typeof data?.detail === "string" ? data.detail : "server_error");
  }
  return data;
}

function showError(element, key) {
  if (key) setText(element, key);
  element.hidden = !key;
}

// ---------------------------------------------------------------- Podgląd

let viewer = null;
try {
  viewer = new Viewer($("canvas"));
} catch (error) {
  console.warn("Brak WebGL, zostaje podgląd 2D.", error);
}

const avatars = new Map(); // userId -> Promise z gotowym avatarem

async function loadAvatar(userId) {
  const data = await api(`/api/avatar/${userId}${viewer ? "" : "?only2d=true"}`);
  if (data.mode !== "3d") return data;
  try {
    return { mode: "3d", model: await loadModel(data) };
  } catch (error) {
    console.warn(`Model 3D gracza ${userId} się nie wczytał.`, error);
    return { ...(await api(`/api/avatar/${userId}?only2d=true`)), reason: "no_model" };
  }
}

function getAvatar(userId) {
  if (!avatars.has(userId)) {
    const promise = loadAvatar(userId);
    promise.catch(() => avatars.delete(userId)); // błąd nie zostaje w pamięci
    avatars.set(userId, promise);
  }
  return avatars.get(userId);
}

/** Zwalnia avatary, których nie ma już na ekranie ani tuż za nim. */
function dropAvatars(keep = []) {
  for (const [userId, promise] of avatars) {
    if (keep.includes(userId)) continue;
    avatars.delete(userId);
    promise.then((avatar) => avatar.model && disposeModel(avatar.model.object), () => {});
  }
}

function showMessage(key, action) {
  viewer?.clear();
  $("canvas").hidden = $("render").hidden = $("notice").hidden = true;
  $("message").hidden = false;
  setText($("message-text"), key);
  $("message-action").hidden = !action;
  if (action) {
    setText($("message-action"), action.label);
    $("message-action").onclick = action.run;
  }
}

function showAvatar(avatar, player) {
  if (avatar.mode !== "3d" && !avatar.imageUrl) {
    showMessage("no_preview");
    return;
  }
  const is3d = avatar.mode === "3d";
  $("message").hidden = true;
  $("canvas").hidden = !is3d;
  $("render").hidden = is3d;
  if (is3d) {
    viewer.show(avatar.model);
  } else {
    viewer?.clear();
    $("render").src = avatar.imageUrl;
    $("render").alt = player.name;
  }
  $("notice").hidden = !avatar.reason;
  if (avatar.reason) setText($("notice-text"), `notice_${avatar.reason}`);
  $("notice-action").hidden = !["no_key", "bad_key"].includes(avatar.reason);
}

// ---------------------------------------------------------------- Kolejka

let source = null;  // skąd bierzemy graczy: { groupId, roles, cursor, seen }
let queue = [];
let current = null;
let history = [];   // decyzje z tej sesji, do cofania
let ready = false;  // czy bieżącego gracza można już ocenić

function setReady(value) {
  ready = value;
  $("accept").disabled = $("reject").disabled = !value;
  $("undo").disabled = history.length === 0;
}

function refill() {
  const from = source;
  from.loading ??= (async () => {
    while (queue.length < QUEUE_MIN && from.roles.length && source === from) {
      const role = from.roles[0];
      const query = from.cursor ? `?cursor=${encodeURIComponent(from.cursor)}` : "";
      const page = await api(`/api/groups/${from.groupId}/roles/${role.id}/members${query}`);
      if (source !== from) return;
      from.cursor = page.nextCursor;
      if (!page.nextCursor) from.roles.shift();
      for (const member of page.members) {
        if (from.seen.has(member.userId)) continue; // ta sama osoba w kilku rangach
        from.seen.add(member.userId);
        queue.push({ ...member, role: role.name });
      }
    }
  })().finally(() => { from.loading = null; });
  return from.loading;
}

function preload() {
  const next = queue.slice(0, PRELOAD).map((player) => player.userId);
  dropAvatars(current ? [current.userId, ...next] : next);
  for (const userId of next) getAvatar(userId).catch(() => {});
}

function showIdentity(player) {
  $("player-name").textContent = player?.name ?? "";
  $("player-meta").textContent = player ? [player.displayName, player.role].filter(Boolean).join(" · ") : "";
  if (player) $("player-name").href = profileUrl(player.userId);
  else $("player-name").removeAttribute("href");
}

async function showNext() {
  const from = source;
  current = null;
  setReady(false);
  showIdentity(null);

  if (!queue.length) {
    showMessage("loading_members");
    try {
      await refill();
    } catch (error) {
      if (source === from) showMessage(error.message, { label: "retry", run: showNext });
      return;
    }
    if (source !== from) return;
  }

  current = queue.shift() ?? null;
  if (!current) {
    showMessage("finished");
    return;
  }
  await showCurrent();
}

async function showCurrent() {
  const player = current;
  setReady(false);
  showIdentity(player);
  showMessage("loading_avatar");

  // W tle: kolejna strona członków i avatary następnych osób.
  preload();
  refill().then(preload, () => {});

  let avatar;
  try {
    avatar = await getAvatar(player.userId);
  } catch (error) {
    if (current !== player) return;
    showMessage(error.message, { label: "retry", run: showCurrent });
    setReady(true); // można też po prostu pominąć tę osobę
    return;
  }
  if (current !== player) return;
  showAvatar(avatar, player);
  setReady(true);
}

async function decide(decision) {
  if (!ready) return;
  const player = current;
  setReady(false);
  try {
    const { userId, name, displayName } = player;
    renderState(await api("/api/decisions", "POST", { userId, name, displayName, decision }));
  } catch (error) {
    showMessage(error.message, { label: "back_to_player", run: showCurrent });
    return;
  }
  if (current !== player) return;
  history.push(player);
  await showNext();
}

async function undo() {
  const player = history.at(-1);
  if (!player || (current && !ready)) return;
  setReady(false);
  try {
    renderState(await api(`/api/decisions/${player.userId}`, "DELETE"));
  } catch (error) {
    showMessage(error.message, { label: "retry", run: undo });
    return;
  }
  history.pop();
  if (current) queue.unshift(current);
  current = player;
  await showCurrent();
}

// ---------------------------------------------------------------- Listy

function renderState({ accepted, rejectedCount }) {
  setText($("accepted-title"), "in_game", { n: accepted.length });
  $("accepted-empty").hidden = accepted.length > 0;
  $("export").setAttribute("aria-disabled", String(accepted.length === 0));
  $("export").tabIndex = accepted.length ? 0 : -1;
  $("clear-rejected").hidden = rejectedCount === 0;
  setText($("clear-rejected"), "forget_rejected", { n: rejectedCount });

  $("accepted").replaceChildren(...accepted.toReversed().map((character) => {
    const item = document.createElement("li");
    const link = document.createElement("a");
    link.textContent = character.name;
    link.href = profileUrl(character.userId);
    link.target = "_blank";
    link.rel = "noopener";
    const remove = document.createElement("button");
    remove.type = "button";
    remove.textContent = "×";
    setText(remove, "remove", { name: character.name }, "i18nLabel");
    remove.onclick = async () => {
      renderState(await api(`/api/decisions/${character.userId}`, "DELETE"));
      history = history.filter((player) => player.userId !== character.userId);
      $("undo").disabled = history.length === 0;
    };
    item.append(link, remove);
    return item;
  }));
}

function renderRoles(group) {
  $("group-name").textContent = group.name;
  $("roles").replaceChildren(...group.roles.map((role) => {
    const label = document.createElement("label");
    label.className = "role";
    const box = document.createElement("input");
    box.type = "checkbox";
    box.value = role.id;
    box.checked = !role.isDefault;
    const name = document.createElement("span");
    if (role.isEveryone) setText(name, "everyone");
    else name.textContent = role.name;
    if (role.isDefault && !role.isEveryone) {
      const note = document.createElement("small");
      setText(note, "default_rank");
      name.append(note);
    }
    const count = document.createElement("output");
    setText(count, "count", { n: role.memberCount });
    label.append(box, name, count);
    return label;
  }));
  $("roles-form").hidden = false;
  updateStart();
}

function updateStart() {
  $("roles-form").querySelector("[type=submit]").disabled = !$("roles").querySelector(":checked");
}

// ---------------------------------------------------------------- Zdarzenia

let group = null;

$("group-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const button = event.target.querySelector("button");
  button.disabled = true;
  showError($("group-error"), null);
  try {
    group = await api(`/api/groups/${$("group-id").value.trim()}`);
    localStorage.setItem("groupId", group.id);
    renderRoles(group);
  } catch (error) {
    $("roles-form").hidden = true;
    showError($("group-error"), error.message);
  } finally {
    button.disabled = false;
  }
});

$("roles").addEventListener("change", updateStart);

$("roles-form").addEventListener("submit", (event) => {
  event.preventDefault();
  const checked = new Set([...$("roles").querySelectorAll(":checked")].map((box) => box.value));
  source = {
    groupId: group.id,
    roles: group.roles.filter((role) => checked.has(String(role.id))),
    cursor: null,
    seen: new Set(),
    loading: null,
  };
  queue = [];
  history = [];
  dropAvatars();
  document.activeElement?.blur(); // strzałki mają od razu oceniać
  showNext();
});

$("accept").addEventListener("click", () => decide("accept"));
$("reject").addEventListener("click", () => decide("reject"));
$("undo").addEventListener("click", undo);

document.addEventListener("keydown", (event) => {
  if (event.repeat || event.ctrlKey || event.metaKey || event.altKey) return;
  if ($("key-dialog").open || event.target.matches("input:not([type=checkbox])")) return;
  const run = {
    ArrowRight: () => decide("accept"),
    ArrowLeft: () => decide("reject"),
    KeyZ: undo,
  }[event.code];
  if (!run) return;
  event.preventDefault();
  run();
});

$("clear-rejected").addEventListener("click", async () => {
  renderState(await api("/api/rejected", "DELETE"));
});

function openKeyDialog() {
  showError($("key-error"), null);
  $("key-input").value = "";
  $("key-dialog").showModal();
}

$("key-open").addEventListener("click", openKeyDialog);
$("notice-action").addEventListener("click", openKeyDialog);
$("key-cancel").addEventListener("click", () => $("key-dialog").close());

$("key-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  $("key-save").disabled = true;
  showError($("key-error"), null);
  try {
    await api("/api/key", "POST", { key: $("key-input").value });
    $("key-dialog").close();
    dropAvatars();
    if (current) showCurrent();
  } catch (error) {
    showError($("key-error"), error.message);
  } finally {
    $("key-save").disabled = false;
  }
});

setLanguage();
renderState({ accepted: [], rejectedCount: 0 });
$("group-id").value = localStorage.getItem("groupId") ?? "";
api("/api/state").then(renderState, (error) => showMessage(error.message));
