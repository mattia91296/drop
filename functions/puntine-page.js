import { requireSession } from "./session.js";
import { ricordi } from "./ricordi.js";
import { loadVacanze } from "./vacanze.js";
import { formatTrip, tripEnd, tripStart } from "./format.js";
import { createPuntina, loadPuntine, reassignPuntina } from "./puntine.js";
import { openPinSheet } from "./scegli-puntina.js";

const session = await requireSession();
if (!session) throw new Error("no session");

const empty = document.getElementById("empty");
const list = document.getElementById("pinList");
const sheet = document.getElementById("pinSheet");
const nodes = {
  sheet,
  title: document.getElementById("pinTitle"),
  lead: document.getElementById("pinLead"),
  list: document.getElementById("pinAlbums"),
};

document.getElementById("newPin").addEventListener("click", onNewPin);
document.getElementById("pinCancel").addEventListener("click", closeSheet);
document.getElementById("pinForm").addEventListener("submit", (event) => event.preventDefault());
sheet.addEventListener("click", (event) => {
  if (event.target === sheet) closeSheet();
});
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && !sheet.hidden) closeSheet();
});

render();
fitWordmark();
document.fonts.ready.then(fitWordmark);
window.addEventListener("resize", fitWordmark);

async function render() {
  const vacanze = await loadVacanze(ricordi);
  const pins = loadPuntine().slice().reverse();
  empty.hidden = pins.length > 0;
  list.replaceChildren();
  pins.forEach((pin) => {
    const album = vacanze.find((item) => item.id === pin.albumId);
    const row = document.createElement("li");
    const button = document.createElement("button");
    button.type = "button";
    const name = document.createElement("strong");
    name.textContent = pin.place || "Puntina";
    const meta = document.createElement("small");
    meta.textContent = album
      ? `Apre ${album.place}, ${formatTrip(tripStart(album), tripEnd(album))}`
      : "Scegli l'album";
    button.append(name, meta);
    button.addEventListener("click", () => {
      openPinSheet(pin, nodes, (albumId) => {
        reassignPuntina(pin.id, albumId);
        render();
      });
    });
    row.append(button);
    list.append(row);
  });
}

function onNewPin() {
  openPinSheet({ id: "", place: "", area: "", albumId: "" }, nodes, async (albumId) => {
    const vacanze = await loadVacanze(ricordi);
    const album = vacanze.find((item) => item.id === albumId);
    createPuntina(album || { place: "", area: "" }, albumId);
    render();
  });
}

function closeSheet() {
  sheet.hidden = true;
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
