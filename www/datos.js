// Descarga y copia local (para usar sin señal) de relieve y lugares
const Datos = (() => {
  const RADIO = 60000;
  const SERVIDORES = ['https://overpass-api.de/api/interpreter', 'https://overpass.private.coffee/api/interpreter',
    'https://overpass.kumi.systems/api/interpreter'];
  const abrir = () => ('caches' in window) ? caches.open('horizonte-1').catch(() => null) : Promise.resolve(null);
  const norm = s => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/^(el|la|los|las) /, '').trim();

  function traer(url, op, ms) {
    const c = new AbortController(), t = setTimeout(() => c.abort(), ms);
    return fetch(url, Object.assign({ signal: c.signal }, op)).then(async r => {
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return new Response(await r.blob());
    }).finally(() => clearTimeout(t));
  }

  async function tesela(x, y, cache) {
    const k = x + '/' + y;
    if (Geo.tiles.has(k)) return;
    const url = `https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${Geo.Z}/${x}/${y}.png`;
    let r = cache && await cache.match(url);
    if (!r) {
      r = await traer(url, {}, 25000);
      if (cache) await cache.put(url, r.clone()).catch(() => {});
    }
    const im = await createImageBitmap(await r.blob(), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
    const c = document.createElement('canvas'); c.width = c.height = 256;
    const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(im, 0, 0);
    const p = g.getImageData(0, 0, 256, 256).data, t = new Float32Array(65536);
    for (let i = 0; i < 65536; i++) t[i] = p[i * 4] * 256 + p[i * 4 + 1] + p[i * 4 + 2] / 256 - 32768;
    Geo.tiles.set(k, t);
  }
  async function relieve(o, avance) {
    const cache = await abrir(), cola = Geo.teselas(o, RADIO + 1000), total = cola.length;
    const quedan = new Set(cola.map(t => t.join('/')));
    for (const k of Geo.tiles.keys()) if (!quedan.has(k)) Geo.tiles.delete(k);
    let hechas = 0, fallas = 0;
    await Promise.all([1, 2, 3, 4, 5].map(async () => {
      while (cola.length) {
        const [x, y] = cola.shift();
        try { await tesela(x, y, cache); } catch (e) { fallas++; }
        avance(++hechas / total);
      }
    }));
    return { total, fallas };
  }

  const consulta = o => {
    const a = r => `(around:${r},${o.lat.toFixed(3)},${o.lon.toFixed(3)})`;
    return `[out:json][timeout:90];node["natural"~"^(peak|volcano)$"]["name"]${a(60000)};out;` +
      `node["place"~"^(city|town|village|hamlet)$"]["name"]${a(45000)};out;` +
      `way["waterway"="river"]["name"]${a(35000)}(if:length()>500);out geom;` +
      `(nwr["tourism"~"^(viewpoint|attraction|museum|theme_park|zoo)$"]["name"]${a(25000)};` +
      `nwr["historic"~"^(monument|castle|fort|ruins|archaeological_site)$"]["name"]${a(25000)};` +
      `nwr["aeroway"="aerodrome"]["name"]${a(40000)};nwr["waterway"~"^(waterfall|dam)$"]["name"]${a(40000)};nwr["natural"="waterfall"]["name"]${a(40000)};` +
      `nwr["natural"="water"]["name"]["water"~"^(lake|reservoir|lagoon)$"]${a(40000)};` +
      `nwr["leisure"="nature_reserve"]["name"]${a(40000)};nwr["boundary"="protected_area"]["name"]${a(40000)};);out tags center;`;
  };
  // Zonas ya guardadas: [{lat,lon}]
  const zonas = () => { try { return JSON.parse(localStorage.zonas || '[]'); } catch (e) { return []; } };

  async function lugares(o) {
    const cache = await abrir();
    const cerca = zonas().map(z => ({ z, d: Geo.dist(z, o) })).filter(q => q.d < 8000).sort((a, b) => a.d - b.d)[0];
    if (cerca && cache) {
      const r = await cache.match('https://horizonte.local/' + cerca.z.lat + ',' + cerca.z.lon);
      if (r) return { centro: cerca.z, osm: await r.json() };
    }
    let error;
    for (let i = 0; i < SERVIDORES.length * 2; i++) {
      try {
        const r = await traer(SERVIDORES[i % SERVIDORES.length], { method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: 'data=' + encodeURIComponent(consulta(o)) }, 60000);
        const j = await r.json();
        // Overpass responde 200 aunque falle a mitad de camino: lo avisa en "remark"
        if (!j.elements || j.remark && /error/i.test(j.remark)) throw new Error(j.remark || 'vacío');
        const osm = resumir(j.elements), z = { lat: +o.lat.toFixed(4), lon: +o.lon.toFixed(4) };
        if (cache) try {
          await cache.put('https://horizonte.local/' + z.lat + ',' + z.lon, new Response(JSON.stringify(osm)));
          localStorage.zonas = JSON.stringify(zonas().concat(z));
        } catch (e) { /* sin espacio: se sigue sin guardar */ }
        return { centro: z, osm };
      } catch (e) { error = e; await new Promise(s => setTimeout(s, 1500)); }
    }
    throw error;
  }

  const clase = t => t.waterway === 'waterfall' || t.natural === 'waterfall' ? 'Cascada' : t.waterway === 'dam' ? 'Represa'
    : t.natural === 'water' ? (t.water === 'reservoir' ? 'Embalse' : 'Laguna') : t.aeroway ? 'Aeropuerto'
    : t.leisure === 'nature_reserve' || t.boundary ? 'Área protegida' : t.historic ? 'Sitio histórico'
    : { viewpoint: 'Mirador', museum: 'Museo', zoo: 'Zoológico', theme_park: 'Parque temático' }[t.tourism] || 'Atracción turística';
  function resumir(els) {
    const s = { picos: [], poblados: [], rios: [], sitios: [] }, rios = new Map(), vistos = new Set();
    for (const e of els) {
      const t = e.tags || {}, id = e.type + e.id;
      if (!t.name || vistos.has(id)) continue;
      vistos.add(id);
      if (e.type === 'node' && /^(peak|volcano)$/.test(t.natural)) {
        const h = parseFloat(String(t.ele || '').replace(',', '.'));
        s.picos.push([t.name, e.lat, e.lon, h > 0 && h < 9000 ? h : 0]);
      } else if (e.type === 'node' && t.place) s.poblados.push([t.name, e.lat, e.lon, parseInt(t.population) || 0, t.place]);
      else if (!e.geometry) {
        const q = e.center || e, c = clase(t);
        if (q.lat == null || s.sitios.some(z => z[0] === t.name && Geo.dist(q, { lat: z[1], lon: z[2] }) < 1500)) continue;
        s.sitios.push([t.name, q.lat, q.lon, c, t.wikidata || t.wikipedia ? 1 : 0]);
      } else {
        const r = rios.get(t.name) || { l: 0, p: [] }; rios.set(t.name, r);
        let ant = null, acum = 1e9;
        for (const q of e.geometry) {
          if (!q) { ant = null; continue; }
          if (ant) { const d = Geo.dist(ant, q); r.l += d; acum += d; }
          if (acum > 350) { r.p.push(+q.lat.toFixed(5), +q.lon.toFixed(5)); acum = 0; }
          ant = q;
        }
      }
    }
    for (const [n, r] of rios) s.rios.push([n, Math.round(r.l), r.p]);
    return s;
  }

  // Une la lista incluida en la app (GeoNames) con lo descargado (OpenStreetMap)
  function unir(o, osm) {
    const L = [], base = [];
    for (const [n, lat, lon, pob] of window.POBLADOS) {
      const d = Geo.dist(o, { lat, lon });
      if (d < RADIO) { const p = { t: 'poblado', n, lat, lon, pob, d }; L.push(p); base.push([norm(n), p]); }
    }
    if (!osm) return L;
    for (const [n, lat, lon, pob, clase] of osm.poblados) {
      const b = base.find(q => (q[0] === norm(n) || q[0].endsWith(' ' + norm(n)) || norm(n).endsWith(' ' + q[0])) && Geo.dist(q[1], { lat, lon }) < 4000);
      if (b) { b[1].pob = b[1].pob || pob; continue; }
      L.push({ t: 'poblado', n, lat, lon, pob, vereda: clase === 'hamlet', clase });
    }
    for (const [n, lat, lon, h] of osm.picos) L.push({ t: 'pico', n, lat, lon, h });
    for (const [n, lat, lon, clase, fama] of osm.sitios) L.push({ t: 'sitio', n, lat, lon, clase, fama });
    for (const [n, l, p] of osm.rios) L.push({ t: 'rio', n, l, p });
    return L;
  }
  // Busca un lugar o dirección en cualquier parte del mundo. Solo cuando la persona toca el botón
  // (las reglas de uso de Nominatim no permiten consultar mientras se escribe).
  async function buscar(texto, cerca) {
    try {
      const j = await (await traer('https://nominatim.openstreetmap.org/search?format=jsonv2&limit=6&accept-language=es&q=' + encodeURIComponent(texto), {}, 12000)).json();
      if (j.length) return j.map(r => { const p = r.display_name.split(', '); return { n: r.name || p[0], sub: p.slice(1).join(', '), lat: +r.lat, lon: +r.lon }; });
    } catch (e) { /* se intenta con el otro servicio */ }
    const c = cerca ? `&lat=${cerca.lat.toFixed(2)}&lon=${cerca.lon.toFixed(2)}` : '';
    const j = await (await traer('https://photon.komoot.io/api/?limit=6&q=' + encodeURIComponent(texto) + c, {}, 12000)).json();
    return j.features.map(f => { const q = f.properties; return { n: q.name || [q.street, q.housenumber].filter(Boolean).join(' ') || texto,
      sub: [q.city, q.state, q.country].filter(Boolean).join(', '), lat: f.geometry.coordinates[1], lon: f.geometry.coordinates[0] }; });
  }
  return { buscar, RADIO, relieve, lugares, unir, resumir, consulta, zonas, norm };
})();
