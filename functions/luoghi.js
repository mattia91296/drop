const cache = new Map();

const KIND = { R: "R", W: "W", N: "N", relation: "R", way: "W", node: "N" };
const RANK = { city: 0, locality: 1, district: 2, state: 3, country: 4, county: 5 };

export async function searchPlaces(query, signal) {
  const key = fold(query);
  if (cache.has(key)) return cache.get(key);

  let found = [];
  try {
    found = await photon(query, signal);
  } catch (error) {
    if (error.name === "AbortError") throw error;
  }
  const places = found.length ? await inItalian(found, signal) : await nominatimSearch(query, signal);
  cache.set(key, places);
  if (cache.size > 40) cache.delete(cache.keys().next().value);
  return places;
}

async function photon(query, signal) {
  const url = new URL("https://photon.komoot.io/api/");
  url.searchParams.set("q", query);
  url.searchParams.set("lang", "default");
  url.searchParams.set("limit", "12");
  const response = await fetch(url, { signal });
  if (!response.ok) throw new Error("luoghi");
  const data = await response.json();
  return pick(data.features || []).slice(0, 5);
}

function pick(features) {
  const best = new Map();
  const order = [];
  features.forEach((feature) => {
    const props = feature.properties || {};
    if (!isPlace(props)) return;
    const key = `${fold(props.name)}|${props.countrycode || ""}`;
    const current = best.get(key);
    if (!current) {
      best.set(key, feature);
      order.push(key);
      return;
    }
    const currentRank = RANK[current.properties.type] ?? 9;
    const nextRank = RANK[props.type] ?? 9;
    if (nextRank < currentRank) best.set(key, feature);
  });
  return order.map((key) => best.get(key));
}

function isPlace(props) {
  if (!props.name || !props.osm_id || !props.osm_type) return false;
  if (props.type === "street" || props.type === "house") return false;
  if (props.type in RANK) return true;
  return ["island", "islet", "archipelago", "town", "village"].includes(props.osm_value);
}

async function nominatimSearch(query, signal) {
  const url = new URL("https://nominatim.openstreetmap.org/search");
  url.searchParams.set("q", query);
  url.searchParams.set("format", "jsonv2");
  url.searchParams.set("addressdetails", "1");
  url.searchParams.set("limit", "5");
  url.searchParams.set("accept-language", "it");
  const response = await fetch(url, { signal, headers: { "Accept-Language": "it" } });
  if (!response.ok) throw new Error("luoghi");
  const rows = await response.json();
  return rows.map(fromNominatim).filter(Boolean);
}

async function inItalian(features, signal) {
  if (!features.length) return [];
  const url = new URL("https://nominatim.openstreetmap.org/lookup");
  url.searchParams.set("osm_ids", features.map((feature) => osmId(feature.properties)).join(","));
  url.searchParams.set("format", "jsonv2");
  url.searchParams.set("addressdetails", "1");
  url.searchParams.set("accept-language", "it");

  try {
    const response = await fetch(url, { signal, headers: { "Accept-Language": "it" } });
    if (!response.ok) return features.map(fromPhoton);
    const rows = await response.json();
    const byId = new Map(rows.map((row) => [osmId(row), row]));
    return features.map((feature) => {
      const row = byId.get(osmId(feature.properties));
      return row ? fromNominatim(row) : fromPhoton(feature);
    }).filter(Boolean);
  } catch (error) {
    if (error.name === "AbortError") throw error;
    return features.map(fromPhoton);
  }
}

function fromNominatim(row) {
  const name = row.name || "";
  if (!name) return null;
  const address = row.address || {};
  return { name, area: zona(name, address), detail: detail(name, address), ...pair(row.lon, row.lat) };
}

function fromPhoton(feature) {
  const props = feature.properties;
  const address = {
    state: clean(props.state),
    country: clean(props.country),
  };
  const point = feature.geometry && feature.geometry.coordinates;
  return {
    name: props.name,
    area: zona(props.name, address),
    detail: detail(props.name, address),
    ...(point ? pair(point[0], point[1]) : {}),
  };
}

function pair(lon, lat) {
  const x = Number(lon);
  const y = Number(lat);
  if (!Number.isFinite(x) || !Number.isFinite(y)) return {};
  return { lon: x, lat: y };
}

function zona(name, address) {
  const state = address.state || address.province || address.region || "";
  const bare = state.replace(/^(prefettura di|provincia di|città metropolitana di|regione)\s+/i, "");
  if (bare && fold(bare) !== fold(name)) return bare;
  const country = address.country || "";
  if (country && fold(country) !== fold(name)) return country;
  return "";
}

function detail(name, address) {
  const seen = new Set([fold(name)]);
  const parts = [];
  [address.state, address.province, address.region, address.country].forEach((value) => {
    if (!value) return;
    const key = fold(value);
    if (seen.has(key)) return;
    seen.add(key);
    parts.push(value);
  });
  return parts.join(", ");
}

function osmId(props) {
  return `${KIND[props.osm_type] || ""}${props.osm_id}`;
}

function clean(value) {
  return value ? value.split(" / ")[0].trim() : "";
}

function fold(value) {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}
