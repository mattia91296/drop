import { clearSession, requireSession } from "./session.js";
import { ricordi } from "./ricordi.js";
import { addVacanza, deleteVacanza, loadVacanze } from "./vacanze.js";
import { detachAlbum } from "./puntine.js";
import { formatTrip, tripEnd, tripStart, tripsOnDay } from "./format.js";
import { deleteFoto, fotoUrl, syncFoto } from "./foto.js";
import { searchPlaces } from "./luoghi.js?v=geo2";
import { drawAtlas, locate, panView, prepareAtlas, routePoint } from "./planisfero.js?v=volo8";

const session = await requireSession();
if (!session) throw new Error("no session");

syncFoto();

const groups = document.getElementById("groups");
const atlasMap = document.getElementById("atlasMap");
const atlasCtx = atlasMap.getContext("2d");
const empty = document.getElementById("empty");
const bar = document.getElementById("bar");
const composer = document.getElementById("composer");
const form = document.getElementById("newForm");
const problem = document.getElementById("problem");
const nav = document.getElementById("nav");
const menuBtn = document.getElementById("menuBtn");
const placeInput = document.getElementById("place");
const placeList = document.getElementById("placeList");
const placeZona = document.getElementById("placeZona");
const whenChosen = document.getElementById("whenChosen");
const calTitle = document.getElementById("calTitle");
const calDays = document.getElementById("calDays");
let chosen = null;
let suggestions = [];
let activeIndex = 0;
let searchTimer = 0;
let searchAbort = null;
let rangeStart = "";
let rangeEnd = "";
let visibleMonth = new Date();
const addBtn = document.getElementById("addBtn");
const confirmBox = document.getElementById("confirm");
const confirmAsk = document.getElementById("confirmAsk");
const confirmPlace = document.getElementById("confirmPlace");
const picked = new Set();
let selecting = false;
let holdTimer = 0;
let ignoreClick = false;

menuBtn.addEventListener("click", toggleNav);
document.getElementById("navScrim").addEventListener("click", closeNav);
document.getElementById("logoutBtn").addEventListener("click", logout);
addBtn.addEventListener("click", onAddClick);
document.getElementById("keepBtn").addEventListener("click", closeConfirm);
document.getElementById("confirmForm").addEventListener("submit", eraseSelected);
confirmBox.addEventListener("click", (event) => {
  if (event.target === confirmBox) closeConfirm();
});
document.getElementById("cancelBtn").addEventListener("click", closeComposer);
form.addEventListener("submit", onSubmit);
placeInput.addEventListener("input", onPlaceInput);
placeInput.addEventListener("keydown", onPlaceKey);
document.getElementById("calPrev").addEventListener("click", () => shiftMonth(-1));
document.getElementById("calNext").addEventListener("click", () => shiftMonth(1));
calDays.addEventListener("click", onDay);
document.addEventListener("keydown", (event) => {
  if (event.key !== "Escape") return;
  if (!confirmBox.hidden) {
    closeConfirm();
    return;
  }
  if (selecting) {
    exitSelection();
    return;
  }
  if (!nav.hidden) {
    closeNav();
    return;
  }
  if (composer.hidden) return;
  if (!placeList.hidden) {
    hideSuggestions();
    return;
  }
  closeComposer();
});
window.addEventListener("resize", pinYears);
window.addEventListener("resize", paintMap);
document.fonts.ready.then(pinYears);

prepareAtlas().then(() => paintMap()).catch(() => paintMap());
groups.addEventListener("scroll", onReelScroll, { passive: true });
groups.addEventListener("scrollend", onReelSettle);
groups.addEventListener("touchend", onReelScroll, { passive: true });
bindAtlas();

render();

