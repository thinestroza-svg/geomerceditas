// Geometría, relieve y visibilidad. Sin dependencias de pantalla.
const Geo = (() => {
  const RAD = Math.PI / 180, RT = 6371000, K = 0.13; // K: refracción atmosférica
  const Z = 10, T = 256;
  const tiles = new Map();                            // "x/y" -> Float32Array de alturas

  const mod = a => ((a % 360) + 360) % 360;
  function dist(a, b) {
    const p1 = a.lat * RAD, p2 = b.lat * RAD, dp = p2 - p1, dl = (b.lon - a.lon) * RAD;
    const h = Math.sin(dp / 2) ** 2 + Math.cos(p1) * Math.cos(p2) * Math.sin(dl / 2) ** 2;
    return 2 * RT * Math.asin(Math.sqrt(h));
  }
  function azimut(a, b) {
    const p1 = a.lat * RAD, p2 = b.lat * RAD, dl = (b.lon - a.lon) * RAD;
    return mod(Math.atan2(Math.sin(dl) * Math.cos(p2),
      Math.cos(p1) * Math.sin(p2) - Math.sin(p1) * Math.cos(p2) * Math.cos(dl)) / RAD);
  }
  function destino(a, az, d) {
    const s = d / RT, t = az * RAD, p1 = a.lat * RAD;
    const p2 = Math.asin(Math.sin(p1) * Math.cos(s) + Math.cos(p1) * Math.sin(s) * Math.cos(t));
    const l = a.lon * RAD + Math.atan2(Math.sin(t) * Math.sin(s) * Math.cos(p1), Math.cos(s) - Math.sin(p1) * Math.sin(p2));
    return { lat: p2 / RAD, lon: l / RAD };
  }
  // Ángulo vertical con que se ve un punto de altura h a distancia d desde la altura h0
  const angulo = (h, d, h0) => Math.atan2(h - h0 - d * d * (1 - K) / (2 * RT), d) / RAD;

  function pix(lat, lon) {
    const n = T * 2 ** Z, s = Math.sin(lat * RAD);
    return [(lon + 180) / 360 * n, (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * n];
  }
  function px(i, j) {
    const t = tiles.get(Math.floor(i / T) + '/' + Math.floor(j / T));
    return t ? t[(j % T) * T + (i % T)] : NaN;
  }
  function altura(lat, lon) {
    let [x, y] = pix(lat, lon); x -= .5; y -= .5;
    const i = Math.floor(x), j = Math.floor(y), u = x - i, v = y - j;
    return (px(i, j) * (1 - u) + px(i + 1, j) * u) * (1 - v) + (px(i, j + 1) * (1 - u) + px(i + 1, j + 1) * u) * v;
  }
  function teselas(o, radio) {
    const [x0, y0] = pix(destino(o, 0, radio).lat, destino(o, 270, radio).lon);
    const [x1, y1] = pix(destino(o, 180, radio).lat, destino(o, 90, radio).lon);
    const r = [];
    for (let x = Math.floor(x0 / T); x <= Math.floor(x1 / T); x++)
      for (let y = Math.floor(y0 / T); y <= Math.floor(y1 / T); y++) r.push([x, y]);
    return r;
  }

  // Barrido de 360°: guarda el mayor ángulo del relieve acumulado hasta cada distancia
  const N = 720;
  const pasos = [];
  for (let d = 200; d < 60000; d += Math.max(100, d * 0.012)) pasos.push(d);
  const BANDAS = [4000, 9000, 18000, 32000, 60000];
  function barrer(o) {
    const h = altura(o.lat, o.lon);
    if (!isFinite(h)) return null;
    const h0 = h + 2, M = pasos.length, acum = new Float32Array(N * M);
    const cos = Math.cos(o.lat * RAD), banda = BANDAS.map(() => new Float32Array(N));
    for (let k = 0; k < N; k++) {
      const az = k * 360 / N * RAD, s = Math.sin(az), c = Math.cos(az);
      let max = -90, b = 0;
      for (let m = 0; m < M; m++) {
        const d = pasos[m];
        while (d > BANDAS[b]) banda[b++][k] = max;
        const e = altura(o.lat + d * c / RT / RAD, o.lon + d * s / RT / RAD / cos);
        if (isFinite(e)) { const a = angulo(e, d, h0); if (a > max) max = a; }
        acum[k * M + m] = max;
      }
      while (b < BANDAS.length) banda[b++][k] = max;
    }
    return { o, h0, acum, banda, filos: filos(acum) };
  }
  // Filos: bordes de montaña donde el terreno se esconde y vuelve a aparecer más lejos.
  // Devuelve cadenas [{ k0, a:[ángulos], d:[distancias], peso }] seguidas a lo largo del giro.
  function filos(acum) {
    const M = pasos.length, vivas = [], todas = [], porRumbo = [];
    for (let k = 0; k < N; k++) {
      const L = []; let ini = 0;
      for (let m = 1; m < M; m++) if (acum[k * M + m] > acum[k * M + m - 1] + 1e-4) {
        const d = pasos[ini], hueco = pasos[m] - d;
        if (d > 800 && hueco > Math.max(400, d * .08)) L.push({ d, a: acum[k * M + ini], hueco });
        ini = m;
      }
      porRumbo.push(L);
    }
    for (let k = 0; k < N; k++) {
      const libres = new Set(porRumbo[k]);
      for (let i = vivas.length - 1; i >= 0; i--) {
        const c = vivas[i], u = c.d.length - 1; let mejor = null, dm = 1;
        for (const q of libres) {
          const e = Math.abs(Math.log(q.d / c.d[u])) / .15 + Math.abs(q.a - c.a[u]) / .8;
          if (e < dm) { dm = e; mejor = q; }
        }
        if (mejor) { c.a.push(mejor.a); c.d.push(mejor.d); c.peso += Math.log(1 + mejor.hueco / 400); libres.delete(mejor); }
        else vivas.splice(i, 1);
      }
      for (const q of libres) { const c = { k0: k, a: [q.a], d: [q.d], peso: Math.log(1 + q.hueco / 400) }; vivas.push(c); todas.push(c); }
    }
    return todas.filter(c => c.a.length >= 8).sort((a, b) => b.peso - a.peso);
  }
  // Los filos más marcados, sin pasar de "max" en ningún rumbo
  function escoger(lista, max) {
    const uso = new Uint8Array(N);
    return lista.filter(c => {
      for (let i = 0; i < c.a.length; i++) if (uso[(c.k0 + i) % N] >= max) return false;
      for (let i = 0; i < c.a.length; i++) uso[(c.k0 + i) % N]++;
      return true;
    });
  }
  // ¿El relieve intermedio tapa el punto?
  function visible(rel, az, d, ang, tol) {
    const lim = d * 0.97 - 250;
    if (lim < pasos[0]) return true;
    let a = 0, b = pasos.length - 1;
    while (a < b) { const m = (a + b + 1) >> 1; if (pasos[m] <= lim) a = m; else b = m - 1; }
    const k = Math.floor(az * N / 360), M = pasos.length;
    const t = Math.min(rel.acum[(k % N) * M + a], rel.acum[((k + 1) % N) * M + a]);
    return ang + tol >= t;
  }

  // --- Cámara: ejes derecha, arriba y adelante en coordenadas este/norte/arriba ---
  function ejesSensor(al, be, ga, giro) {
    const A = al * RAD, B = be * RAD, G = ga * RAD, t = giro * RAD;
    const cA = Math.cos(A), sA = Math.sin(A), cB = Math.cos(B), sB = Math.sin(B), cG = Math.cos(G), sG = Math.sin(G);
    const X = [cA * cG - sA * sB * sG, sA * cG + cA * sB * sG, -cB * sG];
    const Y = [-sA * cB, cA * cB, sB];
    const Zv = [cA * sG + sA * sB * cG, sA * sG - cA * sB * cG, cB * cG];
    const c = Math.cos(t), s = Math.sin(t);
    return { r: X.map((v, i) => c * v - s * Y[i]), u: X.map((v, i) => s * v + c * Y[i]), f: Zv.map(v => -v) };
  }
  // Giro horizontal (grados, sentido del reloj) que lleva los ejes a hasta los ejes b
  function giroEntre(a, b) {
    let cruz = 0, punto = 0;
    for (const k of ['r', 'u', 'f']) { cruz += a[k][1] * b[k][0] - a[k][0] * b[k][1]; punto += a[k][0] * b[k][0] + a[k][1] * b[k][1]; }
    return Math.atan2(cruz, punto) / RAD;
  }
  const corto = a => mod(a + 180) - 180;
  function girar(e, grados) {
    const c = Math.cos(grados * RAD), s = Math.sin(grados * RAD), q = v => [v[0] * c + v[1] * s, -v[0] * s + v[1] * c, v[2]];
    return { r: q(e.r), u: q(e.u), f: q(e.f) };
  }
  function ejesManual(az, el) {
    const a = az * RAD, e = el * RAD, sa = Math.sin(a), ca = Math.cos(a), se = Math.sin(e), ce = Math.cos(e);
    return { r: [ca, -sa, 0], u: [-sa * se, -ca * se, ce], f: [sa * ce, ca * ce, se] };
  }
  function proyectar(ej, az, ang, F, w, h) {
    const a = az * RAD, e = ang * RAD, v = [Math.sin(a) * Math.cos(e), Math.cos(a) * Math.cos(e), Math.sin(e)];
    const p = q => q[0] * v[0] + q[1] * v[1] + q[2] * v[2], z = p(ej.f);
    if (z < 0.05) return null;
    return [w / 2 + p(ej.r) / z * F, h / 2 - p(ej.u) / z * F];
  }
  const rumbo = ej => {
    // si la cámara apunta casi al cielo o al suelo, se usa el eje "arriba"
    const v = Math.hypot(ej.f[0], ej.f[1]) > .25 ? ej.f : ej.u.map(q => -Math.sign(ej.f[2]) * q);
    return mod(Math.atan2(v[0], v[1]) / RAD);
  };
  // ---------- Sol (fórmulas de la NOAA, error menor de 0,1°) ----------
  function sol(ms, lat, lon) {
    const T = (ms / 86400000 + 2440587.5 - 2451545) / 36525;
    const L = mod(280.46646 + T * (36000.76983 + T * .0003032)), M = (357.52911 + T * (35999.05029 - .0001537 * T)) * RAD;
    const ec = .016708634 - T * .000042037;
    const C = Math.sin(M) * (1.914602 - T * .004817) + Math.sin(2 * M) * (.019993 - .000101 * T) + Math.sin(3 * M) * .000289;
    const om = (125.04 - 1934.136 * T) * RAD, la = (L + C - .00569 - .00478 * Math.sin(om)) * RAD;
    const ob = (23.439291 - .0130042 * T + .00256 * Math.cos(om)) * RAD, de = Math.asin(Math.sin(ob) * Math.sin(la));
    const y = Math.tan(ob / 2) ** 2, l2 = 2 * L * RAD;
    const eot = 4 / RAD * (y * Math.sin(l2) - 2 * ec * Math.sin(M) + 4 * ec * y * Math.sin(M) * Math.cos(l2)
      - .5 * y * y * Math.sin(2 * l2) - 1.25 * ec * ec * Math.sin(2 * M));
    const ha = (((ms / 60000) % 1440 + eot + 4 * lon) / 4 - 180) * RAD, p = lat * RAD;
    const el = Math.asin(Math.sin(p) * Math.sin(de) + Math.cos(p) * Math.cos(de) * Math.cos(ha)) / RAD;
    const az = mod(Math.atan2(-Math.cos(de) * Math.sin(ha), Math.sin(de) * Math.cos(p) - Math.cos(de) * Math.cos(ha) * Math.sin(p)) / RAD);
    const ref = el > -1 ? 1.02 / Math.tan((el + 10.3 / (el + 5.11)) * RAD) / 60 : 0;   // refracción cerca del horizonte
    return { az, el: el + ref };
  }
  // Altura angular del horizonte de montañas en un rumbo
  function horizonte(rel, az) {
    const b = rel.banda[BANDAS.length - 1], x = mod(az) * N / 360, k = Math.floor(x);
    return b[k % N] + (b[(k + 1) % N] - b[k % N]) * (x - k);
  }
  // Recorrido de un día: un punto cada 4 minutos, salida y puesta detrás de las montañas
  function recorrido(lat, lon, rel, mediodia) {
    const pts = [], base = Math.round(mediodia / 3600000) * 3600000;
    for (let i = -195; i <= 195; i++) {
      const ms = base + i * 240000, s = sol(ms, lat, lon);
      pts.push({ ms, az: s.az, el: s.el, ve: s.el > (rel ? horizonte(rel, s.az) : 0) });
    }
    const v = pts.filter(p => p.ve);
    return { pts, sale: v[0], pone: v[v.length - 1] };
  }
  return { filos, escoger, giroEntre, corto, girar, sol, horizonte, recorrido, RAD, Z, N, BANDAS, tiles, mod, dist, azimut, destino, angulo, altura, teselas, barrer, visible,
    ejesSensor, ejesManual, proyectar, rumbo };
})();
if (typeof module !== 'undefined') module.exports = Geo;
