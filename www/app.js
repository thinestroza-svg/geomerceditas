(() => {
  const $ = id => document.getElementById(id), lienzo = $('lienzo'), g = lienzo.getContext('2d'), video = $('video');
  const COLOR = { poblado: '#ffd45e', pico: '#ff9b70', rio: '#6fd0ff', sitio: '#e3a8ff' };
  const TONOS = ['#ff6fae', '#8dff7a', '#ffb02e', '#5ef2e0', '#c9b6ff'], MAX = 5, color = o => o.l.color || COLOR[o.l.t];
  const PUNTOS = ['N', 'NE', 'E', 'SE', 'S', 'SO', 'O', 'NO'];
  const cfg = Object.assign({ poblado: true, pico: true, rio: true, sitio: true, sol: true, km: 40, lineas: 4, destinos: [], veredas: false, tapados: false, fov: 66, dAz: 0, dEl: 0 },
    (() => { try { return JSON.parse(localStorage.cfg || '{}'); } catch (e) { return {}; } })(),
    { dAz: 0 });   // el error de la brújula cambia de un sitio a otro: no se arrastra de una salida a la siguiente
  const guardar = () => { try { localStorage.cfg = JSON.stringify(cfg); } catch (e) {} };

  let aqui = null, fijo = false, rel = null, lugares = [], objetos = [], centroDatos = null, decl = 0;
  let crudo = null, manual = { az: 0, el: 0 }, camara = false, ajustando = false;
  let cajas = [], elegido = null, W = 0, H = 0, cargando = 0, aviso = '', falta = false;

  const estado = t => { aviso = t; $('estado').textContent = t; };
  const km = d => d < 1000 ? Math.round(d / 10) * 10 + ' m' : (d < 10000 ? (d / 1000).toFixed(1).replace('.', ',') : miles(d / 1000)) + ' km';
  const miles = n => Math.round(n).toString().replace(/\B(?=(\d{3})+$)/g, '.');

  // ---------- Carga de la zona ----------
  async function cargar(o, forzar) {
    const turno = ++cargando; falta = false;
    aqui = o; decl = declinacion(o.lat, o.lon);
    lugares = Datos.unir(o, null); calcular();
    estado('Cargando relieve…');
    const r = await Datos.relieve(o, p => turno === cargando && estado(`Cargando relieve… ${Math.round(p * 100)} %`));
    if (turno !== cargando) return;
    rel = Geo.barrer(o); calcular();
    estado('Buscando picos, ríos y sitios…');
    let error = false;
    try {
      const q = await Datos.lugares(o);
      if (turno !== cargando) return;
      centroDatos = q.centro; lugares = Datos.unir(o, q.osm);
    } catch (e) { error = true; }
    if (turno !== cargando) return;
    calcular(); falta = error || r.fallas > 0;
    estado(!rel ? 'Sin relieve: revisa internet. Los nombres pueden estar tapados por montañas.'
      : error ? 'No se pudieron descargar picos, ríos ni sitios. Reintenta en Opciones.'
      : r.fallas ? 'Faltó parte del relieve. Reintenta en Opciones.'
      : objetos.length ? '' : 'No hay lugares con nombre a la vista desde aquí.');
  }

  // Recorridos del sol: los dos solsticios (extremos norte y sur) y el día de hoy
  let soles = [], diaSol = '';
  function calcularSol() {
    soles = [];
    if (!aqui || !cfg.sol) return;
    const h = new Date(), a = h.getFullYear(), medio = (m, d) => Date.UTC(a, m, d, 12) - aqui.lon * 240000;
    diaSol = h.toDateString();
    soles = [['21 jun', medio(5, 21), '#ff8a3c', 3], ['21 dic', medio(11, 21), '#7ad0ff', 3], ['hoy', medio(h.getMonth(), h.getDate()), '#fff08a', 1.8]]
      .map(([n, m, color, g]) => Object.assign({ n, color, g }, Geo.recorrido(aqui.lat, aqui.lon, rel, m)));
    // Cerca de un solsticio el recorrido de hoy es casi el mismo: no se repite la línea
    const dif = soles.slice(0, 2).some(s => Math.abs(s.pts[195].el - soles[2].pts[195].el) < .5 && Math.abs(Geo.mod(s.pts[60].az - soles[2].pts[60].az + 180) - 180) < 1);
    if (dif) soles.pop();
  }
  const hora = ms => new Date(ms).toLocaleTimeString('es-CO', { hour: 'numeric', minute: '2-digit', hour12: true });
  function rotulo(t, x, y, color, usados) {
    g.font = '600 13px system-ui,Roboto,sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    const w = g.measureText(t).width + 12; x = Math.max(w / 2 + 2, Math.min(W - w / 2 - 2, x));
    while (usados.some(u => Math.abs(u[0] - x) < (u[2] + w) / 2 + 2 && Math.abs(u[1] - y) < 23)) y -= 6;
    usados.push([x, y, w]);
    redondo(x - w / 2, y - 10, w, 20, 6); g.fillStyle = '#10202be0'; g.fill(); g.fillStyle = color; g.fillText(t, x, y + 1);
  }
  function dibujarSol(ej, F) {
    if (!cfg.sol || !soles.length) return [];
    if (diaSol !== new Date().toDateString()) calcularSol();
    const dEl = camara ? cfg.dEl : 0, pr = (az, el) => Geo.proyectar(ej, az, el + dEl, F, W, H), us = [], textos = [];
    const dentro = p => p && p[0] > 0 && p[0] < W && p[1] > 60 && p[1] < H;
    for (const s of soles) {
      g.beginPath(); let ant = null;
      for (const q of s.pts) {
        const p = q.ve && pr(q.az, q.el);
        if (p && ant && Math.hypot(p[0] - ant[0], p[1] - ant[1]) < W * 2) g.lineTo(p[0], p[1]); else if (p) g.moveTo(p[0], p[1]);
        ant = p || null;
      }
      g.lineJoin = 'round'; g.strokeStyle = '#0007'; g.lineWidth = s.g + 3; g.stroke(); g.strokeStyle = s.color; g.lineWidth = s.g; g.stroke();
      for (const q of s.pts) {
        const d = new Date(q.ms); if (!q.ve || d.getMinutes()) continue;
        const p = pr(q.az, q.el); if (!dentro(p)) continue;
        g.beginPath(); g.arc(p[0], p[1], 4.5, 0, 7); g.fillStyle = s.color; g.fill(); g.strokeStyle = '#0009'; g.lineWidth = 1.5; g.stroke();
        if (s.n !== 'hoy') textos.push([`${s.n} · ${d.getHours() % 12 || 12} ${d.getHours() < 12 ? 'a. m.' : 'p. m.'}`, p[0], p[1] - 18, s.color]);
      }
      for (const [q, v] of [[s.sale, 'sale'], [s.pone, 'se oculta']]) {
        const p = q && pr(q.az, q.el); if (!dentro(p)) continue;
        textos.unshift([`${s.n}: ${v} ${hora(q.ms)}`, p[0], p[1] - 14, s.color]);
      }
    }
    const a = Geo.sol(Date.now(), aqui.lat, aqui.lon), p = pr(a.az, a.el);
    if (dentro(p) && a.el > (rel ? Geo.horizonte(rel, a.az) : 0)) {
      g.beginPath(); g.arc(p[0], p[1], 15, 0, 7); g.strokeStyle = '#0008'; g.lineWidth = 6; g.stroke(); g.strokeStyle = '#fff08a'; g.lineWidth = 3; g.stroke();
      textos.unshift(['Sol ahora', p[0], p[1] - 30, '#fff08a']);
    }
    for (const t of textos) rotulo(...t, us);
    return us.map(u => ({ x: u[0] - u[2] / 2, y: u[1] - 10, w: u[2], h: 20 }));   // para que los nombres no los tapen
  }

  // Lugares buscados: se muestran siempre, aunque los tape el relieve o estén muy lejos
  let destinos = [];
  function calcularDestinos() {
    destinos = !aqui ? [] : cfg.destinos.map(q => {
      const d = Geo.dist(aqui, q), az = Geo.azimut(aqui, q), alto = q.h || Geo.altura(q.lat, q.lon) + 10;
      let ang = 0, ve = false;
      if (rel) {
        const cima = Geo.horizonte(rel, az);
        ang = d < Datos.RADIO && isFinite(alto) ? Geo.angulo(alto, Math.max(d, 30), rel.h0) : -90;
        ve = ang > -90 && Geo.visible(rel, az, d, ang, .15);
        if (!ve) ang = cima;                       // tapado: se señala sobre el horizonte, en su dirección
      }
      return { l: { t: 'destino', n: q.n, color: q.color, clase: q.sub }, d, az, ang, ve, h: q.h, lat: q.lat, lon: q.lon };
    });
    if (elegido && elegido.l.t === 'destino') elegir(destinos.find(o => o.lat === elegido.lat && o.lon === elegido.lon) || null);
  }

  // Qué se ve desde aquí, en qué dirección y con qué importancia
  function calcular() {
    objetos = []; calcularSol(); calcularDestinos();
    if (!aqui) return;
    const h0 = rel ? rel.h0 : 0, tope = cfg.km * 1000;
    const mirar = (lat, lon, h, tol) => {
      const q = { lat, lon }, d = Geo.dist(aqui, q);
      if (d > tope || d < 150) return null;
      const az = Geo.azimut(aqui, q);
      if (!rel) return { d, az, ang: 0, ve: true };
      if (!isFinite(h)) return null;
      const ang = Geo.angulo(h, d, h0);
      return { d, az, ang, ve: Geo.visible(rel, az, d, ang, tol) };
    };
    for (const l of lugares) {
      if (!cfg[l.t] || l.vereda && !cfg.veredas) continue;
      if (l.t === 'rio') {
        // El tramo visible más cercano en cada sector de 24°
        const sector = {};
        for (let i = 0; i < l.p.length; i += 2) {
          const m = mirar(l.p[i], l.p[i + 1], Geo.altura(l.p[i], l.p[i + 1]) + 4, .15);
          if (!m || !m.ve && !cfg.tapados) continue;
          const k = Math.floor(m.az / 24), a = sector[k];
          if (!a || m.ve && !a.ve || m.ve === a.ve && m.d < a.d) sector[k] = Object.assign(m, { lat: l.p[i], lon: l.p[i + 1] });
        }
        for (const k in sector) objetos.push(Object.assign({ l, peso: 20 * Math.log10(1 + l.l / 1000) }, sector[k]));
        continue;
      }
      const dem = Geo.altura(l.lat, l.lon);
      const h = l.t === 'pico' ? Math.max(l.h || 0, isFinite(dem) ? dem : 0) || NaN : dem + 10;
      let m = mirar(l.lat, l.lon, h, .15);
      if (m && !m.ve && l.t === 'poblado')       // basta con ver una parte del casco urbano
        for (const az of [0, 90, 180, 270]) {
          const r = l.pob > 50000 ? 1500 : l.vereda ? 250 : 600, q = Geo.destino(l, az, r);
          const v = mirar(q.lat, q.lon, Geo.altura(q.lat, q.lon) + 10, .1);
          if (v && v.ve) { m = v; break; }
        }
      if (!m || !m.ve && !cfg.tapados) continue;
      const peso = l.t === 'pico' ? 12 + Math.max(0, h - h0) / 60 + m.ang * 2 + h / 250
        : l.t === 'sitio' ? 22 + l.fama * 14 + ({ Embalse: 12, 'Área protegida': 6, Aeropuerto: 8, Mirador: 4 }[l.clase] || 0)
        : 12 * Math.log10(l.pob || (l.vereda ? 60 : 1200));
      objetos.push(Object.assign({ l, peso, h, lat: l.lat, lon: l.lon }, m));
    }
    for (const o of objetos) o.peso -= o.d / 2500 + (o.ve ? 0 : 25);
    objetos.sort((a, b) => b.peso - a.peso);
  }

  // ---------- Sensores ----------
  // El giroscopio (orientación relativa) da el movimiento: es estable pero no sabe dónde está el norte.
  // La brújula (absoluta) da el norte, pero se corre con metales e imanes. Por eso la brújula solo corrige
  // despacio al giroscopio y, cuando la persona ajusta la vista, deja de corregirlo ("fijada").
  let relativo = null, tRel = 0, tAbs = 0, norte = null, tNorte = 0, rapidez = 0, fijada = false;
  function refrescar() { norte = null; crudo = null; fijada = false; cfg.dAz = 0; }
  function orientacion(e) {
    if (e.alpha == null) return;
    const t = performance.now(), base = Geo.ejesSensor(e.alpha, e.beta, e.gamma, 0);
    const giro = screen.orientation ? screen.orientation.angle : 0;
    if (e.absolute || e.type === 'deviceorientationabsolute') {
      const dt = Math.min(.5, (t - tAbs) / 1000); tAbs = t;
      if (!relativo || t - tRel > 1000) {                   // celular sin giroscopio: solo brújula
        if (!fijada || !relativo) mostrar(Geo.ejesSensor(e.alpha, e.beta, e.gamma, giro));
        return;
      }
      const g0 = Geo.giroEntre(relativo, base);
      if (norte == null) { norte = g0; tNorte = t; }
      else if (!fijada && rapidez < 20) norte += Geo.corto(g0 - norte) * Math.min(1, dt / (t - tNorte < 3000 ? .7 : 25));
      return;
    }
    if (relativo) {
      const paso = Math.abs(Geo.giroEntre(relativo, base)), dt = Math.max(.004, (t - tRel) / 1000);
      if (t - tRel > 1000 || paso > 40) {                   // el sensor se reinició: su referencia ya no sirve
        const estaba = fijada; norte = null; crudo = null; fijada = false;
        if (estaba) { cfg.dAz = 0; nota('La vista se reorientó con la brújula. Si hace falta, toca Ajustar.'); }
      } else rapidez += (paso / dt - rapidez) * .2;
    }
    relativo = base; tRel = t;
    if (norte != null) mostrar(Geo.girar(Geo.ejesSensor(e.alpha, e.beta, e.gamma, giro), norte));
  }
  function mostrar(n) {
    if (crudo) {                                  // suavizado: fuerte si está quieto, suave si se mueve rápido
      const dif = Math.hypot(...n.f.map((v, i) => v - crudo.f[i])), k = Math.min(1, .08 + dif * 4);
      const mez = q => crudo[q].map((v, i) => v + (n[q][i] - v) * k);
      const f = mez('f'), u = mez('u'), nf = Math.hypot(...f);
      if (nf > .1) {
        const F = f.map(v => v / nf), du = u[0] * F[0] + u[1] * F[1] + u[2] * F[2];
        const U = u.map((v, i) => v - du * F[i]), nu = Math.hypot(...U) || 1; U.forEach((v, i) => U[i] = v / nu);
        n = { f: F, u: U, r: [F[1] * U[2] - F[2] * U[1], F[2] * U[0] - F[0] * U[2], F[0] * U[1] - F[1] * U[0]] };
      }
    }
    crudo = n;
  }
  function nota(t) { if (aviso) return; estado(t); setTimeout(() => { if (aviso === t) estado(''); }, 4000); }
  // La brújula da el norte magnético: se corrige la declinación más el ajuste manual
  const ejes = () => !camara || !crudo ? Geo.ejesManual(manual.az, manual.el) : Geo.girar(crudo, decl + cfg.dAz);
  async function encenderCamara() {
    try {
      const s = await navigator.mediaDevices.getUserMedia({ audio: false,
        video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } } });
      video.srcObject = s; await video.play().catch(() => {});
      camara = true;
    } catch (e) { camara = false; if (!aviso) estado('Sin cámara: desliza el dedo para mirar alrededor.'); }
    pintarModo();
  }
  function apagarCamara() {
    if (crudo) { manual.az = Geo.rumbo(ejes()); manual.el = 0; }
    if (video.srcObject) video.srcObject.getTracks().forEach(t => t.stop());
    video.srcObject = null; camara = false; ajustando = false; $('irBuscar').hidden = false; $('ajuste').hidden = true; pintarModo();
  }
  function pintarModo() {
    video.hidden = !camara; $('modo').textContent = camara ? 'Panorama' : 'Cámara';
    $('ajustar').hidden = $('refrescar').hidden = !camara;
  }

  function seguirGPS() {
    fijo = false;
    if (!navigator.geolocation) return estado('Este dispositivo no da la ubicación. Elige un lugar en Opciones.');
    if (!aqui) estado('Buscando tu ubicación…');
    if (seguirGPS.id != null) navigator.geolocation.clearWatch(seguirGPS.id);
    seguirGPS.id = navigator.geolocation.watchPosition(p => {
      if (fijo) return;
      const o = { lat: p.coords.latitude, lon: p.coords.longitude, nombre: 'tu ubicación' };
      const margen = Math.max(250, p.coords.accuracy * 1.5);
      if (!aqui || aqui.nombre !== o.nombre || Geo.dist(aqui, o) > margen) cargar(o);
    }, e => { if (!aqui) estado(e.code === 1 ? 'Sin permiso de ubicación. Elige un lugar en Opciones.' : 'No encuentro tu ubicación. Sal a cielo abierto o elige un lugar en Opciones.'); },
    { enableHighAccuracy: true, maximumAge: 15000, timeout: 60000 });
  }

  // ---------- Dibujo ----------
  function medir() {
    const r = Math.min(devicePixelRatio || 1, 2.5); W = innerWidth; H = innerHeight;
    lienzo.width = W * r; lienzo.height = H * r; g.setTransform(r, 0, 0, r, 0, 0);
  }
  function focal() {
    let largo = Math.max(W, H);
    if (camara && video.videoWidth) {
      const s = Math.max(W / video.videoWidth, H / video.videoHeight);
      largo = Math.max(video.videoWidth, video.videoHeight) * s;
    }
    return largo / 2 / Math.tan(cfg.fov * Geo.RAD / 2);
  }
  function perfil(ej, F, banda, cierre) {
    const pts = [], c = Geo.rumbo(ej), n = Geo.N, paso = 360 / n;
    for (let i = -120; i <= 120; i++) {
      const k = Math.round(c / paso) + i, p = Geo.proyectar(ej, k * paso, banda[((k % n) + n) % n] + (camara ? cfg.dEl : 0), F, W, H);
      if (p && Math.abs(p[0] - W / 2) < W * 2) pts.push(p);
    }
    if (!pts.length) return false;
    g.beginPath(); pts.forEach((p, i) => i ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1]));
    if (cierre) { g.lineTo(pts[pts.length - 1][0], H + 9); g.lineTo(pts[0][0], H + 9); g.closePath(); }
    return true;
  }
  const mezcla = (a, b, t) => `rgb(${a.map((v, i) => Math.round(v + (b[i] - v) * t))})`;

  function marca(t, x, y, s) {
    g.beginPath();
    if (t === 'pico') { g.moveTo(x, y - s); g.lineTo(x + s, y + s * .8); g.lineTo(x - s, y + s * .8); g.closePath(); g.fill(); }
    else if (t === 'poblado' || t === 'destino') g.arc(x, y, s * .85, 0, 7), g.fill();
    else if (t === 'sitio') { g.moveTo(x, y - s * 1.1); g.lineTo(x + s * 1.1, y); g.lineTo(x, y + s * 1.1); g.lineTo(x - s * 1.1, y); g.closePath(); g.fill(); }
    else { g.lineWidth = 2.5; g.moveTo(x - s, y); g.bezierCurveTo(x - s * .4, y - s * 1.3, x + s * .4, y + s * 1.3, x + s, y); g.stroke(); }
  }
  function recortar(t, an) {
    if (g.measureText(t).width <= an) return t;
    while (t.length > 3 && g.measureText(t + '…').width > an) t = t.slice(0, -1);
    return t.trim() + '…';
  }
  function redondo(x, y, w, h, r) {
    g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r);
    g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath();
  }

  function cuadro() {
    requestAnimationFrame(cuadro);
    if (document.hidden || !W) return;
    const ej = ejes(), F = focal(), az = Geo.rumbo(ej);
    g.clearRect(0, 0, W, H);
    if (!camara) {
      const c = g.createLinearGradient(0, 0, 0, H);
      c.addColorStop(0, '#2f7fb8'); c.addColorStop(.55, '#cfe6ee'); c.addColorStop(1, '#e9f0e4');
      g.fillStyle = c; g.fillRect(0, 0, W, H);
      if (rel) for (let b = Geo.BANDAS.length - 1; b >= 0; b--)
        if (perfil(ej, F, rel.banda[b], true)) { g.fillStyle = mezcla([36, 84, 58], [150, 184, 196], b / 4); g.fill(); }
    } else if (rel && cfg.lineas) {
      if (rel.n !== cfg.lineas) { rel.n = cfg.lineas; rel.vista = Geo.escoger(rel.filos, cfg.lineas - 1); }
      g.lineJoin = g.lineCap = 'round';
      for (const c of rel.vista) {
        g.beginPath(); let antes = false, hay = false, suma = 0;
        for (let i = 0; i < c.a.length; i++) {
          const p = Geo.proyectar(ej, (c.k0 + i) * 360 / Geo.N, c.a[i] + cfg.dEl, F, W, H); suma += c.d[i];
          if (!p || p[0] < -W || p[0] > 2 * W) { antes = false; continue; }
          if (antes) g.lineTo(p[0], p[1]); else g.moveTo(p[0], p[1]);
          antes = hay = true;
        }
        if (!hay) continue;
        g.lineWidth = 4; g.strokeStyle = ajustando ? '#0009' : '#0005'; g.stroke();
        g.lineWidth = ajustando ? 2.2 : 1.5; g.strokeStyle = mezcla([255, 226, 110], [190, 245, 200], Math.min(1, suma / c.d.length / 25000)); g.stroke();
      }
      if (perfil(ej, F, rel.banda[Geo.BANDAS.length - 1])) {
        g.lineJoin = 'round'; g.lineWidth = 5; g.strokeStyle = ajustando ? '#0008' : '#0003'; g.stroke();
        g.lineWidth = ajustando ? 2.5 : 1.2; g.strokeStyle = ajustando ? '#fff' : '#ffffffa0'; g.stroke();
      }
    }


    // Etiquetas: primero las importantes; cada una busca un hueco libre hacia arriba
    const techo = 64 + (parseInt(getComputedStyle(document.documentElement).getPropertyValue('--sup')) || 0);
    const piso = $('abajo').getBoundingClientRect().top - 6, usadas = dibujarSol(ej, F), nuevas = [], alto = 40;
    if (!ajustando) usadas.push({ x: W - 90, y: techo, w: 90, h: 52 });   // sitio del botón Buscar
    let n = 0;
    const orden = objetos.slice().sort((a, b) => (b.peso + (b.puesta ? 8 : 0)) - (a.peso + (a.puesta ? 8 : 0)));
    for (const o of objetos) o.antes = o.puesta, o.puesta = false;
    const lista = destinos.concat(elegido && elegido.l.t !== 'destino' ? [elegido] : [], orden.filter(o => o !== elegido));
    const lados = [[], []];                        // lugares buscados que quedan fuera de la pantalla
    if (!ajustando) for (const o of destinos) {
      const v = Geo.corto(o.az - az), p = Geo.proyectar(ej, o.az, Geo.corto(o.ang), F, W, H);
      o.fuera = Math.abs(v) > 60 || !p || p[0] < 4 || p[0] > W - 4;
      if (o.fuera) lados[v < 0 ? 0 : 1].push([Math.abs(v), o]);
    }
    lados.forEach((L, der) => L.sort((a, b) => a[0] - b[0]).forEach(([v, o], i) => {
      g.font = '600 15px system-ui,Roboto,sans-serif'; const w1 = g.measureText(o.l.n).width;
      g.font = '12px system-ui,Roboto,sans-serif'; const sub = `${km(o.d)} · gira ${Math.round(v)}°`;
      const w = Math.min(W * .47, Math.max(w1, g.measureText(sub).width) + 38), y = techo + 56 + i * 46;
      const c = { x: der ? W - w - 6 : 6, y, w, o, sub, lado: der ? 1 : -1 };
      if (y + alto < piso) { usadas.push(c); nuevas.push(c); }
    }));
    for (const o of lista) {
      const des = o.l.t === 'destino';
      if (des ? o.fuera || ajustando : n >= 12) continue;
      const p = Geo.proyectar(ej, o.az, o.ang + (camara ? cfg.dEl : 0), F, W, H);
      if (p && des) p[1] = Math.max(techo + 100, Math.min(piso, p[1]));   // que no se pierda si miras al cielo o al suelo
      if (!p || p[0] < 4 || p[0] > W - 4 || p[1] < techo - 30 || p[1] > H) continue;
      g.font = '600 15px system-ui,Roboto,sans-serif'; const w1 = g.measureText(o.l.n).width;
      g.font = '12px system-ui,Roboto,sans-serif';
      const sub = km(o.d) + (des && !o.ve && rel ? ' · detrás del relieve' : '') + (o.l.t === 'pico' && o.h ? ' · ' + miles(o.h) + ' m' : ''), w = Math.min(W - 8, Math.max(w1, g.measureText(sub).width) + 32);
      const x = Math.max(4, Math.min(W - w - 4, p[0] - w / 2));
      const y0 = Math.min(p[1] - 26, piso) - alto;
      const choca = (y, m) => usadas.some(u => x < u.x + u.w + m && x + w + m > u.x && y < u.y + (u.h || alto) + m && y + alto + m > u.y);
      // conserva la altura que ya tenía, salvo que haya sitio de sobra más abajo
      let y = o.antes && o.sube && !choca(y0 - o.sube, 2) && choca(y0, 16) && y0 - o.sube > techo ? y0 - o.sube : y0;
      while (y > techo && choca(y, y === y0 ? 4 : 2)) y -= 11;
      if (y <= techo && des) {                      // un lugar buscado nunca se omite: si no cabe arriba, va abajo
        y = p[1] + 16; while (y < piso - alto && choca(y, 2)) y += 11;
        o.puesta = false; o.sube = 0;
        const c = { x, y: Math.min(y, piso - alto), w, o, p, sub, abajo: true }; usadas.push(c); nuevas.push(c); continue;
      }
      if (y <= techo) continue;
      const meta = y0 - y; o.sube = o.antes && !des ? o.sube + (meta - o.sube) * .3 : meta; if (Math.abs(meta - o.sube) < 1) o.sube = meta;
      o.puesta = true; y = y0 - o.sube;
      const c = { x, y, w, o, p, sub }; usadas.push(c); nuevas.push(c); if (!des) n++;
    }
    cajas = nuevas;
    for (const c of nuevas) {
      if (c.lado) continue;
      g.globalAlpha = c.o.ve || c.o.l.color ? 1 : .55; g.strokeStyle = '#0006'; g.lineWidth = 3.5;
      const x = Math.max(c.x + 8, Math.min(c.x + c.w - 8, c.p[0]));
      g.beginPath(); g.moveTo(x, c.abajo ? c.y : c.y + alto); g.lineTo(c.p[0], c.p[1]); g.stroke();
      g.strokeStyle = color(c.o); g.lineWidth = 1.5; g.stroke();
      g.fillStyle = color(c.o); g.beginPath(); g.arc(c.p[0], c.p[1], 3.5, 0, 7); g.fill();
    }
    for (const c of nuevas) {
      g.globalAlpha = c.o.ve || c.o.l.color ? 1 : .7;
      const tx = c.lado === 1 ? c.x + 10 : c.x + (c.lado ? 28 : 25), an = c.w - (c.lado ? 38 : 30);
      redondo(c.x, c.y, c.w, alto, 10); g.fillStyle = '#10202be8'; g.fill();
      if (c.o === elegido || c.o.l.color) { g.strokeStyle = c.o === elegido ? '#fff' : c.o.l.color; g.lineWidth = 2; g.stroke(); }
      g.fillStyle = g.strokeStyle = color(c.o); 
      if (c.lado) {                                 // flecha hacia el lado al que hay que girar
        const fx = c.lado < 0 ? c.x + 8 : c.x + c.w - 8, m = c.y + alto / 2;
        g.beginPath(); g.moveTo(fx, m); g.lineTo(fx - c.lado * 12, m - 9); g.lineTo(fx - c.lado * 12, m + 9); g.closePath(); g.fill();
      } else marca(c.o.l.t, c.x + 13, c.y + alto / 2, 6);
      g.textBaseline = 'alphabetic'; g.textAlign = 'left'; g.fillStyle = '#fff'; g.font = '600 15px system-ui,Roboto,sans-serif';
      g.fillText(recortar(c.o.l.n, an), tx, c.y + 17, an);
      g.fillStyle = '#d5dedc'; g.font = '12px system-ui,Roboto,sans-serif'; g.fillText(c.sub, tx, c.y + 33, an);
    }
    g.globalAlpha = 1;

    // Brújula
    g.textBaseline = 'alphabetic';
    const y0 = techo - 40, esc = F * Geo.RAD;
    g.fillStyle = '#10202bcc'; g.fillRect(0, 0, W, techo - 6);
    g.textAlign = 'center'; g.fillStyle = '#fff';
    for (let a = Math.ceil((az - 60) / 15) * 15; a <= az + 60; a += 15) {
      const x = W / 2 + (a - az) * esc; if (x < -20 || x > W + 20) continue;
      const m = Geo.mod(a), pr = m % 45 === 0; g.globalAlpha = pr ? 1 : .6;
      g.font = pr ? '700 17px system-ui,Roboto,sans-serif' : '12px system-ui,Roboto,sans-serif';
      g.fillText(pr ? PUNTOS[m / 45] : m + '°', x, y0 + 16);
    }
    g.globalAlpha = 1;
    for (const o of destinos) {
      const x = W / 2 + Geo.corto(o.az - az) * esc; if (x < 0 || x > W) continue;
      g.fillStyle = o.l.color; g.beginPath(); g.arc(x, techo - 12, 5, 0, 7); g.fill();
    }
    g.globalAlpha = 1; g.fillStyle = COLOR.poblado; g.beginPath(); g.moveTo(W / 2 - 6, techo - 6); g.lineTo(W / 2 + 6, techo - 6); g.lineTo(W / 2, techo - 15); g.fill();
    if (camara && !crudo) { g.fillStyle = '#fff'; g.font = '14px system-ui'; g.fillText('Esperando la brújula. Desliza para girar.', W / 2, techo + 22); }
  }

  // ---------- Toques ----------
  const dedos = new Map(); let movido = 0;
  lienzo.addEventListener('pointerdown', e => { dedos.set(e.pointerId, [e.clientX, e.clientY]); movido = 0; });
  lienzo.addEventListener('pointermove', e => {
    const a = dedos.get(e.pointerId); if (!a) return;
    const dx = e.clientX - a[0], dy = e.clientY - a[1], porPx = 1 / (focal() * Geo.RAD);
    movido += Math.abs(dx) + Math.abs(dy);
    if (dedos.size > 1) {
      const b = [...dedos].find(q => q[0] !== e.pointerId)[1], d0 = Math.hypot(a[0] - b[0], a[1] - b[1]), d1 = Math.hypot(e.clientX - b[0], e.clientY - b[1]);
      if ((!camara || ajustando) && d1 > 20) { cfg.fov = Math.max(camara ? 45 : 20, Math.min(90, cfg.fov * d0 / d1)); $('fov').value = cfg.fov; }
    } else if (!camara || !crudo) {
      manual.az = Geo.mod(manual.az - dx * porPx); manual.el = Math.max(-60, Math.min(88, manual.el + dy * porPx));
    } else if (ajustando) { cfg.dAz -= dx * porPx; cfg.dEl = Math.max(-15, Math.min(15, cfg.dEl - dy * porPx)); }
    dedos.set(e.pointerId, [e.clientX, e.clientY]);
  });
  const soltar = e => {
    if (!dedos.delete(e.pointerId)) return;
    if (ajustando) guardar();
    if (movido > 10 || e.type === 'pointercancel' || ajustando) return;
    const c = cajas.find(q => e.clientX >= q.x - 4 && e.clientX <= q.x + q.w + 4 && e.clientY >= q.y - 4 && e.clientY <= q.y + 44);
    elegir(c ? c.o : null);
  };
  lienzo.addEventListener('pointerup', soltar); lienzo.addEventListener('pointercancel', soltar);

  function elegir(o) {
    if (o && o.fuera && (!camara || !crudo)) { manual.az = o.az; manual.el = 0; }   // en panorama, gira hasta el lugar
    elegido = o; $('ficha').hidden = !o; $('capas').hidden = $('acciones').hidden = !!o;
    if (!o) return;
    $('ficha').querySelector('h2').textContent = o.l.n;
    const tipo = { pico: 'Pico', sitio: o.l.clase, destino: o.l.clase || 'Lugar buscado', rio: 'Río', poblado: o.l.vereda ? 'Vereda o caserío' : 'Centro poblado' }[o.l.t];
    const partes = [tipo, `a ${km(o.d)} hacia el ${PUNTOS[Math.round(o.az / 45) % 8]} (${Math.round(o.az) % 360}°)`];
    if (o.l.t === 'pico' && o.h) partes.push(miles(o.h) + ' m de altura');
    if (o.l.t === 'poblado' && o.l.pob) partes.push('unos ' + miles(o.l.pob) + ' habitantes en el casco urbano');
    if (!o.ve && rel) partes.push('tapado por el relieve');
    $('ficha').querySelector('p').textContent = partes.join(' · ');
  }
  $('cerrarFicha').onclick = () => elegir(null);
  $('verMapa').onclick = () => {
    const o = elegido, q = `${o.lat.toFixed(5)},${o.lon.toFixed(5)}`;
    if (window.Capacitor) location.href = `geo:${q}?q=${q}(${encodeURIComponent(o.l.n)})`;
    else open('https://www.google.com/maps/search/?api=1&query=' + q);
  };

  document.querySelectorAll('[data-capa]').forEach(b => {
    const k = b.dataset.capa, p = () => b.setAttribute('aria-pressed', cfg[k]); p();
    b.onclick = () => { cfg[k] = !cfg[k]; p(); guardar(); calcular(); };
  });
  $('modo').onclick = () => camara ? apagarCamara() : encenderCamara();
  const ajuste = s => { ajustando = s; $('irBuscar').hidden = s; $('ajuste').hidden = !s; $('capas').hidden = $('acciones').hidden = s; $('fov').value = cfg.fov; guardar(); };
  $('ajustar').onclick = () => { fijada = true; ajuste(true); };
  $('listo').onclick = () => { ajuste(false); nota('Vista fijada. Si se corre, toca Refrescar.'); };
  $('refrescar').onclick = () => { refrescar(); nota('Vista reorientada con la brújula.'); };
  $('fov').oninput = e => { cfg.fov = +e.target.value; };
  $('restablecer').onclick = () => { refrescar(); fijada = true; cfg.fov = 66; cfg.dEl = 0; $('fov').value = 66; guardar(); };

  // ---------- Buscador ----------
  const NOMBRE = { pico: 'Pico', rio: 'Río', poblado: 'Centro poblado' };
  let consulta = 0;
  function pintarDestinos() {
    const L = cfg.destinos, caja = $('destinos'); caja.textContent = '';
    $('cuantos').textContent = L.length ? `Tus lugares (${L.length} de ${MAX})` : 'Aún no has agregado lugares';
    L.forEach(q => {
      const f = document.createElement('div'), i = document.createElement('i'), t = document.createElement('div'), s = document.createElement('small'), b = document.createElement('button');
      f.className = 'destino'; i.style.background = q.color; t.textContent = q.n; b.textContent = 'Quitar'; b.setAttribute('aria-label', 'Quitar ' + q.n);
      s.style.display = 'block';
      s.textContent = aqui ? `${km(Geo.dist(aqui, q))} hacia el ${PUNTOS[Math.round(Geo.azimut(aqui, q) / 45) % 8]}` : 'Esperando tu ubicación';
      t.append(s); f.append(i, t, b); caja.append(f);
      b.onclick = () => { if (elegido && elegido.l.t === 'destino') elegir(null); cfg.destinos = cfg.destinos.filter(z => z !== q); guardar(); calcularDestinos(); pintarDestinos(); };
    });
  }
  function agregar(q) {
    const L = cfg.destinos, aviso = $('avisoBuscar');
    if (L.some(z => Geo.dist(z, q) < 100 && z.n === q.n)) aviso.textContent = `${q.n} ya está en tu lista.`;
    else if (L.length >= MAX) { aviso.textContent = `Ya tienes ${MAX} lugares. Quita uno para agregar otro.`; return; }
    else {
      L.push({ n: q.n, sub: q.sub || '', lat: q.lat, lon: q.lon, h: q.h || 0, color: TONOS.find(c => !L.some(z => z.color === c)) });
      guardar(); calcularDestinos(); aviso.textContent = `Agregado: ${q.n}.`;
    }
    $('lugar').value = ''; $('resultados').textContent = ''; pintarDestinos();
  }
  function pintarResultados(L) {
    const caja = $('resultados'); caja.textContent = '';
    for (const q of L) {
      const b = document.createElement('button'), s = document.createElement('small'); b.type = 'button'; b.textContent = q.n;
      s.textContent = [q.sub, aqui && 'a ' + km(Geo.dist(aqui, q))].filter(Boolean).join(' · '); b.append(s); b.onclick = () => agregar(q); caja.append(b);
    }
  }
  const coordenadas = t => {
    const c = t.match(/^(-?\d+(?:\.\d+)?)[,;\s]+(-?\d+(?:\.\d+)?)$/);
    return c && Math.abs(c[1]) < 85 && Math.abs(c[2]) <= 180 ? { n: t, sub: 'Coordenadas', lat: +c[1], lon: +c[2] } : null;
  };
  // Lo que ya está en el celular: funciona sin señal
  function locales(t) {
    const q = Datos.norm(t), L = []; if (q.length < 2) return L;
    const nota = n => { const x = Datos.norm(n); return x === q ? 0 : x.startsWith(q) ? 1 : x.includes(q) ? 2 : 9; };
    for (const p of POBLADOS) { const r = nota(p[0]); if (r < 9) L.push({ r, p: p[3], n: p[0], sub: 'Colombia', lat: p[1], lon: p[2] }); }
    for (const l of lugares) {
      const r = nota(l.n); if (r === 9 || l.t === 'poblado' && l.d != null) continue;      // los incluidos ya salieron arriba
      let { lat, lon } = l;
      if (l.t === 'rio') {                         // el punto más cercano del río
        let m = Infinity; for (let i = 0; i < l.p.length; i += 2) { const d = Geo.dist(aqui, { lat: l.p[i], lon: l.p[i + 1] }); if (d < m) { m = d; lat = l.p[i]; lon = l.p[i + 1]; } }
        if (lat == null) continue;
      }
      L.push({ r, p: 0, n: l.n, sub: l.t === 'sitio' ? l.clase : l.vereda ? 'Vereda o caserío' : NOMBRE[l.t], lat, lon, h: l.t === 'pico' ? l.h : 0 });
    }
    return L.sort((a, b) => a.r - b.r || b.p - a.p).slice(0, 8);
  }
  $('lugar').oninput = () => { consulta++; $('avisoBuscar').textContent = ''; const t = $('lugar').value.trim(), c = coordenadas(t); pintarResultados(c ? [c] : locales(t)); };
  $('formBuscar').onsubmit = async e => {
    e.preventDefault(); const t = $('lugar').value.trim(), turno = ++consulta, c = coordenadas(t);
    if (c) return agregar(c);
    if (t.length < 3) { $('avisoBuscar').textContent = 'Escribe al menos 3 letras.'; return; }
    $('avisoBuscar').textContent = 'Buscando…'; $('enLinea').disabled = true;
    try {
      const L = await Datos.buscar(t, aqui); if (turno !== consulta) return;
      if (L.length) pintarResultados(L);
      $('avisoBuscar').textContent = L.length ? 'Toca el que quieres agregar.' : 'No encontré ese lugar. Prueba agregando el municipio o el país.';
    } catch (x) { if (turno === consulta) $('avisoBuscar').textContent = 'No se pudo buscar: revisa internet. Los poblados de Colombia y los lugares de esta zona se pueden buscar sin señal.'; }
    finally { $('enLinea').disabled = false; }
  };
  $('irBuscar').onclick = () => { elegir(null); $('avisoBuscar').textContent = ''; pintarDestinos(); $('buscador').hidden = false; };
  $('cerrarBuscar').onclick = () => { $('buscador').hidden = true; document.activeElement.blur(); };

  // ---------- Opciones ----------
  function pintarOpciones() {
    $('km').value = cfg.km; $('kmTxt').textContent = cfg.km + ' km'; $('veredas').checked = cfg.veredas; $('tapados').checked = cfg.tapados;
    $('lineas').value = cfg.lineas; $('linTxt').textContent = cfg.lineas || 'ninguna';
    $('desde').textContent = aqui ? 'Ahora: ' + (aqui.nombre || '') + (rel ? `, a ${miles(rel.h0 - 2)} m de altura` : '') : 'Aún sin ubicación';
    const z = Datos.zonas().length; $('zonas').textContent = z ? `Zonas guardadas: ${z}.` : '';
  }
  $('menu').onclick = () => { pintarOpciones(); $('opciones').hidden = false; };
  $('cerrar').onclick = () => { $('opciones').hidden = true; };
  $('km').oninput = e => { cfg.km = +e.target.value; $('kmTxt').textContent = cfg.km + ' km'; };
  $('km').onchange = () => { guardar(); calcular(); };
  for (const k of ['veredas', 'tapados']) $(k).onchange = e => { cfg[k] = e.target.checked; guardar(); calcular(); };
  $('lineas').oninput = e => { cfg.lineas = +e.target.value; $('linTxt').textContent = cfg.lineas || 'ninguna'; guardar(); };

  // Mide cuánto se corre cada sensor con el celular quieto
  const SEG = window.__segRevision || 30;
  $('revisar').onclick = () => {
    const R = { giro: [], abs: [] }, t0 = performance.now(); let gir = false; $('revisar').disabled = true;
    const mov = e => { const r = e.rotationRate; if (r && r.alpha != null) gir = true; };
    const ori = e => {
      if (e.alpha == null) return;
      const s = R[e.absolute || e.type === 'deviceorientationabsolute' ? 'abs' : 'giro'], b = Geo.ejesSensor(e.alpha, e.beta, e.gamma, 0);
      s.ref = s.ref || b;
      s.push([(performance.now() - t0) / 1000, Geo.corto(Geo.giroEntre(s.ref, b)), Math.asin(Math.max(-1, Math.min(1, b.f[2]))) / Geo.RAD]);
    };
    addEventListener('devicemotion', mov); addEventListener('deviceorientation', ori); addEventListener('deviceorientationabsolute', ori);
    const reloj = setInterval(() => {
      const t = (performance.now() - t0) / 1000;
      if (t < SEG) { $('informe').textContent = `Midiendo… ${Math.ceil(SEG - t)} s`; return; }
      clearInterval(reloj); removeEventListener('devicemotion', mov); removeEventListener('deviceorientation', ori); removeEventListener('deviceorientationabsolute', ori);
      $('revisar').disabled = false;
      // Compara el promedio del primer y del último quinto de la prueba (los primeros segundos no cuentan: el toque mueve el celular)
      const medir = s => {
        const v = s.filter(q => q[0] > SEG * .1); if (v.length < 2) return null;
        const pr = (d, h, i) => { const x = v.filter(q => q[0] >= SEG * d && q[0] <= SEG * h); return x.length ? x.reduce((a, q) => a + q[i], 0) / x.length : null; };
        const f = i => { const a = pr(.1, .3, i), b = pr(.8, 1, i); return a == null || b == null ? 0 : (b - a) / (SEG * .7) * 60; };
        const am = i => Math.max(...v.map(q => q[i])) - Math.min(...v.map(q => q[i]));
        return { h: f(1), v: f(2), ah: am(1), av: am(2) };
      };
      const n = x => Math.abs(x).toFixed(1).replace('.', ','), G = medir(R.giro), B = medir(R.abs), L = [];
      L.push(gir ? 'Giroscopio: el celular lo reporta.' : 'Giroscopio: el celular no lo reporta.');
      if (G) L.push(`Sin brújula: se corrió ${n(G.h)}° por minuto en horizontal y ${n(G.v)}° en vertical.`);
      else L.push('Sin brújula: no llegaron datos con cambios. Puede ser que esté perfectamente quieto o que no haya sensor.');
      if (B) L.push(`Con brújula: se corrió ${n(B.h)}° por minuto en horizontal y ${n(B.v)}° en vertical.`);
      const X = G || B;
      if (!X) L.push('No se pudo medir. Repite la prueba.');
      else if (X.av > 4 || G && G.ah > 25) L.push('Parece que el celular se movió. Repite la prueba.');
      else {
        L.push(Math.abs(X.v) > 1 ? 'La inclinación se corre estando quieto: es un problema de los sensores.' : 'La inclinación está estable: si los nombres se descuadran hacia arriba o abajo, corrige el ángulo de la cámara en Ajustar.');
        if (G && gir) L.push(Math.abs(G.h) > 2 ? 'El giroscopio se corre estando quieto.' : 'El giroscopio está estable.');
        if (B && Math.abs(B.h) > 4) L.push('La brújula se está corriendo: aléjate de metales y calíbrala moviendo el celular en forma de ocho.');
      }
      $('informe').textContent = L.join('\n');
    }, 250);
  };
  $('gps').onclick = () => { $('opciones').hidden = true; seguirGPS(); };
  $('recargar').onclick = () => { $('opciones').hidden = true; if (aqui) cargar(aqui); else seguirGPS(); };
  const irA = o => { fijo = true; elegir(null); $('opciones').hidden = true; $('buscar').value = ''; $('hallados').textContent = ''; if (camara) apagarCamara(); cargar(o); };
  $('buscar').oninput = e => {
    const t = e.target.value.trim(), caja = $('hallados'); caja.textContent = '';
    const boton = (txt, o) => { const b = document.createElement('button'); b.textContent = txt; b.onclick = () => irA(o); caja.append(b); };
    const c = t.match(/^(-?\d+(?:\.\d+)?)[,;\s]+(-?\d+(?:\.\d+)?)$/);
    if (c && Math.abs(c[1]) < 85 && Math.abs(c[2]) <= 180) return boton(`Mirar desde ${t}`, { lat: +c[1], lon: +c[2], nombre: t });
    if (t.length < 2) return;
    const q = Datos.norm(t);
    POBLADOS.filter(p => Datos.norm(p[0]).includes(q)).slice(0, 6).forEach(p => boton(`${p[0]} (${p[1].toFixed(2)}, ${p[2].toFixed(2)})`, { lat: p[1], lon: p[2], nombre: p[0] }));
  };

  // ---------- Arranque ----------
  addEventListener('resize', medir); medir(); pintarModo();
  document.addEventListener('visibilitychange', () => {   // Android corta la cámara al salir de la app
    if (!document.hidden && camara) { const t = video.srcObject && video.srcObject.getVideoTracks()[0]; if (!t || t.readyState !== 'live') encenderCamara(); else video.play().catch(() => {}); }
  });
  addEventListener('online', () => { if (falta && aqui) cargar(aqui); });
  $('empezar').onclick = async () => {
    $('inicio').hidden = true; $('abajo').hidden = $('irBuscar').hidden = false;
    addEventListener('deviceorientationabsolute', orientacion); addEventListener('deviceorientation', orientacion);
    if (navigator.wakeLock) navigator.wakeLock.request('screen').catch(() => {});
    requestAnimationFrame(cuadro);
    await encenderCamara();                                // un permiso a la vez
    seguirGPS();
  };
  window.__horizonte = { get objetos() { return objetos; }, get rel() { return rel; }, get destinos() { return destinos; }, get cajas() { return cajas; }, get fijada() { return fijada; }, ejes, manual, cfg };
})();