async function render() {
  const items = (await loadVacanze(ricordi))
    .filter((item) => item && item.id && item.place && tripStart(item))
    .sort((a, b) => tripStart(b).localeCompare(tripStart(a)));

  if (!items.length) {
    empty.hidden = false;
    groups.replaceChildren();
    pinYears();
    return;
  }

  empty.hidden = true;

  const seen = seenIds();
  const featured = tripsOnDay(items, new Date())
    .filter((item) => !seen.has(item.id))
    .sort((a, b) => tripStart(b).localeCompare(tripStart(a)));
  const featuredIds = new Set(featured.map((item) => item.id));
  const newestId = items[0]?.id;
  const fragment = document.createDocumentFragment();

  if (featured.length) {
    const memory = document.createElement("section");
    memory.className = "year-group memory-group";
    const memoryList = document.createElement("ol");
    memoryList.className = "cards";
    featured.forEach((item) => memoryList.append(card(item, item.id === newestId, true)));
    memory.append(memoryList);
    fragment.append(memory);
  }

  let year = "";
  let section = null;
  let list = null;

  items.forEach((item) => {
    if (featuredIds.has(item.id)) return;
    const current = tripStart(item).slice(0, 4);
    if (current !== year) {
      year = current;
      section = document.createElement("section");
      section.className = "year-group";
      const heading = document.createElement("h2");
      heading.className = "year";
      heading.textContent = year;
      list = document.createElement("ol");
      list.className = "cards";
      section.append(heading, list);
      fragment.append(section);
    }

    list.append(card(item, item.id === newestId, false));
  });

  groups.replaceChildren(fragment);
  pinYears();
  focusId = "";
  groups.scrollLeft = 0;
  items.forEach((item) => warmSpot(item.place));
  window.requestAnimationFrame(() => chooseCard(false));
}

function card(item, latest, memory) {
  const row = document.createElement("li");
  const link = document.createElement("a");
  link.className = ["card", latest ? "is-latest" : "", memory ? "is-memory" : ""].filter(Boolean).join(" ");
  link.href = `./album.html?id=${encodeURIComponent(item.id)}`;
  link.dataset.id = item.id;
  link.dataset.place = item.place;
  if (picked.has(item.id)) link.classList.add("is-picked");
  const mark = document.createElement("span");
  mark.className = "pick";
  mark.setAttribute("aria-hidden", "true");
  link.append(mark);
  bindHold(link, item, memory);

  const cover = document.createElement("span");
  cover.className = "card-cover";
  const shots = Array.isArray(item.photos) ? item.photos.filter((shot) => shot?.src || shot?.id) : [];
  const photo = shots[0] || null;
  if (photo) {
    const img = document.createElement("img");
    img.alt = "";
    cover.append(img);
    const show = (url) => {
      if (!url) return;
      img.src = url;
      cover.classList.add("has-photo");
    };
    if (photo.src) show(photo.src);
    else fotoUrl(photo.id, item.id).then(show);
  }

  const title = document.createElement("h3");
  title.textContent = item.place;
  cover.append(title);
  link.append(cover);

  const meta = document.createElement("span");
  meta.className = "card-meta";
  const time = document.createElement("time");
  time.dateTime = tripStart(item);
  time.textContent = formatTrip(tripStart(item), tripEnd(item));
  meta.append(time);
  link.append(meta);
  row.append(link);
  return row;
}

function seenIds() {
  try {
    const raw = JSON.parse(localStorage.getItem("drop_ricordo_visto") || "null");
    if (!raw || raw.day !== todayKey() || !Array.isArray(raw.ids)) return new Set();
    return new Set(raw.ids.filter((id) => typeof id === "string"));
  } catch {
    return new Set();
  }
}

function markSeen(id) {
  const ids = seenIds();
  ids.add(id);
  localStorage.setItem("drop_ricordo_visto", JSON.stringify({ day: todayKey(), ids: [...ids] }));
}

function todayKey() {
  const now = new Date();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const date = String(now.getDate()).padStart(2, "0");
  return `${now.getFullYear()}-${month}-${date}`;
}

function pinYears() {
  fitWordmark();
  document.documentElement.style.setProperty("--stick", `${bar.offsetHeight}px`);
}

function fitWordmark() {
  const name = document.querySelector(".wordmark-name");
  const sub = document.querySelector(".wordmark-sub");
  if (!name || !sub) return;
  sub.style.letterSpacing = "0.08em";
  const target = name.getBoundingClientRect().width;
  const base = sub.getBoundingClientRect().width;
  const gaps = Math.max(sub.textContent.length - 1, 1);
  const extra = (target - base) / gaps;
  if (extra > 0) sub.style.letterSpacing = `${extra}px`;
}

function toggleNav() {
  if (nav.hidden) openNav();
  else closeNav();
}

function onAddClick() {
  if (selecting) askErase();
  else openComposer();
}

function askErase() {
  const names = [...document.querySelectorAll(".card.is-picked h3")].map((node) => node.textContent);
  if (!names.length) return;
  const many = names.length > 1;
  confirmAsk.textContent = many ? "Eliminare questi album?" : "Eliminare questo album?";
  confirmPlace.textContent = names.join("\n");
  confirmPlace.classList.toggle("is-many", many);
  confirmBox.hidden = false;
}

