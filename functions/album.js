import { requireSession } from "./session.js";
import { ricordi } from "./ricordi.js";
import { loadVacanze, updateVacanza } from "./vacanze.js";
import { formatTrip, tripEnd, tripStart } from "./format.js";
import { addFoto, fotoBlob, fotoUrl, removeFoto, syncFoto } from "./foto.js";
import { createPuntina, loadPuntine, puntineForAlbum, reassignPuntina } from "./puntine.js";
import { openPinSheet } from "./scegli-puntina.js";
import { zipFiles } from "./zip.js";

const session = await requireSession();
if (!session) throw new Error("no session");

syncFoto();

const params = new URLSearchParams(window.location.search);
const missing = document.getElementById("missing");
const missingTitle = document.getElementById("missingTitle");
const missingText = document.getElementById("missingText");
const missingPin = document.getElementById("missingPin");
const album = document.getElementById("album");
const gallery = document.getElementById("gallery");
const problem = document.getElementById("problem");
const photoInput = document.getElementById("photoInput");
const addBtn = document.getElementById("addBtn");
const shareBtn = document.getElementById("shareBtn");
const zipBtn = document.getElementById("zipBtn");
const confirmBox = document.getElementById("confirm");
const confirmAsk = document.getElementById("confirmAsk");
const confirmPlace = document.getElementById("confirmPlace");
const viewer = document.getElementById("viewer");
const viewerTrack = document.getElementById("viewerTrack");
const viewerBefore = document.getElementById("viewerBefore");
const viewerPhoto = document.getElementById("viewerPhoto");
const viewerAfter = document.getElementById("viewerAfter");
const viewerBars = document.getElementById("viewerBars");
const pinSheet = document.getElementById("pinSheet");
const pinNodes = {
  sheet: pinSheet,
  title: document.getElementById("pinTitle"),
  lead: document.getElementById("pinLead"),
  list: document.getElementById("pinAlbums"),
};
const picked = new Set();
let item = null;
let pin = null;
let activePin = null;
let viewerIndex = 0;
let swipe = null;
let selecting = false;
let holdTimer = 0;
let ignoreClick = false;
let urls = [];
let wired = false;
let renderToken = 0;
let playing = false;
let settling = false;
let storyElapsed = 0;
let storyOrigin = 0;
let storyFrame = 0;
let storyPaused = false;
let storyHold = 0;
let shareFiles = [];
let shareToken = 0;
const STORY_MS = 5200;

fitWordmark();
document.fonts.ready.then(fitWordmark);
window.addEventListener("resize", fitWordmark);
paint();

async function vacanze() {
  return loadVacanze(ricordi);
}

async function paint() {
  const pinId = params.get("pin");
  const list = await vacanze();
  pin = pinId ? loadPin(pinId) : null;
  item = pin
    ? list.find((ricordo) => ricordo.id === pin.albumId) || null
    : list.find((ricordo) => ricordo.id === params.get("id")) || null;

  if (!item) {
    showMissing(pin ? "pin" : "gone");
    return;
  }

  missing.hidden = true;
  missingPin.hidden = true;
  album.hidden = false;
  document.title = `${item.place} • DROP`;
  document.getElementById("place").textContent = item.place;
  const time = document.getElementById("when");
  time.dateTime = tripStart(item);
  time.textContent = formatTrip(tripStart(item), tripEnd(item));
  const area = document.getElementById("area");
  area.hidden = !item.area;
  area.textContent = item.area || "";
  const text = document.getElementById("text");
  text.hidden = !item.text;
  text.textContent = item.text || "";
  wire();
  renderPhotos();
}

function loadPin(id) {
  return loadPuntine().find((entry) => entry.id === id) || null;
}

function showMissing(kind) {
  closeViewer();
  album.hidden = true;
  addBtn.hidden = true;
  missing.hidden = false;
  if (kind === "pin") {
    missingTitle.textContent = pin.place || "Puntina";
    missingText.textContent = "Scegli l'album che apre.";
    missingPin.hidden = false;
    document.title = `${pin.place || "Puntina"} • DROP`;
    wire();
    return;
  }
  missingTitle.textContent = "Album assente";
  missingText.textContent = "Questo ricordo non è nel planisfero.";
  missingPin.hidden = true;
  document.title = "Album • DROP";
}

