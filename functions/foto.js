import { getSupabase } from "./supabase.js";

const DB_NAME = "drop";
const STORE = "foto";
const BUCKET = "foto";

export async function addFoto(vacanzaId, file) {
  const blob = await shrink(file);
  const id = `${vacanzaId}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
  await uploadBlob(vacanzaId, id, blob);
  const database = await open();
  await run(database, "readwrite", (store) => store.put({ id, vacanzaId, blob }));
  return id;
}

export async function syncFoto() {
  const supabase = await cloud();
  if (!supabase) return;
  const database = await open();
  const rows = await run(database, "readonly", (store) => store.getAll());
  const byAlbum = new Map();
  for (const row of rows || []) {
    if (!row?.blob || !row.vacanzaId || !row.id) continue;
    const group = byAlbum.get(row.vacanzaId) || [];
    group.push(row);
    byAlbum.set(row.vacanzaId, group);
  }
  for (const [vacanzaId, group] of byAlbum) {
    const { data: existing } = await supabase.storage.from(BUCKET).list(vacanzaId, { limit: 1000 });
    const names = new Set((existing || []).map((file) => file.name));
    for (const row of group) {
      if (names.has(`${row.id}.jpg`)) continue;
      try {
        await uploadBlob(vacanzaId, row.id, row.blob);
      } catch {
        /* la prossima apertura ci riprova */
      }
    }
  }
}

export async function removeFoto(ids) {
  const list = (ids || []).filter((id) => typeof id === "string" && id);
  if (!list.length) return;
  const database = await open();
  const rows = await run(database, "readonly", (store) => store.getAll());
  const paths = (rows || [])
    .filter((row) => list.includes(row.id))
    .map((row) => pathFor(row.vacanzaId, row.id));
  await removeStored(paths);
  await new Promise((resolve, reject) => {
    const tx = database.transaction(STORE, "readwrite");
    const store = tx.objectStore(STORE);
    list.forEach((id) => store.delete(id));
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function deleteFoto(vacanzaId) {
  const database = await open();
  const rows = await run(database, "readonly", (store) => store.getAll());
  const ids = (rows || [])
    .filter((row) => row.vacanzaId === vacanzaId)
    .map((row) => row.id);
  await removeStored(ids.map((id) => pathFor(vacanzaId, id)));
  const supabase = await cloud();
  if (supabase) {
    const { data: remote } = await supabase.storage.from(BUCKET).list(vacanzaId, { limit: 1000 });
    const paths = (remote || []).map((file) => `${vacanzaId}/${file.name}`);
    await removeStored(paths);
  }
  if (!ids.length) return;
  await new Promise((resolve, reject) => {
    const tx = database.transaction(STORE, "readwrite");
    const store = tx.objectStore(STORE);
    ids.forEach((id) => store.delete(id));
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function fotoUrl(id, vacanzaId) {
  const blob = await fotoBlob(id, vacanzaId);
  if (!blob) return "";
  return URL.createObjectURL(blob);
}

export async function fotoBlob(id, vacanzaId) {
  const database = await open();
  const row = await run(database, "readonly", (store) => store.get(id));
  if (row?.blob) return row.blob;
  const supabase = await cloud();
  if (!supabase || !vacanzaId) return null;
  const { data, error } = await supabase.storage.from(BUCKET).download(pathFor(vacanzaId, id));
  if (error || !data) return null;
  await run(database, "readwrite", (store) => store.put({ id, vacanzaId, blob: data }));
  return data;
}

function open() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => {
      const base = request.result;
      if (!base.objectStoreNames.contains(STORE)) {
        base.createObjectStore(STORE, { keyPath: "id" });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function run(database, mode, action) {
  return new Promise((resolve, reject) => {
    const tx = database.transaction(STORE, mode);
    const request = action(tx.objectStore(STORE));
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function cloud() {
  const supabase = await getSupabase();
  if (!supabase) return null;
  const { data } = await supabase.auth.getSession();
  if (!data.session) return null;
  return supabase;
}

function pathFor(vacanzaId, id) {
  return `${vacanzaId}/${id}.jpg`;
}

async function uploadBlob(vacanzaId, id, blob) {
  const supabase = await cloud();
  if (!supabase) return;
  const { error } = await supabase.storage.from(BUCKET).upload(pathFor(vacanzaId, id), blob, {
    contentType: "image/jpeg",
    upsert: true,
  });
  if (error) throw error;
}

async function removeStored(paths) {
  const list = (paths || []).filter(Boolean);
  const supabase = await cloud();
  if (!supabase || !list.length) return;
  await supabase.storage.from(BUCKET).remove(list);
}

async function shrink(file) {
  const bitmap = await createImageBitmap(file);
  const max = 3200;
  const scale = Math.min(1, max / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  canvas.getContext("2d").drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.9));
  if (!blob) throw new Error("foto");
  return blob;
}