function closeConfirm() {
  confirmBox.hidden = true;
}

function bindHold(link, item, memory) {
  const id = item.id;
  let start = null;
  link.addEventListener("contextmenu", (event) => event.preventDefault());
  link.addEventListener("pointerdown", (event) => {
    if (event.button !== 0) return;
    start = { x: event.clientX, y: event.clientY };
    window.clearTimeout(holdTimer);
    holdTimer = window.setTimeout(() => {
      holdTimer = 0;
      ignoreClick = true;
      armSelection(id);
    }, 450);
  });
  const release = () => {
    start = null;
    cancelHold();
  };
  link.addEventListener("pointermove", (event) => {
    if (!start) return;
    if (Math.hypot(event.clientX - start.x, event.clientY - start.y) > 12) release();
  });
  link.addEventListener("pointerup", release);
  link.addEventListener("pointercancel", release);
  link.addEventListener("click", (event) => {
    if (ignoreClick) {
      event.preventDefault();
      ignoreClick = false;
      return;
    }
    if (selecting) {
      event.preventDefault();
      togglePick(id);
      return;
    }
    if (memory) markSeen(id);
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    event.preventDefault();
    openAlbum(link.href, item.place, link.querySelector("time")?.textContent || "");
  });
}

let flying = false;
let focusId = "";
let mapView = { lon: 12, lat: 28, span: 110 };
let mapPin = null;
let mapFlight = null;
let mapFrame = 0;
let reelTimer = 0;

function onReelScroll() {
  markOn();
  window.clearTimeout(reelTimer);
  reelTimer = window.setTimeout(() => chooseCard(true), 140);
}

function onReelSettle() {
  window.clearTimeout(reelTimer);
  chooseCard(true);
}

function closestCard() {
  const mid = groups.getBoundingClientRect().left + groups.clientWidth / 2;
  let best = null;
  let bestDist = Infinity;
  groups.querySelectorAll(".card").forEach((card) => {
    const box = card.getBoundingClientRect();
    const dist = Math.abs(box.left + box.width / 2 - mid);
    if (dist < bestDist) {
      best = card;
      bestDist = dist;
    }
  });
  return best;
}

function markOn() {
  const link = closestCard();
  groups.querySelectorAll(".card").forEach((card) => card.classList.toggle("is-on", card === link));
}

function chooseCard(animate) {
  if (flying) return;
  const link = closestCard();
  markOn();
  if (!link || link.dataset.id === focusId) return;
  const had = focusId;
  focusId = link.dataset.id;
  const place = link.dataset.place;
  const ready = spotNow(place);
  if (ready) {
    flyTo(ready, Boolean(had) && animate);
    return;
  }
  spotFor(place).then((coords) => {
    if (focusId === link.dataset.id && coords) flyTo(coords, Boolean(had) && animate);
  });
}

function flyTo(spot, animate) {
  if (flying) return;
  stopCoast(false);
  if (!animate || !mapPin) {
    mapFlight = null;
    mapPin = spot;
    mapView = { lon: spot[0], lat: spot[1], span: 54 };
    paintMap();
    return;
  }
  const from = mapPoint(performance.now());
  mapPin = spot;
  const dist = Math.hypot(lonGap(from.lon, spot[0]), spot[1] - from.lat);
  mapFlight = {
    from: [from.lon, from.lat],
    to: spot,
    start: performance.now(),
    duration: Math.max(1280, Math.min(1960, 980 + dist * 14)),
  };
  window.cancelAnimationFrame(mapFrame);
  mapFrame = window.requestAnimationFrame(stepMap);
}

function mapPoint(now) {
  if (!mapFlight) return mapView;
  const t = Math.min(1, (now - mapFlight.start) / mapFlight.duration);
  const eased = t * t * t * (t * (t * 6 - 15) + 10);
  if (mapFlight.zoom) {
    const zoomed = 1 - ((1 - t) ** 3);
    const [lon, lat] = routeAt(mapFlight.from, mapFlight.to, zoomed);
    const span = mapFlight.spanFrom + (mapFlight.spanTo - mapFlight.spanFrom) * zoomed;
    return { lon, lat, span, t: zoomed, linear: t };
  }
  const [lon, lat] = routeAt(mapFlight.from, mapFlight.to, eased);
  const dist = Math.hypot(lonGap(mapFlight.from[0], mapFlight.to[0]), mapFlight.to[1] - mapFlight.from[1]);
  const wide = Math.min(150, Math.max(54, dist + 26));
  return { lon, lat, span: 54 + (wide - 54) * Math.sin(eased * Math.PI), t: eased };
}