function wire() {
  if (wired) return;
  wired = true;
  photoInput.addEventListener("change", onFiles);
  addBtn.addEventListener("click", onAddClick);
  shareBtn.addEventListener("click", onShareClick);
  zipBtn.addEventListener("click", onZip);
  missingPin.addEventListener("click", onPinClick);
  document.getElementById("keepBtn").addEventListener("click", closeConfirm);
  document.getElementById("confirmForm").addEventListener("submit", eraseSelected);
  confirmBox.addEventListener("click", (event) => {
    if (event.target === confirmBox) closeConfirm();
  });
  document.getElementById("viewerClose").addEventListener("click", closeViewer);
  viewer.addEventListener("pointerdown", onViewerDown);
  viewer.addEventListener("pointermove", onViewerMove);
  viewer.addEventListener("pointerup", onViewerUp);
  viewer.addEventListener("pointercancel", onViewerCancel);
  document.getElementById("pinCancel").addEventListener("click", closePinSheet);
  document.getElementById("pinForm").addEventListener("submit", (event) => event.preventDefault());
  pinSheet.addEventListener("click", (event) => {
    if (event.target === pinSheet) closePinSheet();
  });
  document.addEventListener("keydown", onKey);
  document.addEventListener("visibilitychange", () => {
    if (viewer.hidden) return;
    if (document.hidden) pauseStoryClock();
    else if (playing) runStory();
  });
}

function onKey(event) {
  if (!viewer.hidden) {
    if (event.key === "Escape") closeViewer();
    if (event.key === "ArrowLeft") stepViewer(-1);
    if (event.key === "ArrowRight") stepViewer(1);
    if (event.key === " " && event.target.tagName !== "BUTTON") {
      event.preventDefault();
      if (storyPaused) runStory();
      else pauseStoryClock();
    }
    return;
  }
  if (event.key !== "Escape") return;
  if (!confirmBox.hidden) {
    closeConfirm();
    return;
  }
  if (!pinSheet.hidden) {
    closePinSheet();
    return;
  }
  if (selecting) exitSelection();
}

function fitWordmark() {
  const name = document.querySelector(".album-bar .wordmark-name");
  const sub = document.querySelector(".album-bar .wordmark-sub");
  if (!name || !sub) return;
  sub.style.letterSpacing = "0.08em";
  const target = name.getBoundingClientRect().width;
  const base = sub.getBoundingClientRect().width;
  const gaps = Math.max(sub.textContent.length - 1, 1);
  const extra = (target - base) / gaps;
  if (extra > 0) sub.style.letterSpacing = `${extra}px`;
}

function pinsInView() {
  if (pin) return [pin];
  if (!item) return [];
  return puntineForAlbum(item.id);
}

function onPinClick() {
  const mine = pinsInView();
  if (!pin && mine.length > 1) {
    window.location.href = "./puntine.html";
    return;
  }
  activePin = mine[0] || {
    id: "",
    place: item?.place || pin?.place || "",
    area: item?.area || "",
    albumId: item?.id || "",
  };
  openPinSheet(activePin, pinNodes, onPinChosen);
}

function onPinChosen(albumId) {
  if (!activePin?.id) {
    activePin = createPuntina(item || { place: activePin.place, area: activePin.area }, albumId);
  } else {
    activePin = reassignPuntina(activePin.id, albumId) || activePin;
  }
  if (params.get("pin")) {
    pin = activePin;
    exitSelection();
    closeViewer();
    paint();
  }
}

function closePinSheet() {
  pinSheet.hidden = true;
}

