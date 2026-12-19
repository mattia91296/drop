import { getSupabase } from "./supabase.js";
import { tripEnd, tripStart } from "./format.js";

const KEY = "drop_vacanze";
const HIDDEN = "drop_tolti";
const ALIGNED = "drop_allineato";

export async function loadVacanze(seed) {
  const localList = localMerge(seed);
  const supabase = await cloud();
  if (!supabase) return localList;

  try {
    const hidden = new Set(readHidden());
    if (hidden.size) await supabase.from("vacanze").delete().in("id", [...hidden]);
    const remote = (await fetchAll(supabase)).filter((item) => !hidden.has(item.id));
    const byId = new Map(remote.map((item) => [item.id, item]));

    if (!aligned()) {
      const source = remote.length ? read() : localList;
      const uploads = [];
      for (const item of source) {
        if (!item?.id || hidden.has(item.id) || !item.place || !tripStart(item)) continue;
        const current = byId.get(item.id);
        if (!current) {
          const row = itemToRow(item);
          uploads.push(row);
          byId.set(item.id, rowToItem(row));
          continue;
        }
        const photos = unionPhotos(current.photos, item.photos);
        if (photos.length === (current.photos || []).length) continue;
        const merged = { ...current, photos };
        uploads.push(itemToRow(merged));
        byId.set(item.id, merged);
      }
      if (uploads.length) {
        const { error } = await supabase.from("vacanze").upsert(uploads);
        if (error) throw error;
      }
      localStorage.setItem(ALIGNED, "1");
    }

    return (await fetchAll(supabase)).filter((item) => !hidden.has(item.id));
  } catch {
    return localList;
  }
}

export async function deleteVacanza(id) {
  const saved = read().filter((item) => item.id !== id);
  localStorage.setItem(KEY, JSON.stringify(saved));
  const hidden = readHidden();
  if (!hidden.includes(id)) hidden.push(id);
  localStorage.setItem(HIDDEN, JSON.stringify(hidden));
  const supabase = await cloud();
  if (supabase) await supabase.from("vacanze").delete().eq("id", id);
}

export async function addVacanza(item) {
  const saved = read();
  saved.push(item);
  localStorage.setItem(KEY, JSON.stringify(saved));
  const supabase = await cloud();
  if (!supabase) return;
  const { error } = await supabase.from("vacanze").upsert(itemToRow(item));
  if (error) throw error;
}

export async function updateVacanza(item) {
  const saved = read();
  const index = saved.findIndex((entry) => entry.id === item.id);
  if (index >= 0) saved[index] = item;
  else saved.push(item);
  localStorage.setItem(KEY, JSON.stringify(saved));
  const supabase = await cloud();
  if (!supabase) return;
  const { error } = await supabase.from("vacanze").upsert(itemToRow(item));
  if (error) throw error;
}

function localMerge(seed) {
  const saved = read();
  const hidden = new Set(readHidden());
  const byId = new Map();
  for (const item of seed) {
    if (item?.id) byId.set(item.id, item);
  }
  for (const item of saved) {
    if (item?.id) byId.set(item.id, item);
  }
  return [...byId.values()].filter((item) => !hidden.has(item.id));
}

function itemToRow(item) {
  return {
    id: item.id,
    place: item.place,
    area: item.area || "",
    start: tripStart(item),
    end: tripEnd(item),
    text: item.text || "",
    photos: unionPhotos(item.photos, []),
  };
}

function rowToItem(row) {
  return {
    id: row.id,
    place: row.place,
    area: row.area || "",
    start: row.start,
    end: row.end,
    text: row.text || "",
    photos: Array.isArray(row.photos) ? row.photos : [],
  };
}

function unionPhotos(left, right) {
  const map = new Map();
  for (const shot of [...(left || []), ...(right || [])]) {
    if (shot?.id) map.set(shot.id, { id: shot.id });
    else if (shot?.src) map.set(`src:${shot.src}`, { src: shot.src, alt: shot.alt || "" });
  }
  return [...map.values()];
}

async function fetchAll(supabase) {
  const { data, error } = await supabase.from("vacanze").select("*");
  if (error) throw error;
  return (data || []).map(rowToItem);
}

async function cloud() {
  const supabase = await getSupabase();
  if (!supabase) return null;
  const { data } = await supabase.auth.getSession();
  if (!data.session) return null;
  return supabase;
}

function aligned() {
  return localStorage.getItem(ALIGNED) === "1";
}

function read() {
  try {
    const raw = localStorage.getItem(KEY);
    const list = raw ? JSON.parse(raw) : [];
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

function readHidden() {
  try {
    const raw = localStorage.getItem(HIDDEN);
    const list = raw ? JSON.parse(raw) : [];
    return Array.isArray(list) ? list.filter((id) => typeof id === "string") : [];
  } catch {
    return [];
  }
}