function lonGap(from, to) {
  let delta = to - from;
  while (delta > 180) delta -= 360;
  while (delta < -180) delta += 360;
  return delta;
}

function routeAt(from, to, t) {
  return routePoint(from, to, t);
}

function stepMap(now) {
  const pose = mapPoint(now);
  if (mapFlight && mapFlight.zoom && !mapFlight.veiled && pose.linear >= 0.52) {
    mapFlight.veiled = true;
    document.body.classList.add("is-leaving");
  }
  if (mapFlight && mapFlight.zoom && pose.t >= 1) {
    mapView = { lon: mapFlight.to[0], lat: mapFlight.to[1], span: mapFlight.spanTo };
    mapPin = mapFlight.to;
    const href = mapFlight.href;
    const place = mapFlight.place;
    const when = mapFlight.when;
    mapFlight = null;
    paintMap();
    leaveHome(href, place, when);
    return;
  }
  if (mapFlight && pose.t >= 1) {
    mapView = { lon: mapFlight.to[0], lat: mapFlight.to[1], span: 54 };
    mapPin = mapFlight.to;
    mapFlight = null;
  } else if (mapFlight) {
    mapView = pose;
  }
  paintMap();
  if (mapFlight) mapFrame = window.requestAnimationFrame(stepMap);
}

function paintMap(fast) {
  const pose = mapFlight ? mapPoint(performance.now()) : mapView;
  drawAtlas(atlasCtx, atlasMap, {
    lon: pose.lon,
    lat: pose.lat,
    span: pose.span,
    pin: mapPin,
    pins: pinList().map((pin) => pin.spot),
    plane: mapFlight && !mapFlight.zoom ? { from: mapFlight.from, to: mapFlight.to, t: pose.t || 0 } : null,
    fast: Boolean(fast),
  });
}

function pinList() {
  const pins = [];
  groups.querySelectorAll(".card").forEach((card) => {
    const spot = spotNow(card.dataset.place);
    if (spot) pins.push({ id: card.dataset.id, spot });
  });
  return pins;
}

let atlasDrag = null;
let panFrame = 0;
let coast = null;
let coastFrame = 0;

function bindAtlas() {
  atlasMap.addEventListener("pointerdown", onAtlasDown);
  atlasMap.addEventListener("pointermove", onAtlasMove);
  atlasMap.addEventListener("pointerup", onAtlasUp);
  atlasMap.addEventListener("pointercancel", onAtlasUp);
}

function onAtlasDown(event) {
  if (flying || event.button !== 0) return;
  stopCoast(false);
  if (mapFlight && !mapFlight.zoom) {
    const pose = mapPoint(performance.now());
    mapView = { lon: pose.lon, lat: pose.lat, span: pose.span };
    mapFlight = null;
    window.cancelAnimationFrame(mapFrame);
  }
  const now = performance.now();
  atlasDrag = {
    x: event.clientX,
    y: event.clientY,
    moved: false,
    samples: [{ t: now, x: event.clientX, y: event.clientY }],
  };
  atlasMap.setPointerCapture(event.pointerId);
}

function onAtlasMove(event) {
  if (!atlasDrag) return;
  const dx = event.clientX - atlasDrag.x;
  const dy = event.clientY - atlasDrag.y;
  if (!atlasDrag.moved && Math.hypot(dx, dy) < 8) return;
  atlasDrag.moved = true;
  atlasDrag.x = event.clientX;
  atlasDrag.y = event.clientY;
  rememberSample(atlasDrag, event);
  const pose = mapFlight ? mapPoint(performance.now()) : mapView;
  mapView = panView(atlasMap, pose, dx, dy);
  if (panFrame) return;
  panFrame = window.requestAnimationFrame(() => {
    panFrame = 0;
    paintMap();
  });
}

function onAtlasUp(event) {
  if (!atlasDrag) return;
  const drag = atlasDrag;
  const moved = drag.moved;
  atlasDrag = null;
  if (panFrame) {
    window.cancelAnimationFrame(panFrame);
    panFrame = 0;
  }
  if (moved) {
    const fling = event.type === "pointercancel" ? null : flingFrom(drag);
    if (fling) startCoast(fling.vx, fling.vy);
    else paintMap();
    return;
  }
  if (flying) return;
  const box = atlasMap.getBoundingClientRect();
  const hit = pinAt(event.clientX - box.left, event.clientY - box.top);
  if (hit) focusPin(hit);
}

