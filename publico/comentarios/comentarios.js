/*
 * Comentarios estilo Word para la réplica de anem.es
 * - Clic derecho  -> menú con «Añadir comentario»
 * - Seleccionar texto -> botón flotante «Añadir comentario»
 * - Panel lateral con hilos, respuestas, resolver/reabrir y eliminar
 * - Se guardan en el servidor (servidor.py). Si la página se abre como fichero,
 *   se guardan solo en este navegador (modo local).
 */
(function () {
  'use strict';
  if (window.__anemComentarios) return;
  window.__anemComentarios = true;

  var API = 'api/comentarios';
  var INTERVALO_REFRESCO = 15000;

  // ------------------------------------------------------------------ utilidades
  function h(tag, props) {
    var el = document.createElement(tag);
    if (props) {
      for (var k in props) {
        var v = props[k];
        if (v == null || v === false) continue;
        if (k === 'class') el.className = v;
        else if (k === 'text') el.textContent = v;
        else if (k.slice(0, 2) === 'on') el.addEventListener(k.slice(2), v);
        else el.setAttribute(k, v === true ? '' : v);
      }
    }
    for (var i = 2; i < arguments.length; i++) {
      var c = arguments[i];
      if (c == null || c === false) continue;
      if (Array.isArray(c)) c.forEach(function (x) { if (x) el.appendChild(typeof x === 'string' ? document.createTextNode(x) : x); });
      else el.appendChild(typeof c === 'string' ? document.createTextNode(c) : c);
    }
    return el;
  }
  function lsGet(k, d) { try { var v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } }
  function lsSet(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* sin espacio */ } }
  function idAleatorio() { return Math.random().toString(36).slice(2, 10) + Date.now().toString(36); }
  function plano(s) { return String(s || '').replace(/\s+/g, ' ').trim(); }
  function recortar(s, n) { s = plano(s); return s.length > n ? s.slice(0, n - 1) + '…' : s; }

  function hace(ts) {
    var s = Math.round((Date.now() - ts) / 1000);
    if (s < 45) return 'hace un momento';
    var m = Math.round(s / 60);
    if (m < 60) return 'hace ' + m + ' min';
    var hh = Math.round(m / 60);
    if (hh < 24) return 'hace ' + hh + ' h';
    var d = new Date(ts);
    var opts = { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' };
    if (d.getFullYear() !== new Date().getFullYear()) opts.year = 'numeric';
    return d.toLocaleString('es-ES', opts);
  }
  function fechaCompleta(ts) { return new Date(ts).toLocaleString('es-ES', { dateStyle: 'full', timeStyle: 'short' }); }

  function colorDe(nombre) {
    var x = 0;
    for (var i = 0; i < nombre.length; i++) x = (x * 31 + nombre.charCodeAt(i)) >>> 0;
    return 'hsl(' + (x % 360) + ',55%,42%)';
  }
  function iniciales(nombre) {
    var p = plano(nombre).split(' ').filter(Boolean);
    return ((p[0] || '?')[0] + (p.length > 1 ? p[p.length - 1][0] : '')).toUpperCase();
  }
  function avatar(nombre, peque) {
    return h('span', { class: 'anemc-avatar' + (peque ? ' anemc-avatar-peq' : ''), style: 'background:' + colorDe(nombre), 'aria-hidden': 'true', text: iniciales(nombre) });
  }

  // ------------------------------------------------------------------ estado
  var yo = lsGet('anemc_yo', null);
  if (!yo || !yo.id) { yo = { id: idAleatorio(), nombre: '' }; lsSet('anemc_yo', yo); }

  var claveAdmin = null;
  try {
    var qs = new URLSearchParams(location.search);
    if (qs.has('admin')) {
      claveAdmin = qs.get('admin');
      lsSet('anemc_admin', claveAdmin);
      qs.delete('admin');
      history.replaceState(null, '', location.pathname + (qs.toString() ? '?' + qs : '') + location.hash);
    } else claveAdmin = lsGet('anemc_admin', null);
  } catch (e) { /* navegador antiguo */ }

  var modo = 'servidor';          // o 'local'
  var comentarios = [];
  var firma = '';
  var encontrados = {};           // id -> true si su ancla está en la página
  var borrador = null;            // ancla pendiente de comentar
  var activo = null;              // id del comentario seleccionado
  var filtro = 'abiertos';        // abiertos | resueltos | todos
  var respondiendo = null;        // id del hilo con el cuadro de respuesta abierto
  var panelAbierto = false;

  // ------------------------------------------------------------------ almacenamiento
  function api(metodo, ruta, cuerpo) {
    return fetch(API + (ruta || ''), {
      method: metodo,
      headers: cuerpo ? { 'Content-Type': 'application/json' } : {},
      body: cuerpo ? JSON.stringify(cuerpo) : undefined,
      cache: 'no-store'
    }).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (j) {
        if (!r.ok) throw new Error(j.error || ('Error ' + r.status));
        return j;
      });
    });
  }
  var local = {
    todos: function () { return lsGet('anemc_local', []); },
    guardar: function (l) { lsSet('anemc_local', l); },
    cambiar: function (id, fn) {
      var l = local.todos();
      var c = l.filter(function (x) { return x.id === id; })[0];
      if (!c) return Promise.reject(new Error('Comentario no encontrado'));
      fn(c, l);
      local.guardar(l);
      return Promise.resolve(c);
    }
  };
  var almacen = {
    lista: function () { return modo === 'servidor' ? api('GET') : Promise.resolve(local.todos()); },
    crear: function (datos) {
      if (modo === 'servidor') return api('POST', '', datos);
      var c = { id: idAleatorio(), ancla: datos.ancla, texto: datos.texto, autor: datos.autor, autorId: datos.autorId, fecha: Date.now(), resuelto: false, respuestas: [] };
      var l = local.todos(); l.push(c); local.guardar(l);
      return Promise.resolve(c);
    },
    responder: function (id, datos) {
      if (modo === 'servidor') return api('POST', '/' + id + '/respuestas', datos);
      return local.cambiar(id, function (c) {
        c.respuestas = c.respuestas || [];
        c.respuestas.push({ id: idAleatorio(), texto: datos.texto, autor: datos.autor, autorId: datos.autorId, fecha: Date.now() });
      });
    },
    resolver: function (id, valor) {
      if (modo === 'servidor') return api('PATCH', '/' + id, { resuelto: valor, autor: yo.nombre });
      return local.cambiar(id, function (c) { c.resuelto = valor; if (valor) { c.resueltoPor = yo.nombre; c.fechaResuelto = Date.now(); } });
    },
    eliminar: function (id) {
      if (modo === 'servidor') {
        return api('DELETE', '/' + id + '?autorId=' + encodeURIComponent(yo.id) + (claveAdmin ? '&clave=' + encodeURIComponent(claveAdmin) : ''));
      }
      local.guardar(local.todos().filter(function (c) { return c.id !== id; }));
      return Promise.resolve({ ok: true });
    }
  };

  // ------------------------------------------------------------------ texto de la página
  var SALTAR = { SCRIPT: 1, STYLE: 1, NOSCRIPT: 1, TEMPLATE: 1, IFRAME: 1, TEXTAREA: 1, SELECT: 1, OPTION: 1, SVG: 1 };

  function mapaTexto() {
    var nodos = [], inicios = [], texto = '';
    var w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, {
      acceptNode: function (n) {
        for (var p = n.parentNode; p && p !== document.body; p = p.parentNode) {
          if (SALTAR[p.nodeName.toUpperCase()] || p === raiz) return NodeFilter.FILTER_REJECT;
        }
        return NodeFilter.FILTER_ACCEPT;
      }
    });
    var n;
    while ((n = w.nextNode())) { nodos.push(n); inicios.push(texto.length); texto += n.data; }
    return { nodos: nodos, inicios: inicios, texto: texto };
  }

  function anclaDeRango(rango) {
    if (!rango || rango.collapsed) return null;
    var m = mapaTexto(), s = -1, e = -1;
    for (var i = 0; i < m.nodos.length; i++) {
      var n = m.nodos[i];
      if (!rango.intersectsNode(n)) continue;
      var a = n === rango.startContainer ? rango.startOffset : 0;
      var b = n === rango.endContainer ? rango.endOffset : n.data.length;
      if (b <= a) continue;
      if (s < 0) s = m.inicios[i] + a;
      e = m.inicios[i] + b;
    }
    if (s < 0) return null;
    while (s < e && /\s/.test(m.texto[s])) s++;
    while (e > s && /\s/.test(m.texto[e - 1])) e--;
    if (e <= s) return null;
    return {
      tipo: 'texto',
      cita: m.texto.slice(s, e),
      prefijo: m.texto.slice(Math.max(0, s - 40), s),
      sufijo: m.texto.slice(e, e + 40),
      inicio: s,
      pos: s
    };
  }

  function rutaCss(el) {
    var partes = [];
    while (el && el.nodeType === 1 && el !== document.body && el !== document.documentElement) {
      if (el.id && !/^anemc/.test(el.id) && document.querySelectorAll('#' + CSS.escape(el.id)).length === 1) {
        partes.unshift('#' + CSS.escape(el.id));
        return partes.join(' > ');
      }
      var i = 1, s = el;
      while ((s = s.previousElementSibling)) if (s.nodeName === el.nodeName) i++;
      partes.unshift(el.nodeName.toLowerCase() + ':nth-of-type(' + i + ')');
      el = el.parentElement;
    }
    partes.unshift('body');
    return partes.join(' > ');
  }

  function describirElemento(el) {
    var tag = el.nodeName.toLowerCase();
    if (tag === 'img') return 'Imagen' + (el.alt ? ': ' + el.alt : '');
    var img = el.querySelector && !plano(el.textContent) && el.querySelector('img');
    if (img) return 'Imagen' + (img.alt ? ': ' + img.alt : '');
    var t = plano(el.innerText || el.textContent);
    return t ? recortar(t, 160) : 'Elemento <' + tag + '>';
  }

  function anclaDeElemento(el) {
    while (el && el.nodeType === 1 && (el.nodeName === 'MARK' && el.classList.contains('anemc-hl'))) el = el.parentElement;
    if (!el || el.nodeType !== 1 || el === document.body || el === document.documentElement) return null;
    var m = mapaTexto(), pos = 0;
    for (var i = 0; i < m.nodos.length; i++) {
      var rel = el.compareDocumentPosition(m.nodos[i]);
      if (rel & Node.DOCUMENT_POSITION_CONTAINED_BY || rel & Node.DOCUMENT_POSITION_FOLLOWING) { pos = m.inicios[i]; break; }
    }
    return { tipo: 'elemento', selector: rutaCss(el), descripcion: describirElemento(el), etiqueta: el.nodeName.toLowerCase(), pos: pos };
  }

  function localizar(ancla, m) {
    if (!ancla || ancla.tipo !== 'texto' || !ancla.cita) return null;
    var q = ancla.cita, mejor = -1, puntos = -Infinity, i = m.texto.indexOf(q), vueltas = 0;
    while (i !== -1 && vueltas++ < 500) {
      var p = 0, pre = m.texto.slice(Math.max(0, i - ancla.prefijo.length), i), suf = m.texto.slice(i + q.length, i + q.length + ancla.sufijo.length);
      for (var a = 1; a <= Math.min(pre.length, ancla.prefijo.length) && pre[pre.length - a] === ancla.prefijo[ancla.prefijo.length - a]; a++) p++;
      for (var b = 0; b < Math.min(suf.length, ancla.sufijo.length) && suf[b] === ancla.sufijo[b]; b++) p++;
      p -= Math.abs(i - (ancla.inicio || 0)) / 100000;
      if (p > puntos) { puntos = p; mejor = i; }
      i = m.texto.indexOf(q, i + 1);
    }
    return mejor < 0 ? null : { inicio: mejor, fin: mejor + q.length };
  }

  var PADRES_NO_ENVOLVIBLES = { TABLE: 1, TBODY: 1, THEAD: 1, TFOOT: 1, TR: 1, UL: 1, OL: 1, DL: 1, SELECT: 1 };

  function envolver(inicio, fin, id, clase) {
    var m = mapaTexto(), tramos = [], marcas = [];
    for (var i = 0; i < m.nodos.length; i++) {
      var ns = m.inicios[i], ne = ns + m.nodos[i].data.length;
      if (ne <= inicio) continue;
      if (ns >= fin) break;
      tramos.push({ nodo: m.nodos[i], a: Math.max(inicio, ns) - ns, b: Math.min(fin, ne) - ns });
    }
    tramos.forEach(function (t) {
      var nodo = t.nodo;
      if (!/\S/.test(nodo.data.slice(t.a, t.b))) return;
      if (!nodo.parentNode || PADRES_NO_ENVOLVIBLES[nodo.parentNode.nodeName]) return;
      if (t.b < nodo.data.length) nodo.splitText(t.b);
      var objetivo = t.a > 0 ? nodo.splitText(t.a) : nodo;
      var mk = document.createElement('mark');
      mk.className = 'anemc-hl ' + clase;
      mk.setAttribute('data-anemc-id', id);
      objetivo.parentNode.insertBefore(mk, objetivo);
      mk.appendChild(objetivo);
      marcas.push(mk);
    });
    return marcas;
  }

  function quitarResaltados() {
    var padres = [];
    document.querySelectorAll('mark.anemc-hl').forEach(function (mk) {
      var p = mk.parentNode;
      if (!p) return;
      while (mk.firstChild) p.insertBefore(mk.firstChild, mk);
      p.removeChild(mk);
      padres.push(p);
    });
    padres.forEach(function (p) { if (p.isConnected) p.normalize(); });
    document.querySelectorAll('[data-anemc-el]').forEach(function (el) {
      el.removeAttribute('data-anemc-el');
      el.classList.remove('anemc-el', 'anemc-el-activo', 'anemc-el-pendiente', 'anemc-el-resuelto');
    });
  }

  function elementoDe(ancla) {
    try { return ancla && ancla.selector ? document.querySelector(ancla.selector) : null; } catch (e) { return null; }
  }

  function aplicarResaltados() {
    quitarResaltados();
    encontrados = {};
    comentarios.forEach(function (c) {
      var visible = filtro === 'todos' || (filtro === 'resueltos') === !!c.resuelto;
      var a = c.ancla;
      if (a.tipo === 'elemento') {
        var el = elementoDe(a);
        if (!el) return;
        encontrados[c.id] = true;
        if (!visible) return;
        el.classList.add('anemc-el');
        if (c.resuelto) el.classList.add('anemc-el-resuelto');
        el.setAttribute('data-anemc-el', ((el.getAttribute('data-anemc-el') || '') + ' ' + c.id).trim());
      } else {
        var loc = localizar(a, mapaTexto());
        if (!loc) return;
        encontrados[c.id] = true;
        if (visible) envolver(loc.inicio, loc.fin, c.id, c.resuelto ? 'anemc-hl-resuelto' : '');
      }
    });
    if (borrador) {
      if (borrador.tipo === 'elemento') {
        var e2 = elementoDe(borrador);
        if (e2) { e2.classList.add('anemc-el', 'anemc-el-pendiente'); e2.setAttribute('data-anemc-el', ((e2.getAttribute('data-anemc-el') || '') + ' borrador').trim()); }
      } else {
        var l2 = localizar(borrador, mapaTexto());
        if (l2) envolver(l2.inicio, l2.fin, 'borrador', 'anemc-hl-pendiente');
      }
    }
    marcarActivo();
  }

  function objetivosDe(id) {
    var marcas = Array.prototype.slice.call(document.querySelectorAll('mark.anemc-hl[data-anemc-id="' + id + '"]'));
    var els = Array.prototype.slice.call(document.querySelectorAll('[data-anemc-el]')).filter(function (el) {
      return el.getAttribute('data-anemc-el').split(' ').indexOf(id) !== -1;
    });
    return marcas.concat(els);
  }

  function marcarActivo() {
    document.querySelectorAll('.anemc-hl-activo').forEach(function (x) { x.classList.remove('anemc-hl-activo'); });
    document.querySelectorAll('.anemc-el-activo').forEach(function (x) { x.classList.remove('anemc-el-activo'); });
    if (!activo) return;
    objetivosDe(activo).forEach(function (x) { x.classList.add(x.nodeName === 'MARK' ? 'anemc-hl-activo' : 'anemc-el-activo'); });
  }

  function irA(id) {
    var obj = objetivosDe(id)[0];
    if (!obj) return;
    var r = obj.getBoundingClientRect();
    window.scrollTo({ top: window.scrollY + r.top - window.innerHeight / 3, behavior: 'smooth' });
  }

  // ------------------------------------------------------------------ interfaz
  var raiz = h('div', { id: 'anemc-root' });
  var badge = h('span', { class: 'anemc-fab-num', text: '0' });
  var fab = h('button', { class: 'anemc-fab', type: 'button', title: 'Comentarios', 'aria-label': 'Abrir comentarios', onclick: function () { alternarPanel(); } },
    h('span', { class: 'anemc-ico', 'aria-hidden': 'true', text: '💬' }), badge);
  var menu = h('div', { class: 'anemc-menu', role: 'menu', hidden: true });
  var burbuja = h('button', { class: 'anemc-burbuja', type: 'button', hidden: true, title: 'Añadir comentario (Ctrl+Alt+M)' },
    h('span', { 'aria-hidden': 'true', text: '💬' }), ' Añadir comentario');
  var lista = h('div', { class: 'anemc-lista' });
  var aviso = h('div', { class: 'anemc-aviso', hidden: true });
  var pestanas = h('div', { class: 'anemc-pestanas', role: 'tablist' });
  var pie = h('div', { class: 'anemc-pie' });
  var panel = h('aside', { class: 'anemc-panel', 'aria-label': 'Comentarios' },
    h('div', { class: 'anemc-cabecera' },
      h('strong', { text: 'Comentarios' }),
      h('button', { class: 'anemc-x', type: 'button', title: 'Cerrar', 'aria-label': 'Cerrar', onclick: function () { alternarPanel(false); } }, '✕')),
    pestanas, aviso, lista, pie);
  var tostada = h('div', { class: 'anemc-tostada', role: 'status', hidden: true });
  raiz.append(fab, menu, burbuja, panel, tostada);

  var temporizadorTostada;
  function avisar(msg) {
    tostada.textContent = msg;
    tostada.hidden = false;
    clearTimeout(temporizadorTostada);
    temporizadorTostada = setTimeout(function () { tostada.hidden = true; }, 3500);
  }
  function fallo(e) { avisar('⚠ ' + (e && e.message ? e.message : 'No se pudo guardar')); }

  function alternarPanel(v) {
    panelAbierto = v == null ? !panelAbierto : v;
    panel.classList.toggle('anemc-abierto', panelAbierto);
    document.documentElement.classList.toggle('anemc-panel-abierto', panelAbierto);
    fab.setAttribute('aria-expanded', String(panelAbierto));
    if (!panelAbierto) { activo = null; marcarActivo(); }
  }

  function pedirNombre(contenedor) {
    if (yo.nombre) return null;
    var inp = h('input', { class: 'anemc-input', type: 'text', placeholder: 'Tu nombre', maxlength: '60', 'aria-label': 'Tu nombre' });
    contenedor.appendChild(inp);
    return inp;
  }
  function guardarNombre(inp) {
    if (!inp) return !!yo.nombre;
    var n = plano(inp.value);
    if (!n) { inp.focus(); avisar('Escribe tu nombre para que se sepa quién comenta'); return false; }
    yo.nombre = n.slice(0, 60); lsSet('anemc_yo', yo);
    return true;
  }
  function alPulsarTecla(enviar, cancelar) {
    return function (e) {
      if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); enviar(); }
      if (e.key === 'Escape') { e.preventDefault(); cancelar(); }
    };
  }

  function citaDe(ancla) {
    if (ancla.tipo === 'elemento') return h('div', { class: 'anemc-cita anemc-cita-el' }, h('span', { class: 'anemc-chip', text: '📌 ' + (ancla.etiqueta === 'img' ? 'imagen' : 'elemento') }), ' ', recortar(ancla.descripcion, 160));
    return h('div', { class: 'anemc-cita' }, '“' + recortar(ancla.cita, 220) + '”');
  }

  function tarjetaBorrador() {
    var cuerpo = h('div', { class: 'anemc-form' });
    var inpNombre = pedirNombre(cuerpo);
    var ta = h('textarea', { class: 'anemc-textarea', rows: '3', placeholder: 'Escribe tu comentario…', maxlength: '5000', 'aria-label': 'Comentario' });
    var boton = h('button', { class: 'anemc-btn anemc-btn-pri', type: 'button', text: 'Comentar' });
    function cancelar() { borrador = null; aplicarResaltados(); pintar(); }
    function enviar() {
      if (!guardarNombre(inpNombre)) return;
      var texto = ta.value.trim();
      if (!texto) { ta.focus(); return; }
      boton.disabled = true;
      almacen.crear({ ancla: borrador, texto: texto, autor: yo.nombre, autorId: yo.id }).then(function (c) {
        borrador = null; activo = c.id;
        return refrescar(true);
      }).then(function () { avisar('Comentario guardado ✓'); }).catch(function (e) { boton.disabled = false; fallo(e); });
    }
    ta.addEventListener('keydown', alPulsarTecla(enviar, cancelar));
    boton.addEventListener('click', enviar);
    cuerpo.append(ta, h('div', { class: 'anemc-botones' },
      h('button', { class: 'anemc-btn', type: 'button', text: 'Cancelar', onclick: cancelar }), boton));
    var card = h('div', { class: 'anemc-card anemc-card-borrador' },
      h('div', { class: 'anemc-cab' }, avatar(yo.nombre || '?'), h('div', { class: 'anemc-quien' }, h('strong', { text: yo.nombre || 'Nuevo comentario' }))),
      citaDe(borrador), cuerpo);
    setTimeout(function () { (inpNombre || ta).focus(); }, 30);
    return card;
  }

  function puedoEliminar(c) { return modo === 'local' || !!claveAdmin || c.autorId === yo.id; }

  function tarjeta(c) {
    var card = h('div', { class: 'anemc-card' + (c.resuelto ? ' anemc-card-resuelta' : '') + (c.id === activo ? ' anemc-card-activa' : ''), 'data-id': c.id, tabindex: '0' });
    card.addEventListener('click', function (e) {
      if (e.target.closest('button, textarea, input')) return;
      activar(c.id, true);
    });
    var cab = h('div', { class: 'anemc-cab' }, avatar(c.autor),
      h('div', { class: 'anemc-quien' }, h('strong', { text: c.autor }), h('span', { class: 'anemc-fecha', title: fechaCompleta(c.fecha), text: hace(c.fecha) })),
      c.resuelto ? h('span', { class: 'anemc-chip anemc-chip-ok', title: c.resueltoPor ? 'Resuelto por ' + c.resueltoPor : '', text: '✓ Resuelto' }) : null);
    card.append(cab, citaDe(c.ancla));
    if (!encontrados[c.id]) card.appendChild(h('div', { class: 'anemc-huerfano', text: 'El contenido original ya no se encuentra en la página.' }));
    card.appendChild(h('div', { class: 'anemc-texto', text: c.texto }));

    (c.respuestas || []).forEach(function (r) {
      card.appendChild(h('div', { class: 'anemc-respuesta' },
        h('div', { class: 'anemc-cab' }, avatar(r.autor, true),
          h('div', { class: 'anemc-quien' }, h('strong', { text: r.autor }), h('span', { class: 'anemc-fecha', title: fechaCompleta(r.fecha), text: hace(r.fecha) }))),
        h('div', { class: 'anemc-texto', text: r.texto })));
    });

    if (respondiendo === c.id) {
      var f = h('div', { class: 'anemc-form' });
      var inpN = pedirNombre(f);
      var ta = h('textarea', { class: 'anemc-textarea', rows: '2', placeholder: 'Responder…', maxlength: '5000', 'aria-label': 'Respuesta' });
      var b = h('button', { class: 'anemc-btn anemc-btn-pri', type: 'button', text: 'Responder' });
      var cancelar = function () { respondiendo = null; pintar(); };
      var enviar = function () {
        if (!guardarNombre(inpN)) return;
        var t = ta.value.trim();
        if (!t) { ta.focus(); return; }
        b.disabled = true;
        almacen.responder(c.id, { texto: t, autor: yo.nombre, autorId: yo.id }).then(function () {
          respondiendo = null; return refrescar(true);
        }).catch(function (e) { b.disabled = false; fallo(e); });
      };
      ta.addEventListener('keydown', alPulsarTecla(enviar, cancelar));
      b.addEventListener('click', enviar);
      f.append(ta, h('div', { class: 'anemc-botones' }, h('button', { class: 'anemc-btn', type: 'button', text: 'Cancelar', onclick: cancelar }), b));
      card.appendChild(f);
      setTimeout(function () { (inpN || ta).focus(); }, 30);
    }

    card.appendChild(h('div', { class: 'anemc-acciones' },
      respondiendo !== c.id ? h('button', { class: 'anemc-link', type: 'button', text: '↩ Responder', onclick: function () { respondiendo = c.id; activo = c.id; pintar(); marcarActivo(); } }) : null,
      h('button', {
        class: 'anemc-link', type: 'button', text: c.resuelto ? '↺ Reabrir' : '✓ Resolver',
        onclick: function () { almacen.resolver(c.id, !c.resuelto).then(function () { return refrescar(true); }).catch(fallo); }
      }),
      puedoEliminar(c) ? h('button', {
        class: 'anemc-link anemc-link-peligro', type: 'button', text: '🗑 Eliminar',
        onclick: function () {
          if (!confirm('¿Eliminar este comentario y sus respuestas?')) return;
          almacen.eliminar(c.id).then(function () { if (activo === c.id) activo = null; return refrescar(true); }).catch(fallo);
        }
      }) : null));
    return card;
  }

  function pintar() {
    var abiertos = comentarios.filter(function (c) { return !c.resuelto; }).length;
    var resueltos = comentarios.length - abiertos;
    badge.textContent = String(abiertos);
    badge.hidden = abiertos === 0;

    pestanas.textContent = '';
    [['abiertos', 'Abiertos', abiertos], ['resueltos', 'Resueltos', resueltos], ['todos', 'Todos', comentarios.length]].forEach(function (p) {
      pestanas.appendChild(h('button', {
        class: 'anemc-pestana' + (filtro === p[0] ? ' anemc-pestana-act' : ''), type: 'button', role: 'tab', 'aria-selected': String(filtro === p[0]),
        onclick: function () { filtro = p[0]; aplicarResaltados(); pintar(); }
      }, p[1] + ' ', h('span', { class: 'anemc-cuenta', text: String(p[2]) })));
    });

    var avisos = [];
    if (modo === 'local') avisos.push('Modo local: abre la web con el servidor (servidor.py) para que los comentarios se compartan con todos. Ahora solo se guardan en este navegador.');
    if (claveAdmin && modo === 'servidor') avisos.push('Modo administrador: puedes eliminar cualquier comentario.');
    aviso.textContent = avisos.join(' ');
    aviso.hidden = !avisos.length;

    var scroll = lista.scrollTop;
    lista.textContent = '';
    if (borrador) lista.appendChild(tarjetaBorrador());
    var visibles = comentarios.filter(function (c) { return filtro === 'todos' || (filtro === 'resueltos') === !!c.resuelto; })
      .sort(function (a, b) { return (a.ancla.pos || 0) - (b.ancla.pos || 0) || a.fecha - b.fecha; });
    visibles.forEach(function (c) { lista.appendChild(tarjeta(c)); });
    if (!visibles.length && !borrador) {
      lista.appendChild(h('div', { class: 'anemc-vacio' },
        h('div', { class: 'anemc-vacio-ico', 'aria-hidden': 'true', text: '💬' }),
        h('p', { text: filtro === 'resueltos' ? 'No hay comentarios resueltos.' : 'Todavía no hay comentarios.' }),
        h('p', { class: 'anemc-sutil', text: 'Selecciona un texto o haz clic derecho sobre cualquier parte de la página y elige «Añadir comentario».' })));
    }
    lista.scrollTop = scroll;

    pie.textContent = '';
    [
      h('span', null, yo.nombre ? 'Comentas como ' : 'Aún no has puesto tu nombre', yo.nombre ? h('strong', { text: yo.nombre }) : null),
      h('button', {
        class: 'anemc-link', type: 'button', text: yo.nombre ? 'cambiar' : 'ponerlo',
        onclick: function () {
          var n = prompt('Tu nombre:', yo.nombre || '');
          if (n != null && plano(n)) { yo.nombre = plano(n).slice(0, 60); lsSet('anemc_yo', yo); pintar(); }
        }
      }),
      claveAdmin || modo === 'local' ? h('button', { class: 'anemc-link', type: 'button', text: '⬇ Exportar', title: 'Descargar todos los comentarios (JSON)', onclick: exportar }) : null
    ].forEach(function (x) { if (x) pie.appendChild(x); });
  }

  function exportar() {
    var blob = new Blob([JSON.stringify(comentarios, null, 2)], { type: 'application/json' });
    var a = h('a', { href: URL.createObjectURL(blob), download: 'comentarios-anem-' + new Date().toISOString().slice(0, 10) + '.json' });
    document.body.appendChild(a); a.click(); a.remove();
  }

  function activar(id, desplazar) {
    activo = id;
    if (!panelAbierto) alternarPanel(true);
    lista.querySelectorAll('.anemc-card-activa').forEach(function (x) { x.classList.remove('anemc-card-activa'); });
    var card = lista.querySelector('[data-id="' + id + '"]');
    if (card) { card.classList.add('anemc-card-activa'); card.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }
    marcarActivo();
    if (desplazar) irA(id);
  }

  function empezarBorrador(ancla) {
    if (!ancla) { avisar('No se puede comentar aquí'); return; }
    ocultarMenu(); ocultarBurbuja();
    var sel = window.getSelection();
    if (sel) sel.removeAllRanges();
    borrador = ancla;
    activo = null;
    if (filtro === 'resueltos') filtro = 'abiertos';
    alternarPanel(true);
    aplicarResaltados();
    pintar();
    lista.scrollTop = 0;
  }

  // ------------------------------------------------------------------ menú contextual
  var anclaMenu = null;
  function itemMenu(icono, texto, sub, accion) {
    return h('button', { class: 'anemc-item', type: 'button', role: 'menuitem', onclick: function () { ocultarMenu(); accion(); } },
      h('span', { class: 'anemc-item-ico', 'aria-hidden': 'true', text: icono }),
      h('span', { class: 'anemc-item-txt' }, texto, sub ? h('small', { text: sub }) : null));
  }

  function mostrarMenu(x, y, ancla, objetivo, textoSel) {
    anclaMenu = ancla;
    menu.textContent = '';
    menu.appendChild(itemMenu('💬', 'Añadir comentario',
      ancla ? (ancla.tipo === 'texto' ? 'Sobre el texto seleccionado' : 'Sobre este elemento') : null,
      function () { empezarBorrador(anclaMenu); }));
    var ids = [];
    if (objetivo) {
      var mk = objetivo.closest && objetivo.closest('mark.anemc-hl');
      if (mk && mk.getAttribute('data-anemc-id') !== 'borrador') ids.push(mk.getAttribute('data-anemc-id'));
      var elc = objetivo.closest && objetivo.closest('[data-anemc-el]');
      if (elc) elc.getAttribute('data-anemc-el').split(' ').forEach(function (i) { if (i !== 'borrador') ids.push(i); });
    }
    if (ids.length) menu.appendChild(itemMenu('👁', 'Ver comentario de aquí', null, function () { activar(ids[0], false); }));
    menu.appendChild(itemMenu('🗂', 'Ver todos los comentarios', comentarios.length ? comentarios.length + ' en total' : null, function () { alternarPanel(true); }));
    if (textoSel && navigator.clipboard) {
      menu.appendChild(h('div', { class: 'anemc-sep' }));
      menu.appendChild(itemMenu('📋', 'Copiar', null, function () { navigator.clipboard.writeText(textoSel).then(function () { avisar('Copiado'); }); }));
    }
    var enlace = objetivo && objetivo.closest && objetivo.closest('a[href]');
    if (enlace) {
      if (!textoSel) menu.appendChild(h('div', { class: 'anemc-sep' }));
      menu.appendChild(itemMenu('↗', 'Abrir enlace en una pestaña nueva', null, function () { window.open(enlace.href, '_blank', 'noopener'); }));
    }
    menu.appendChild(h('div', { class: 'anemc-menu-pie', text: 'Mayús + clic derecho: menú del navegador' }));
    menu.hidden = false;
    var r = menu.getBoundingClientRect();
    menu.style.left = Math.max(4, Math.min(x, window.innerWidth - r.width - 4)) + 'px';
    menu.style.top = Math.max(4, Math.min(y, window.innerHeight - r.height - 4)) + 'px';
    var primero = menu.querySelector('.anemc-item');
    if (primero) primero.focus({ preventScroll: true });
  }
  function ocultarMenu() { menu.hidden = true; }

  document.addEventListener('contextmenu', function (e) {
    if (e.shiftKey || raiz.contains(e.target)) return;
    if (e.target.closest && e.target.closest('input, textarea, [contenteditable="true"]')) return;
    e.preventDefault();
    var sel = window.getSelection(), ancla = null, textoSel = '';
    if (sel && sel.rangeCount && !sel.isCollapsed && !raiz.contains(sel.anchorNode)) {
      textoSel = sel.toString();
      ancla = anclaDeRango(sel.getRangeAt(0));
    }
    if (!ancla) ancla = anclaDeElemento(e.target);
    ocultarBurbuja();
    mostrarMenu(e.clientX, e.clientY, ancla, e.target, textoSel);
  });

  menu.addEventListener('keydown', function (e) {
    var items = Array.prototype.slice.call(menu.querySelectorAll('.anemc-item'));
    var i = items.indexOf(document.activeElement);
    if (e.key === 'ArrowDown') { e.preventDefault(); items[(i + 1) % items.length].focus(); }
    if (e.key === 'ArrowUp') { e.preventDefault(); items[(i - 1 + items.length) % items.length].focus(); }
    if (e.key === 'Escape') { e.preventDefault(); ocultarMenu(); }
  });

  // ------------------------------------------------------------------ burbuja al seleccionar
  var ratonPulsado = false, rangoBurbuja = null, tBurbuja;
  function ocultarBurbuja() { burbuja.hidden = true; rangoBurbuja = null; }
  function revisarSeleccion() {
    if (ratonPulsado) return;
    var sel = window.getSelection();
    if (!sel || !sel.rangeCount || sel.isCollapsed || !plano(sel.toString()) || raiz.contains(sel.anchorNode) ||
      (sel.anchorNode && sel.anchorNode.parentElement && sel.anchorNode.parentElement.closest('input, textarea'))) { ocultarBurbuja(); return; }
    var rango = sel.getRangeAt(0);
    var rects = rango.getClientRects();
    var r = rects.length ? rects[rects.length - 1] : rango.getBoundingClientRect();
    if (!r || (!r.width && !r.height)) { ocultarBurbuja(); return; }
    rangoBurbuja = rango.cloneRange();
    burbuja.hidden = false;
    var bw = burbuja.offsetWidth, bh = burbuja.offsetHeight;
    var top = r.bottom + 8;
    if (top + bh > window.innerHeight - 8) top = r.top - bh - 8;
    burbuja.style.top = Math.max(8, top) + 'px';
    burbuja.style.left = Math.max(8, Math.min(r.right - bw / 2, window.innerWidth - bw - 8)) + 'px';
  }
  document.addEventListener('mousedown', function (e) {
    if (!menu.contains(e.target)) ocultarMenu();
    if (e.button === 0 && !raiz.contains(e.target)) { ratonPulsado = true; ocultarBurbuja(); }
  }, true);
  document.addEventListener('mouseup', function () {
    if (!ratonPulsado) return;
    ratonPulsado = false;
    setTimeout(revisarSeleccion, 10);
  }, true);
  document.addEventListener('selectionchange', function () {
    clearTimeout(tBurbuja);
    tBurbuja = setTimeout(revisarSeleccion, 250);
  });
  burbuja.addEventListener('mousedown', function (e) { e.preventDefault(); });
  burbuja.addEventListener('click', function () { empezarBorrador(anclaDeRango(rangoBurbuja)); });

  window.addEventListener('scroll', function () { ocultarMenu(); if (!burbuja.hidden) revisarSeleccion(); }, { passive: true });
  window.addEventListener('resize', function () { ocultarMenu(); ocultarBurbuja(); });
  window.addEventListener('blur', ocultarMenu);

  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape') { ocultarMenu(); ocultarBurbuja(); }
    // Atajo de Word: Ctrl+Alt+M (o Cmd+Alt+M)
    if ((e.ctrlKey || e.metaKey) && e.altKey && (e.key === 'm' || e.key === 'M' || e.code === 'KeyM')) {
      var sel = window.getSelection();
      if (sel && sel.rangeCount && !sel.isCollapsed && !raiz.contains(sel.anchorNode)) {
        e.preventDefault();
        empezarBorrador(anclaDeRango(sel.getRangeAt(0)));
      }
    }
  });

  // Clic en un texto resaltado -> abrir su comentario
  document.addEventListener('click', function (e) {
    if (raiz.contains(e.target)) return;
    var sel = window.getSelection();
    if (sel && !sel.isCollapsed) return;
    var mk = e.target.closest && e.target.closest('mark.anemc-hl');
    if (mk && !mk.closest('a[href]')) {
      var id = mk.getAttribute('data-anemc-id');
      if (id !== 'borrador') activar(id, false);
    }
  });

  // ------------------------------------------------------------------ carga y refresco
  function refrescar(forzar) {
    return almacen.lista().then(function (l) {
      if (!Array.isArray(l)) return;
      var nueva = JSON.stringify(l);
      if (!forzar && nueva === firma) return;
      firma = nueva;
      comentarios = l;
      aplicarResaltados();
      pintar();
      if (activo) activar(activo, false);
    });
  }

  function arrancar() {
    document.body.appendChild(raiz);
    if (location.protocol === 'file:') modo = 'local';
    var inicio = modo === 'servidor'
      ? api('GET').then(function () { /* el servidor responde */ }, function () { modo = 'local'; })
      : Promise.resolve();
    inicio.then(function () {
      if (claveAdmin && modo === 'servidor') {
        fetch('api/admin?clave=' + encodeURIComponent(claveAdmin), { cache: 'no-store' }).then(function (x) { return x.json(); }).then(function (r) {
          if (!r.ok) { claveAdmin = null; lsSet('anemc_admin', null); avisar('La clave de administrador no es válida'); pintar(); }
        }).catch(function () { /* ignorar */ });
      }
      return refrescar(true);
    }).then(function () {
      if (!lsGet('anemc_bienvenida', false)) {
        lsSet('anemc_bienvenida', true);
        var globo = h('div', { class: 'anemc-globo', role: 'note' },
          h('strong', { text: '¡Puedes dejar comentarios!' }),
          h('span', { text: 'Selecciona un texto o haz clic derecho en cualquier parte de la página y elige «Añadir comentario».' }),
          h('button', { class: 'anemc-btn anemc-btn-pri', type: 'button', text: 'Entendido', onclick: function () { globo.remove(); } }));
        raiz.appendChild(globo);
        setTimeout(function () { if (globo.isConnected) globo.remove(); }, 15000);
      }
    }).catch(function (e) { fallo(e); pintar(); });

    // Los comentarios de otras personas aparecen solos
    setInterval(function () {
      if (modo !== 'servidor' || document.hidden || borrador || respondiendo) return;
      refrescar(false).catch(function () { /* sin conexión momentánea */ });
    }, INTERVALO_REFRESCO);
    // Fechas relativas al día
    setInterval(function () { if (panelAbierto && !borrador && !respondiendo) pintar(); }, 60000);

    // Si la web carga contenido tarde (imágenes, bloques), recolocar resaltados
    window.addEventListener('load', function () { if (comentarios.length) aplicarResaltados(); });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', arrancar);
  else arrancar();
})();
