import { ricordi } from "./ricordi.js";
import { loadVacanze } from "./vacanze.js";
import { formatTrip, tripEnd, tripStart } from "./format.js";

export async function openPinSheet(pin, nodes, onChoose) {
  nodes.title.textContent = pin.place || "Puntina";
  nodes.lead.textContent = "Scegli l'album che apre.";
  const items = (await loadVacanze(ricordi))
    .filter((item) => item && item.id && item.place && tripStart(item))
    .sort((a, b) => tripStart(b).localeCompare(tripStart(a)));
  nodes.list.replaceChildren();
  items.forEach((item) => {
    const row = document.createElement("li");
    const button = document.createElement("button");
    button.type = "button";
    if (item.id === pin.albumId) button.classList.add("is-current");
    const name = document.createElement("span");
    name.textContent = item.place;
    const when = document.createElement("small");
    when.textContent = formatTrip(tripStart(item), tripEnd(item));
    button.append(name, when);
    button.addEventListener("click", () => {
      nodes.sheet.hidden = true;
      onChoose(item.id);
    });
    row.append(button);
    nodes.list.append(row);
  });
  nodes.sheet.hidden = false;
}