function rememberSample(drag, event) {
  const now = performance.now();
  drag.samples.push({ t: now, x: event.clientX, y: event.clientY });
  while (drag.samples.length > 2 && now - drag.samples[0].t > 90) drag.samples.shift();
}

function flingFrom(drag) {
  const samples = drag.samples;
  if (samples.length < 2) return null;
  const last = samples[samples.length - 1];
  if (performance.now() - last.t > 70) return null;
  let first = samples[0];
  for (const sample of samples) {
    if (last.t - sample.t <= 90) {
      first = sample;
      break;
    }
  }
  const dt = last.t - first.t;
  if (dt < 20) return null;
  let vx = (last.x - first.x) / dt;
  let vy = (last.y - first.y) / dt;
  const speed = Math.hypot(vx, vy);
  if (speed < 0.18) return null;
  const cap = 1.35;
  if (speed > cap) {
    vx *= cap / speed;
    vy *= cap / speed;
  }
  return { vx, vy };
}

function startCoast(vx, vy) {
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
    paintMap();
    return;
  }
  coast = { vx, vy, last: performance.now() };
  coastFrame = window.requestAnimationFrame(stepCoast);
}

function stepCoast(now) {
  if (!coast) return;
  const dt = Math.min(34, Math.max(0, now - coast.last));
  coast.last = now;
  if (dt === 0) {
    coastFrame = window.requestAnimationFrame(stepCoast);
    return;
  }
  const next = panView(atlasMap, mapView, coast.vx * dt, coast.vy * dt);
  if (next.lat === mapView.lat && (next.lat === 78 || next.lat === -78)) coast.vy = 0;
  mapView = next;
  const decay = Math.exp(-dt / 170);
  coast.vx *= decay;
  coast.vy *= decay;
  if (Math.hypot(coast.vx, coast.vy) < 0.035) {
    coast = null;
    coastFrame = 0;
    paintMap();
    return;
  }
  paintMap();
  coastFrame = window.requestAnimationFrame(stepCoast);
}

function stopCoast(sharp) {
  if (coastFrame) {
    window.cancelAnimationFrame(coastFrame);
    coastFrame = 0;
  }
  if (!coast) return;
  coast = null;
  if (sharp) paintMap();
}

function pinAt(x, y) {
  const pose = mapFlight ? mapPoint(performance.now()) : mapView;
  let best = null;
  let bestDist = 22;
  pinList().forEach((pin) => {
    const point = locate(atlasMap, pose, pin.spot[0], pin.spot[1]);
    if (!point) return;
    const dist = Math.hypot(point.x - x, point.y - y);
    if (dist < bestDist) {
      best = pin;
      bestDist = dist;
    }
  });
  return best;
}

function focusPin(pin) {
  const link = groups.querySelector(`.card[data-id="${CSS.escape(pin.id)}"]`);
  if (!link) return;
  if (link.classList.contains("is-memory")) markSeen(pin.id);
  focusId = pin.id;
  const when = link.querySelector("time")?.textContent || "";
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
    window.location.href = link.href;
    return;
  }
  openAlbum(link.href, link.dataset.place, when);
  const reelBox = groups.getBoundingClientRect();
  const cardBox = link.getBoundingClientRect();
  const delta = (cardBox.left + cardBox.width / 2) - (reelBox.left + reelBox.width / 2);
  groups.scrollLeft += delta;
  markOn();
}

const ROME = [12.5, 41.9];
const KNOWN = {
  "cala gonone": [9.7, 40.28],
  vienna: [16.37, 48.21],
  procida: [14.02, 40.76],
  reykjavik: [-21.94, 64.15],
  matera: [16.61, 40.67],
  kyoto: [135.77, 35.01],
  lisbona: [-9.14, 38.72],
  roma: ROME,
};
const spots = new Map(Object.entries(KNOWN));

function openAlbum(href, place, when) {
  if (flying) return;
  const ready = spotNow(place);
  if (ready) {
    zoomToPin(href, ready, place, when);
    return;
  }
  spotFor(place).then((coords) => {
    if (flying) return;
    if (coords) zoomToPin(href, coords, place, when);
    else window.location.href = href;
  });
}

