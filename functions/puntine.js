const KEY = "drop_puntine";

export function loadPuntine() {
  try {
    const raw = localStorage.getItem(KEY);
    const list = raw ? JSON.parse(raw) : [];
    return Array.isArray(list) ? list.filter((pin) => pin && typeof pin.id === "string") : [];
  } catch {
    return [];
  }
}

export function createPuntina(album, albumId) {
  const pin = {
    id: newId(),
    place: album?.place || "",
    area: album?.area || "",
    albumId: albumId || album?.id || "",
  };
  const list = loadPuntine();
  list.push(pin);
  save(list);
  return pin;
}

export function reassignPuntina(id, albumId) {
  const list = loadPuntine();
  const pin = list.find((entry) => entry.id === id);
  if (!pin) return null;
  pin.albumId = albumId || "";
  save(list);
  return pin;
}

export function puntineForAlbum(albumId) {
  if (!albumId) return [];
  return loadPuntine().filter((pin) => pin.albumId === albumId);
}

export function detachAlbum(albumId) {
  const list = loadPuntine();
  let changed = false;
  for (const pin of list) {
    if (pin.albumId === albumId) {
      pin.albumId = "";
      changed = true;
    }
  }
  if (changed) save(list);
}

function save(list) {
  localStorage.setItem(KEY, JSON.stringify(list));
}

function newId() {
  const bytes = new Uint8Array(5);
  crypto.getRandomValues(bytes);
  return [...bytes].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}