async function onZip() {
  const photos = currentPhotos();
  if (!photos.length || !item) return;
  zipBtn.disabled = true;
  problem.hidden = true;
  try {
    const files = [{ name: "stampa.txt", data: new TextEncoder().encode(printNote()) }];
    for (const shot of photos) {
      const blob = shot.id ? await fotoBlob(shot.id) : await fetch(shot.src).then((response) => response.blob());
      if (!blob) continue;
      files.push({
        name: `${String(files.length).padStart(2, "0")}.jpg`,
        data: new Uint8Array(await blob.arrayBuffer()),
      });
    }
    if (files.length < 2) throw new Error("vuoto");
    const url = URL.createObjectURL(zipFiles(files));
    const link = document.createElement("a");
    link.href = url;
    link.download = `${safeName(item.place)}.zip`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
  } catch {
    problem.hidden = false;
    problem.textContent = "L'album non si è preparato.";
  }
  zipBtn.disabled = false;
}

function printNote() {
  const lines = [item.place, formatTrip(tripStart(item), tripEnd(item))];
  if (item.area) lines.push(item.area);
  if (item.text) lines.push("", item.text);
  lines.push("");
  return lines.join("\n");
}

function safeName(place) {
  const clean = String(place || "album").replace(/[\\/:*?"<>|]/g, "").trim();
  return clean || "album";
}

function currentPhotos() {
  return Array.isArray(item?.photos) ? item.photos.filter((shot) => shot?.src || shot?.id) : [];
}

async function onFiles() {
  const files = [...photoInput.files];
  photoInput.value = "";
  if (!files.length || !item) return;

  problem.hidden = true;
  photoInput.disabled = true;
  const added = [];
  for (const file of files) {
    try {
      added.push({ id: await addFoto(item.id, file) });
    } catch {
      problem.hidden = false;
      problem.textContent = "Una foto non si è aperta.";
    }
  }
  photoInput.disabled = false;
  if (!added.length) return;

  const current = Array.isArray(item.photos) ? item.photos : [];
  item.photos = [...current, ...added];
  await savePhotos();
  await renderPhotos();
}

async function savePhotos() {
  await updateVacanza({
    ...item,
    photos: item.photos.map((shot) => (shot.src ? { src: shot.src, alt: shot.alt || "" } : { id: shot.id })),
  });
}

function photoKey(shot, index) {
  if (shot?.id) return shot.id;
  if (shot?.src) return `src:${shot.src}`;
  return `i:${index}`;
}

function onAddClick() {
  if (selecting) askErase();
  else photoInput.click();
}

function askErase() {
  const count = picked.size;
  if (!count) return;
  const many = count > 1;
  confirmAsk.textContent = many ? "Eliminare queste foto?" : "Eliminare questa foto?";
  confirmPlace.textContent = `${count} foto`;
  confirmPlace.hidden = !many;
  confirmBox.hidden = false;
}

function closeConfirm() {
  confirmBox.hidden = true;
}

function exitSelection() {
  closeConfirm();
  selecting = false;
  picked.clear();
  ignoreClick = false;
  shareFiles = [];
  shareToken += 1;
  shareBtn.hidden = true;
  shareBtn.disabled = false;
  document.body.classList.remove("is-selecting");
  addBtn.setAttribute("aria-label", "Aggiungi foto");
  document.querySelectorAll(".shot").forEach((shot) => shot.classList.remove("is-picked"));
}

function selectedShots() {
  const photos = Array.isArray(item?.photos) ? item.photos : [];
  return photos.filter((shot, index) => picked.has(photoKey(shot, index)));
}

async function buildShareFiles() {
  const shots = selectedShots();
  const files = [];
  for (let index = 0; index < shots.length; index += 1) {
    const shot = shots[index];
    const blob = shot.id ? await fotoBlob(shot.id, item.id) : await fetch(shot.src).then((response) => response.blob());
    if (!blob) continue;
    const type = blob.type || "image/jpeg";
    const ext = type.includes("png") ? "png" : "jpg";
    files.push(new File([blob], `${safeName(item.place)}-${index + 1}.${ext}`, { type }));
  }
  return files;
}

async function prepareShare() {
  const token = ++shareToken;
  shareBtn.hidden = false;
  shareBtn.disabled = true;
  try {
    const files = await buildShareFiles();
    if (token !== shareToken) return;
    shareFiles = files;
  } catch {
    if (token !== shareToken) return;
    shareFiles = [];
  }
  shareBtn.disabled = false;
}

function onShareClick() {
  if (!selecting || !picked.size) return;
  problem.hidden = true;
  const files = shareFiles;
  if (!files.length) {
    problem.hidden = false;
    problem.textContent = "Le foto si stanno preparando.";
    prepareShare();
    return;
  }
  if (!navigator.share || (navigator.canShare && !navigator.canShare({ files }))) {
    problem.hidden = false;
    problem.textContent = "La condivisione non è disponibile.";
    return;
  }
  navigator.share({ files }).catch((error) => {
    if (error?.name === "AbortError") return;
    problem.hidden = false;
    problem.textContent = "Le foto non si sono condivise.";
  });
}

async function eraseSelected(event) {
  event.preventDefault();
  const ids = [...picked];
  const photos = Array.isArray(item.photos) ? item.photos : [];
  const blobIds = photos
    .filter((shot, index) => shot?.id && ids.includes(photoKey(shot, index)))
    .map((shot) => shot.id);
  item.photos = photos.filter((shot, index) => !ids.includes(photoKey(shot, index)));
  await savePhotos();
  exitSelection();
  try {
    await removeFoto(blobIds);
  } catch {
    /* la foto esce dall'album anche se il file resta */
  }
  await renderPhotos();
}

function bindHold(shot, key) {
  let start = null;
  const release = () => {
    start = null;
    window.clearTimeout(holdTimer);
    holdTimer = 0;
  };
  shot.addEventListener("contextmenu", (event) => event.preventDefault());
  shot.addEventListener("pointerdown", (event) => {
    if (event.button !== 0) return;
    start = { x: event.clientX, y: event.clientY };
    window.clearTimeout(holdTimer);
    holdTimer = window.setTimeout(() => {
      holdTimer = 0;
      ignoreClick = true;
      selecting = true;
      picked.add(key);
      document.body.classList.add("is-selecting");
      addBtn.setAttribute("aria-label", "Elimina selezionate");
      paintPick();
      prepareShare();
    }, 450);
  });
  shot.addEventListener("pointermove", (event) => {
    if (!start) return;
    if (Math.hypot(event.clientX - start.x, event.clientY - start.y) > 12) release();
  });
  shot.addEventListener("pointerup", release);
  shot.addEventListener("pointercancel", release);
  shot.addEventListener("click", (event) => {
    if (ignoreClick) {
      event.preventDefault();
      ignoreClick = false;
      return;
    }
    if (!selecting) {
      event.preventDefault();
      openViewer(shot);
      return;
    }
    event.preventDefault();
    if (picked.has(key)) picked.delete(key);
    else picked.add(key);
    if (!picked.size) exitSelection();
    else {
      paintPick();
      prepareShare();
    }
  });
}

function frames() {
  return [...gallery.querySelectorAll(".shot")];
}

function openViewer(shot) {
  const list = frames();
  const index = list.indexOf(shot);
  if (index < 0) return;
  viewerIndex = index;
  storyElapsed = 0;
  settling = false;
  swipe = null;
  showFrame();
  viewer.hidden = false;
  playing = frames().length > 1;
  paintBars();
  if (playing) runStory();
}

function closeViewer() {
  stopStories();
  settling = false;
  swipe = null;
  window.clearTimeout(storyHold);
  storyHold = 0;
  viewer.hidden = true;
  clearSlide(viewerBefore);
  clearSlide(viewerPhoto);
  clearSlide(viewerAfter);
}

function clearSlide(slide) {
  slide.querySelectorAll("img").forEach((img) => {
    img.removeAttribute("src");
    img.alt = "";
  });
}

function showFrame() {
  const list = frames();
  if (!list[viewerIndex]?.querySelector("img")?.src) {
    closeViewer();
    return;
  }
  paintSlot(viewerBefore, -1);
  paintSlot(viewerPhoto, 0);
  paintSlot(viewerAfter, 1);
  setTrack(0, false);
  paintBars();
}

function paintSlot(slide, offset) {
  const source = frames()[viewerIndex + offset]?.querySelector("img");
  const back = slide.querySelector(".back");
  const front = slide.querySelector(".front");
  if (!source?.src) {
    clearSlide(slide);
    return;
  }
  back.src = source.src;
  front.src = source.src;
  front.alt = source.alt || "";
}

function paintBars() {
  const list = frames();
  viewerBars.hidden = list.length < 2;
  viewerBars.replaceChildren();
  if (list.length < 2) return;
  const width = viewer.clientWidth || window.innerWidth || 1;
  const gap = Math.max(0, Math.min(3, Math.floor((width * 0.16) / Math.max(list.length - 1, 1))));
  viewerBars.style.gap = `${gap}px`;
  list.forEach((_, index) => {
    const bar = document.createElement("span");
    bar.className = "viewer-bar";
    const fill = document.createElement("i");
    fill.style.transform = index < viewerIndex ? "scaleX(1)" : "scaleX(0)";
    bar.append(fill);
    viewerBars.append(bar);
  });
}

function stopStories() {
  playing = false;
  storyPaused = false;
  storyElapsed = 0;
  cancelAnimationFrame(storyFrame);
  storyFrame = 0;
}

function pauseStoryClock() {
  if (!playing || storyPaused) return;
  storyPaused = true;
  storyElapsed = Math.min(STORY_MS, performance.now() - storyOrigin);
  cancelAnimationFrame(storyFrame);
  storyFrame = 0;
}

function runStory() {
  cancelAnimationFrame(storyFrame);
  storyFrame = 0;
  if (!playing || viewer.hidden || frames().length < 2) return;
  storyPaused = false;
  storyOrigin = performance.now() - storyElapsed;
  const fill = viewerBars.children[viewerIndex]?.firstElementChild;
  const tick = (now) => {
    if (!playing || storyPaused || viewer.hidden) return;
    const progress = Math.min(1, (now - storyOrigin) / STORY_MS);
    if (fill) fill.style.transform = `scaleX(${progress})`;
    if (progress < 1) storyFrame = requestAnimationFrame(tick);
    else advanceStory();
  };
  storyFrame = requestAnimationFrame(tick);
}

function advanceStory() {
  if (viewerIndex >= frames().length - 1) {
    closeViewer();
    return;
  }
  const width = viewer.clientWidth || 1;
  settle(1, -width, true);
}

function setTrack(dx, animate) {
  viewerTrack.classList.toggle("is-animating", animate);
  viewerTrack.style.transform = `translateX(calc(-33.333333% + ${dx}px))`;
}

function stepViewer(delta) {
  const list = frames();
  if (list.length < 2) return;
  const next = viewerIndex + delta;
  if (next < 0) {
    storyElapsed = 0;
    paintBars();
    if (playing) runStory();
    return;
  }
  if (next >= list.length) {
    closeViewer();
    return;
  }
  viewerIndex = next;
  storyElapsed = 0;
  showFrame();
  if (playing) runStory();
}

function onViewerDown(event) {
  if (settling || event.button !== 0 || event.target.closest("button")) return;
  if (frames().length < 2) return;
  swipe = { x: event.clientX, y: event.clientY, id: event.pointerId, dx: 0, dy: 0, axis: "", held: false };
  pauseStoryClock();
  window.clearTimeout(storyHold);
  storyHold = window.setTimeout(() => {
    storyHold = 0;
    if (!swipe || swipe.axis) return;
    swipe.held = true;
  }, 180);
  viewerTrack.classList.remove("is-animating");
  try { viewer.setPointerCapture(event.pointerId); } catch { /* il gesto resta sul riquadro */ }
}

function onViewerMove(event) {
  if (!swipe || swipe.id !== event.pointerId) return;
  const dx = event.clientX - swipe.x;
  const dy = event.clientY - swipe.y;
  if (!swipe.axis) {
    if (Math.hypot(dx, dy) < 8) return;
    swipe.axis = Math.abs(dx) > Math.abs(dy) ? "x" : "y";
    swipe.held = false;
    window.clearTimeout(storyHold);
    storyHold = 0;
  }
  swipe.dx = dx;
  swipe.dy = dy;
  if (swipe.axis !== "x") return;
  setTrack(dx, false);
}

function onViewerUp(event) {
  if (!swipe || swipe.id !== event.pointerId) return;
  const dx = swipe.axis === "x" ? swipe.dx : 0;
  const dy = swipe.dy;
  const tapped = !swipe.axis && !swipe.held;
  const held = swipe.held;
  const axis = swipe.axis;
  swipe = null;
  window.clearTimeout(storyHold);
  storyHold = 0;
  if (axis === "y" && dy > 90) {
    closeViewer();
    return;
  }
  if (held || axis === "y") {
    if (playing) runStory();
    return;
  }
  if (tapped) {
    const width = viewer.clientWidth || 1;
    stepViewer(event.clientX < width / 2 ? -1 : 1);
    return;
  }
  const width = viewer.clientWidth || 1;
  const list = frames();
  const goingNext = dx < 0;
  const atEnd = goingNext ? viewerIndex >= list.length - 1 : viewerIndex <= 0;
  if (Math.abs(dx) < Math.min(72, width * 0.18) || atEnd) {
    setTrack(0, true);
    if (playing) runStory();
    return;
  }
  settle(goingNext ? 1 : -1, goingNext ? -width : width);
}

function onViewerCancel() {
  window.clearTimeout(storyHold);
  storyHold = 0;
  if (!swipe) return;
  swipe = null;
  setTrack(0, true);
  if (playing) runStory();
}

function settle(dir, target, andContinue) {
  if (settling) return;
  settling = true;
  pauseStoryClock();
  viewerTrack.classList.toggle("is-glide", !!andContinue);
  setTrack(target, true);
  const finish = () => {
    if (!settling) return;
    settling = false;
    viewerTrack.removeEventListener("transitionend", finish);
    window.clearTimeout(timer);
    viewerTrack.classList.remove("is-glide");
    const next = viewerIndex + dir;
    if (next < 0 || next >= frames().length) {
      setTrack(0, false);
      if (playing) runStory();
      return;
    }
    viewerIndex = next;
    storyElapsed = 0;
    showFrame();
    if (playing && !viewer.hidden) runStory();
  };
  const timer = window.setTimeout(finish, andContinue ? 480 : 360);
  viewerTrack.addEventListener("transitionend", finish);
}

function paintPick() {
  shareBtn.hidden = !selecting;
  document.querySelectorAll(".shot").forEach((shot) => {
    shot.classList.toggle("is-picked", picked.has(shot.dataset.id));
  });
}

async function renderPhotos() {
  const token = ++renderToken;
  const current = item;
  urls.forEach((url) => URL.revokeObjectURL(url));
  urls = [];
  const photos = currentPhotos();
  const empty = photos.length === 0;
  gallery.classList.toggle("is-empty", empty);
  addBtn.hidden = empty;
  zipBtn.hidden = empty;
  gallery.replaceChildren();

  for (let index = 0; index < photos.length; index += 1) {
    const shot = photos[index];
    const key = photoKey(shot, index);
    const button = document.createElement("button");
    button.type = "button";
    button.className = "shot";
    button.dataset.id = key;
    if (picked.has(key)) button.classList.add("is-picked");
    const img = document.createElement("img");
    img.alt = shot.alt || current.place;
    img.draggable = false;
    if (shot.src) img.src = shot.src;
    else {
      const url = await fotoUrl(shot.id, current.id);
      if (token !== renderToken) {
        if (url) URL.revokeObjectURL(url);
        return;
      }
      if (url) {
        urls.push(url);
        img.src = url;
      }
    }
    const mark = document.createElement("span");
    mark.className = "pick";
    mark.setAttribute("aria-hidden", "true");
    button.append(img, mark);
    bindHold(button, key);
    gallery.append(button);
  }

  if (!empty) return;
  const plus = document.createElement("label");
  plus.className = "plus-tile";
  plus.htmlFor = "photoInput";
  plus.setAttribute("aria-label", "Aggiungi foto");
  plus.textContent = "+";
  gallery.append(plus);
}