function zoomToPin(href, spot, place, when) {
  if (flying) return;
  stopCoast(false);
  flying = true;
  const from = mapPoint(performance.now());
  mapPin = spot;
  mapFlight = {
    from: [from.lon, from.lat],
    to: spot,
    spanFrom: from.span || 54,
    spanTo: 7,
    start: performance.now(),
    duration: 980,
    zoom: true,
    href,
    place,
    when,
  };
  const warm = document.createElement("link");
  warm.rel = "prefetch";
  warm.as = "document";
  warm.href = href;
  document.head.append(warm);
  window.cancelAnimationFrame(mapFrame);
  mapFrame = window.requestAnimationFrame(stepMap);
}

function leaveHome(href, place, when) {
  let shot = "";
  try {
    shot = atlasMap.toDataURL("image/jpeg", 0.72);
  } catch {
    shot = "";
  }
  try {
    sessionStorage.setItem("drop_arrivo", JSON.stringify({ place: place || "", when: when || "" }));
    if (shot) sessionStorage.setItem("drop_zoom", shot);
  } catch {
    /* l'album si apre comunque */
  }
  window.location.href = href;
}

function cancelHold() {
  window.clearTimeout(holdTimer);
  holdTimer = 0;
}

function armSelection(id) {
  selecting = true;
  picked.add(id);
  document.body.classList.add("is-selecting");
  paintPick();
  addBtn.setAttribute("aria-label", "Elimina selezionati");
}

function togglePick(id) {
  if (picked.has(id)) picked.delete(id);
  else picked.add(id);
  if (!picked.size) exitSelection();
  else paintPick();
}

function paintPick() {
  document.querySelectorAll(".card").forEach((card) => {
    card.classList.toggle("is-picked", picked.has(card.dataset.id));
  });
}

function exitSelection() {
  closeConfirm();
  selecting = false;
  picked.clear();
  ignoreClick = false;
  document.body.classList.remove("is-selecting");
  paintPick();
  addBtn.setAttribute("aria-label", "Nuova vacanza");
}

async function eraseSelected(event) {
  event.preventDefault();
  const ids = [...picked];
  exitSelection();
  if (!ids.length) return;
  for (const id of ids) {
    await deleteVacanza(id);
    detachAlbum(id);
  }
  await Promise.all(ids.map((id) => deleteFoto(id).catch(() => {})));
  render();
}

function openNav() {
  exitSelection();
  closeComposer();
  nav.hidden = false;
  menuBtn.setAttribute("aria-expanded", "true");
  document.getElementById("logoutBtn").focus();
}

function closeNav() {
  if (nav.hidden) return;
  nav.hidden = true;
  menuBtn.setAttribute("aria-expanded", "false");
  menuBtn.focus();
}

async function logout() {
  await clearSession();
  window.location.replace("./login.html");
}

function openComposer() {
  closeNav();
  problem.hidden = true;
  resetRange();
  composer.hidden = false;
  placeInput.focus();
}

function closeComposer() {
  window.clearTimeout(searchTimer);
  searchAbort?.abort();
  composer.hidden = true;
  form.reset();
  chosen = null;
  suggestions = [];
  hideSuggestions();
  placeZona.hidden = true;
  placeZona.textContent = "";
  resetRange();
  problem.hidden = true;
}

function resetRange() {
  rangeStart = "";
  rangeEnd = "";
  visibleMonth = new Date();
  visibleMonth.setDate(1);
  paintWhen();
  paintCalendar();
}

function shiftMonth(step) {
  visibleMonth.setMonth(visibleMonth.getMonth() + step);
  paintCalendar();
}

function onDay(event) {
  const button = event.target.closest("button[data-iso]");
  if (!button) return;
  const iso = button.dataset.iso;
  const complete = rangeStart && rangeEnd && rangeStart !== rangeEnd;
  if (!rangeStart || complete) {
    rangeStart = iso;
    rangeEnd = iso;
  } else if (iso < rangeStart) {
    rangeEnd = rangeStart;
    rangeStart = iso;
  } else {
    rangeEnd = iso;
  }
  paintWhen();
  paintCalendar();
  problem.hidden = true;
}

function paintWhen() {
  if (!rangeStart) {
    whenChosen.textContent = "Tocca il primo giorno e l'ultimo";
    whenChosen.classList.remove("is-set");
    return;
  }
  whenChosen.textContent = formatTrip(rangeStart, rangeEnd || rangeStart);
  whenChosen.classList.add("is-set");
}

function paintCalendar() {
  const year = visibleMonth.getFullYear();
  const month = visibleMonth.getMonth();
  const title = new Intl.DateTimeFormat("it-IT", { month: "long", year: "numeric" }).format(visibleMonth);
  calTitle.textContent = title.charAt(0).toUpperCase() + title.slice(1);

  const first = new Date(year, month, 1);
  const offset = (first.getDay() + 6) % 7;
  const days = new Date(year, month + 1, 0).getDate();
  const today = isoFromDate(new Date());
  const fragment = document.createDocumentFragment();

  for (let blank = 0; blank < offset; blank += 1) {
    fragment.append(document.createElement("span"));
  }

  for (let day = 1; day <= days; day += 1) {
    const date = new Date(year, month, day);
    const iso = isoFromDate(date);
    const button = document.createElement("button");
    button.type = "button";
    button.dataset.iso = iso;
    button.textContent = String(day);
    button.setAttribute("aria-label", formatTrip(iso, iso));
    const column = (offset + day - 1) % 7;
    if (iso === today) button.classList.add("is-today");
    if (rangeStart && iso >= rangeStart && iso <= (rangeEnd || rangeStart)) {
      if (iso === rangeStart) button.classList.add("is-start");
      if (iso === (rangeEnd || rangeStart)) button.classList.add("is-end");
      if (iso !== rangeStart && iso !== rangeEnd) button.classList.add("is-between");
      if (column === 0) button.classList.add("is-edge-start");
      if (column === 6) button.classList.add("is-edge-end");
      button.setAttribute("aria-pressed", "true");
    }
    fragment.append(button);
  }

  calDays.replaceChildren(fragment);
}

function isoFromDate(date) {
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${date.getFullYear()}-${month}-${day}`;
}

function onPlaceInput() {
  const typed = placeInput.value.trim();
  if (!chosen || fold(chosen.name) !== fold(typed)) {
    chosen = null;
    placeZona.hidden = true;
    placeZona.textContent = "";
  }
  window.clearTimeout(searchTimer);
  searchAbort?.abort();
  suggestions = [];
  if (typed.length < 2) {
    suggestions = [];
    hideSuggestions();
    return;
  }
  searchTimer = window.setTimeout(() => lookUp(typed), 280);
}

function onPlaceKey(event) {
  if (placeList.hidden || !suggestions.length) return;
  if (event.key === "ArrowDown") {
    event.preventDefault();
    activeIndex = (activeIndex + 1) % suggestions.length;
    paintSuggestions();
  } else if (event.key === "ArrowUp") {
    event.preventDefault();
    activeIndex = (activeIndex - 1 + suggestions.length) % suggestions.length;
    paintSuggestions();
  } else if (event.key === "Enter") {
    event.preventDefault();
    selectSuggestion(suggestions[activeIndex] || suggestions[0]);
  }
}

async function lookUp(query) {
  searchAbort = new AbortController();
  showSuggestionStatus("Cerco…");
  try {
    const found = await searchPlaces(query, searchAbort.signal);
    if (placeInput.value.trim() !== query) return;
    suggestions = found;
    activeIndex = 0;
    if (!found.length) {
      showSuggestionStatus("Nessun luogo trovato");
      return;
    }
    paintSuggestions();
  } catch (error) {
    if (error.name === "AbortError") return;
    suggestions = [];
    showSuggestionStatus("I suggerimenti non rispondono");
  }
}

function paintSuggestions() {
  placeList.replaceChildren();
  suggestions.forEach((place, index) => {
    const item = document.createElement("li");
    const button = document.createElement("button");
    button.type = "button";
    button.setAttribute("role", "option");
    button.setAttribute("aria-selected", index === activeIndex ? "true" : "false");
    if (index === activeIndex) button.classList.add("is-active");
    const name = document.createElement("span");
    name.className = "suggestion-name";
    name.textContent = place.name;
    button.append(name);
    if (place.detail) {
      const detail = document.createElement("span");
      detail.className = "suggestion-detail";
      detail.textContent = place.detail;
      button.append(detail);
    }
    button.addEventListener("click", () => selectSuggestion(place));
    item.append(button);
    placeList.append(item);
  });
  placeList.hidden = false;
  placeInput.setAttribute("aria-expanded", "true");
}

function showSuggestionStatus(text) {
  placeList.replaceChildren();
  const item = document.createElement("li");
  item.className = "suggestion-empty";
  item.textContent = text;
  placeList.append(item);
  placeList.hidden = false;
  placeInput.setAttribute("aria-expanded", "true");
}

function hideSuggestions() {
  placeList.hidden = true;
  placeList.replaceChildren();
  placeInput.setAttribute("aria-expanded", "false");
}

function selectSuggestion(place) {
  if (!place) return;
  chosen = place;
  rememberSpot(place.name, place.lon, place.lat);
  suggestions = [];
  placeInput.value = place.name;
  placeZona.hidden = !place.area;
  placeZona.textContent = place.area || "";
  hideSuggestions();
  problem.hidden = true;
}

function loadSpots() {
  try {
    const saved = JSON.parse(localStorage.getItem("drop_punti") || "{}");
    Object.entries(saved).forEach(([key, value]) => {
      if (Array.isArray(value) && value.length === 2) spots.set(key, value);
    });
  } catch {
    /* il volo usa i luoghi già noti */
  }
}

loadSpots();

function rememberSpot(name, lon, lat) {
  const x = Number(lon);
  const y = Number(lat);
  if (!name || !Number.isFinite(x) || !Number.isFinite(y)) return;
  const key = fold(name);
  spots.set(key, [x, y]);
  try {
    const saved = JSON.parse(localStorage.getItem("drop_punti") || "{}");
    saved[key] = [x, y];
    localStorage.setItem("drop_punti", JSON.stringify(saved));
  } catch {
    /* la prossima apertura lo cercherà di nuovo */
  }
}

function spotNow(name) {
  if (!name) return null;
  return spots.get(fold(name)) || null;
}

async function spotFor(name) {
  const ready = spotNow(name);
  if (ready) return ready;
  const photon = await lookupPhoton(name);
  if (photon) {
    rememberSpot(name, photon[0], photon[1]);
    return spotNow(name);
  }
  const fallback = await lookupNominatim(name);
  if (!fallback) return null;
  rememberSpot(name, fallback[0], fallback[1]);
  return spotNow(name);
}

async function lookupPhoton(name) {
  try {
    const url = new URL("https://photon.komoot.io/api/");
    url.searchParams.set("q", name);
    url.searchParams.set("limit", "1");
    url.searchParams.set("lang", "default");
    const response = await fetch(url);
    if (!response.ok) return null;
    const data = await response.json();
    const coords = data.features?.[0]?.geometry?.coordinates;
    if (!coords) return null;
    return [Number(coords[0]), Number(coords[1])];
  } catch {
    return null;
  }
}

async function lookupNominatim(name) {
  try {
    const url = new URL("https://nominatim.openstreetmap.org/search");
    url.searchParams.set("q", name);
    url.searchParams.set("format", "json");
    url.searchParams.set("limit", "1");
    const response = await fetch(url, { headers: { Accept: "application/json" } });
    if (!response.ok) return null;
    const data = await response.json();
    const lon = Number(data?.[0]?.lon);
    const lat = Number(data?.[0]?.lat);
    if (!Number.isFinite(lon) || !Number.isFinite(lat)) return null;
    return [lon, lat];
  } catch {
    return null;
  }
}

function warmSpot(name) {
  if (spotNow(name)) return;
  spotFor(name).then((coords) => {
    if (coords) paintMap();
  });
}

function fold(value) {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

async function onSubmit(event) {
  event.preventDefault();
  const typed = placeInput.value.trim();
  const picked = chosen && fold(chosen.name) === fold(typed)
    ? chosen
    : (!placeList.hidden && suggestions[activeIndex]) || null;
  const place = picked ? picked.name : "";
  const area = picked ? picked.area : "";
  const start = rangeStart;
  const end = rangeEnd || rangeStart;

  if (!picked) {
    showProblem(typed ? "Scegli un luogo dall'elenco." : "Scrivi il luogo.");
    placeInput.focus();
    return;
  }
  if (!start) {
    showProblem("Scegli i giorni del viaggio.");
    return;
  }

  const item = {
    id: makeId(place, start),
    start,
    end,
    place,
    area,
    text: "",
    photos: [],
  };
  try {
    await addVacanza(item);
  } catch {
    showProblem("L'album non si è salvato.");
    return;
  }
  closeComposer();
  await render();
  document.querySelector(`a[href="./album.html?id=${CSS.escape(item.id)}"]`)?.scrollIntoView({ block: "center" });
}

function showProblem(text) {
  problem.hidden = false;
  problem.textContent = text;
}

function makeId(place, start) {
  const slug = place
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
  const stamp = Math.random().toString(36).slice(2, 6);
  return `${slug || "vacanza"}-${start}-${stamp}`;
}
