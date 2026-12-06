const NT = {
  R: { c: '#38bdf8', r: 23, i: '🌊', label: 'Reservoir' },
  T: { c: '#a78bfa', r: 18, i: '⚙️', label: 'Treatment Plant' },
  K: { c: '#fbbf24', r: 16, i: '🛢', label: 'Storage Tank' },
  N: { c: '#34d399', r: 14, i: '🏠', label: 'Neighbourhood' }
};

const $ = id => document.getElementById(id);
const sleep = ms => new Promise(r => setTimeout(r, ms));
const esc = s => String(s).replace(/[&<>"']/g, m => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));
const plen = (a, b) => Math.max(1, Math.round(Math.hypot(a.x - b.x, a.y - b.y) / 10));
const nodeIcon = n => (n.pri ? (n.kind === 'school' ? '🏫' : '🏥') : (NT[n.t] || NT.N).i);

const api = async (path, body) => {
  const res = await fetch('/api/' + path, body ? {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  } : {});
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'API error');
  return data;
};

let S = null;
let A = null;
let B = null;
let sel = null;
let mode = null; // null | 'add' | 'place' | 'bio'
let placeType = 'N';
let pend = null;
let hist = [];
let hi = -1;
let crit = true;
let split = false;
let snd = true;
let parts = [];
let busy = false;
let ac = null;
let algo = 'dijkstra';
let demandMult = 1.0;
let supplyPct = 100;
let highlightRouteId = null;
let highlightPathEdges = null;
let healActive = false;
let healBypass = null;
let traceState = null;
let bioState = null;
let shockwaves = []; // [{ x, y, kind }]
let surgeBadges = {}; // { [edgeId]: '+35% ⚡' }
let drag = null;

function beep(f, t = 'sine', d = 0.16, v = 0.05) {
  if (!snd) return;
  try {
    ac = ac || new (window.AudioContext || window.webkitAudioContext)();
    const o = ac.createOscillator();
    const g = ac.createGain();
    o.type = t;
    o.frequency.value = f;
    g.gain.value = v;
    o.connect(g);
    g.connect(ac.destination);
    o.start();
    g.gain.exponentialRampToValueAtTime(0.0001, ac.currentTime + d);
    o.stop(ac.currentTime + d);
  } catch (_) {}
}
const alarm = () => {
  beep(880, 'square', 0.14);
  setTimeout(() => beep(620, 'square', 0.18), 170);
};
const chime = () => [523, 659, 784].forEach((f, i) => setTimeout(() => beep(f, 'sine', 0.25), i * 95));

function log(m) {
  const d = document.createElement('div');
  const ts = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  d.textContent = `${ts} · ${m}`;
  $('log').prepend(d);
}

const uc = u => (u > 0.9 ? '#f43f5e' : u > 0.65 ? '#fbbf24' : '#22d3ee');

function arrowPolygon(p1, p2, posFrac, size = 6.5) {
  const dx = p2.x - p1.x;
  const dy = p2.y - p1.y;
  const dist = Math.hypot(dx, dy) || 1;
  const ux = dx / dist;
  const uy = dy / dist;
  const cx = p1.x + dx * posFrac;
  const cy = p1.y + dy * posFrac;
  const tipX = cx + ux * size;
  const tipY = cy + uy * size;
  const baseX = cx - ux * (size * 0.7);
  const baseY = cy - uy * (size * 0.7);
  const px = -uy * (size * 0.75);
  const py = ux * (size * 0.75);
  return `${tipX.toFixed(1)},${tipY.toFixed(1)} ${(baseX + px).toFixed(1)},${(baseY + py).toFixed(1)} ${(baseX - px).toFixed(1)},${(baseY - py).toFixed(1)}`;
}

function getEdgeDir(e, an) {
  const f = an.edges[e.id];
  if (f && f.flow > 0.1) return f.dir;
  const la = an.levels ? an.levels[e.a] : undefined;
  const lb = an.levels ? an.levels[e.b] : undefined;
  if (la !== undefined && lb !== undefined && la !== lb) {
    return la < lb ? [e.a, e.b] : [e.b, e.a];
  }
  return null;
}

function arrowPositions(a, b, hasFlow) {
  const dist = Math.hypot(b.x - a.x, b.y - a.y);
  if (!hasFlow) return [0.5];
  return dist > 175 ? [0.32, 0.68] : [0.5];
}

function triggerWave(x, y, kind = 'burst') {
  shockwaves.push({ x, y, kind });
  setTimeout(() => {
    shockwaves.shift();
    if (S && A) draw($('svg'), S, A, true);
  }, 1150);
}

function draw(el, st, an, live) {
  const nm = {};
  st.nodes.forEach(n => { nm[n.id] = n; });

  let defs = '<defs><filter id="gl" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="3.2" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter>';
  st.nodes.forEach(n => {
    if (n.t === 'R' || n.t === 'K') {
      const r = (NT[n.t] || NT.N).r;
      defs += `<clipPath id="clip-${live ? 'l' : 'b'}-${n.id}"><circle cx="${n.x}" cy="${n.y}" r="${r - 2}"/></clipPath>`;
    }
  });
  defs += '</defs>';

  let h = defs;

  const alt = new Set();
  const hiRoute = highlightRouteId ? an.rer.find(r => r.id === highlightRouteId) : null;
  const hiEdges = new Set(highlightPathEdges || (hiRoute ? hiRoute.path : []));
  const hiNodes = new Set(hiRoute ? hiRoute.route : []);
  an.rer.forEach(r => r.path.forEach(i => alt.add(i)));

  // Detect edges feeding priority nodes so particles shimmer gold
  const priEdgeSet = new Set();
  st.edges.forEach(e => {
    const na = nm[e.a];
    const nb = nm[e.b];
    if ((na && na.pri) || (nb && nb.pri)) priEdgeSet.add(e.id);
  });

  st.edges.forEach(e => {
    const a = nm[e.a];
    const b = nm[e.b];
    if (!a || !b) return;
    const mx = (a.x + b.x) / 2;
    const my = (a.y + b.y) / 2;
    const f = an.edges[e.id];
    const ok = e.s === 'ok';
    const u = f ? f.util : 0;
    const col = ok ? uc(u) : { leak: '#fb923c', blocked: '#f43f5e', maint: '#64748b', burst: '#ff2d55' }[e.s];
    const w = ok ? 3.2 + Math.min(1, u) * 7.5 : 4.2;
    const ln = `x1="${a.x}" y1="${a.y}" x2="${b.x}" y2="${b.y}"`;
    const isHi = live && hiEdges.has(e.id);
    const isBio = live && bioState && bioState.exposedEdges.has(e.id);
    const isTrace = live && traceState && traceState.edges.has(e.id);
    const isBridge = ok && crit && an.bridges.includes(e.id);
    const imp = an.edgeImpact ? an.edgeImpact[e.id] : null;

    h += `<g data-e="${e.id}">`;
    if (isBridge) {
      h += `<line ${ln} stroke="#fbbf24" stroke-width="${w + 7}" stroke-linecap="round" opacity="0.16"/>`;
    }
    h += `<line ${ln} stroke="${isBio ? '#c084fc' : col}" stroke-width="${isHi ? w + 3 : w}" stroke-linecap="round" opacity="${ok ? (f && f.flow > 0 ? 0.9 : 0.45) : 0.92}" ${ok ? '' : 'stroke-dasharray="7 7"'} filter="url(#gl)"/>`;

    if (live && sel && sel.k === 'e' && sel.id === e.id) {
      h += `<line ${ln} stroke="#ffffff" stroke-width="2.4" opacity="0.95"/>`;
    }
    if (isHi) {
      h += `<line class="heal-stream" ${ln} stroke="#34d399" stroke-width="3.6" stroke-dasharray="6 7" stroke-linecap="round"/>`;
    } else if (alt.has(e.id)) {
      h += `<line class="${healActive ? 'heal-stream' : 'alt'}" ${ln} stroke="${healActive ? '#34d399' : '#67e8f9'}" stroke-width="2.6" stroke-dasharray="4 8" stroke-linecap="round"/>`;
    }
    if (isTrace) {
      h += `<line ${ln} stroke="#38bdf8" stroke-width="3.8" opacity="0.95"/>`;
    }

    if (ok) {
      const dir = getEdgeDir(e, an);
      if (dir) {
        const from = nm[dir[0]];
        const to = nm[dir[1]];
        const hasFlow = f && f.flow >= 1;
        arrowPositions(from, to, hasFlow).forEach(frac => {
          h += `<polygon points="${arrowPolygon(from, to, frac, hasFlow ? 6.5 : 5)}" fill="${isBio ? '#e9d5ff' : hasFlow ? '#e0f7ff' : '#94a3b8'}" opacity="${hasFlow ? 0.94 : 0.65}"/>`;
        });
      }
    }

    if (!ok) {
      h += `<text x="${mx}" y="${my + 6}" font-size="16" text-anchor="middle">${{ leak: '💧', blocked: '⛔', maint: '🔧', burst: '💥' }[e.s]}</text>`;
    } else if (isBridge) {
      const cutN = imp ? imp.cutNeighbourhoods : 0;
      h += `<circle cx="${mx}" cy="${my}" r="9.5" fill="#0b1630" stroke="#fbbf24" stroke-width="2.3"/>`;
      h += `<text x="${mx}" y="${my + 3.8}" font-size="10.5" fill="#fbbf24" text-anchor="middle" style="font-weight:700">${cutN > 0 ? '!' + cutN : '!'}</text>`;
    }

    if (live && surgeBadges[e.id]) {
      h += `<rect x="${mx - 24}" y="${my - 23}" width="48" height="16" rx="6" fill="#7f1d1d" stroke="#f43f5e" stroke-width="1.2"/>`;
      h += `<text x="${mx}" y="${my - 11.5}" font-size="9.5" fill="#fecdd3" text-anchor="middle" style="font-weight:700">${surgeBadges[e.id]}</text>`;
    }

    if (live) h += `<line class="hit" ${ln}/>`;
    h += '</g>';
  });

  h += '<g id="pt"></g>';

  // Shockwaves layer
  if (live && shockwaves.length) {
    shockwaves.forEach(w => {
      h += `<circle class="${w.kind === 'heal' ? 'heal-wave' : 'burst-wave'}" cx="${w.x}" cy="${w.y}" r="8"/>`;
    });
  }

  st.nodes.forEach(n => {
    const c = NT[n.t] || NT.N;
    const dead = an.affected.includes(n.id);
    const sv = an.served[n.id];
    const fr = sv && sv.need ? sv.got / sv.need : 1;
    const R = c.r + 5;
    const C = 2 * Math.PI * R;
    const isSel = live && ((sel && sel.k === 'n' && sel.id === n.id) || pend === n.id || hiNodes.has(n.id));
    const isBio = live && bioState && bioState.exposedNodes.has(n.id);
    const isTrace = live && traceState && traceState.visited.has(n.id);
    const isAP = crit && an.articulationPoints && an.articulationPoints.includes(n.id);
    const psi = an.pressure ? an.pressure[n.id] : 100;

    h += `<g class="nd" data-n="${n.id}">`;

    // Decorative sonar ripple around active Reservoirs
    if (n.t === 'R' && !dead) {
      h += `<circle class="sonar" cx="${n.x}" cy="${n.y}" r="${c.r}"/>`;
    }
    if (dead) h += `<circle class="pulse" cx="${n.x}" cy="${n.y}"/>`;
    if (isBio) h += `<circle class="pulse-bio" cx="${n.x}" cy="${n.y}"/>`;

    // Priority shield rotating halo for Hospitals & Schools
    if (n.pri && !dead) {
      h += `<circle class="pri-ring" cx="${n.x}" cy="${n.y}" r="${c.r + 9}" style="transform-origin:${n.x}px ${n.y}px"/>`;
    }

    // Tarjan Articulation Point (SPOF) rotating dashed warning halo
    if (isAP) {
      h += `<circle class="spof-ring" cx="${n.x}" cy="${n.y}" r="${c.r + (n.pri ? 13 : 8)}" style="transform-origin:${n.x}px ${n.y}px"/>`;
    }

    if (isTrace) {
      h += `<circle cx="${n.x}" cy="${n.y}" r="${c.r + 11}" fill="none" stroke="#38bdf8" stroke-width="2.5" opacity="0.95"/>`;
    }
    if (n.t === 'N') {
      h += `<circle cx="${n.x}" cy="${n.y}" r="${R}" fill="none" stroke="${fr > 0.99 ? '#34d399' : fr > 0.5 ? '#fbbf24' : '#f43f5e'}" stroke-width="3" stroke-dasharray="${fr * C} ${C}" transform="rotate(-90 ${n.x} ${n.y})" opacity="0.92"/>`;
    }

    h += `<circle cx="${n.x}" cy="${n.y}" r="${c.r}" fill="${isBio ? '#581c87' : dead ? '#3b1219' : c.c}" stroke="${isSel ? '#ffffff' : '#0b1630'}" stroke-width="${isSel ? 4 : 3}" filter="url(#gl)"/>`;

    // Animated sloshing liquid level inside Reservoirs and Tanks
    if ((n.t === 'R' || n.t === 'K') && !dead) {
      const fillFrac = n.t === 'R' ? (supplyPct / 100) * 0.72 + 0.18 : 0.62;
      const waterY = n.y + c.r - fillFrac * (c.r * 2);
      const wx = n.x - c.r - 10;
      const wPath = `M ${wx} ${waterY} q 6 -4 12 0 t 12 0 t 12 0 t 12 0 t 12 0 t 12 0 L ${wx + 72} ${n.y + c.r + 6} L ${wx} ${n.y + c.r + 6} Z`;
      h += `<g clip-path="url(#clip-${live ? 'l' : 'b'}-${n.id})"><path class="tank-wave" d="${wPath}" fill="#ffffff33"/></g>`;
    }

    h += `<text x="${n.x}" y="${n.y + 5}" style="font-size:${c.r}px">${nodeIcon(n)}</text>`;
    h += `<text x="${n.x}" y="${n.y + c.r + 17}">${n.pri ? '★ ' : ''}${esc(n.name)}</text>`;

    if (n.t === 'N') {
      const subTxt = dead ? 'NO WATER' : `${n.pop.toLocaleString()} · ${psi} PSI`;
      h += `<text x="${n.x}" y="${n.y + c.r + 29}" style="fill:${dead ? '#f43f5e' : psi < 35 ? '#fbbf24' : '#8aa0c4'};font-size:10px">${subTxt}</text>`;
    } else if (isAP) {
      const ni = an.nodeImpact ? an.nodeImpact[n.id] : null;
      const tag = ni && ni.cutNeighbourhoods > 0 ? `SPOF -${ni.cutNeighbourhoods}` : 'SPOF';
      h += `<text x="${n.x}" y="${n.y + c.r + 28}" style="fill:#fbbf24;font-size:9.5px;font-weight:700">${tag}</text>`;
    }

    if (traceState && traceState.depthMap[n.id] !== undefined) {
      h += `<text x="${n.x}" y="${n.y - c.r - 8}" style="fill:#38bdf8;font-size:10px;font-weight:700">step ${traceState.depthMap[n.id]}</text>`;
    }
    h += '</g>';
  });

  el.innerHTML = h;

  if (live) {
    parts = [];
    const g = el.querySelector('#pt');
    st.edges.forEach(e => {
      const f = an.edges[e.id];
      if (!f || f.flow < 1) return;
      const k = Math.min(6, 1 + Math.ceil(f.flow / 32));
      const isPriPipe = priEdgeSet.has(e.id);
      for (let i = 0; i < k; i++) {
        const c = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
        c.setAttribute('r', isPriPipe ? '3.5' : '3.0');
        c.setAttribute('fill',
          bioState && bioState.exposedEdges.has(e.id) ? '#e9d5ff' :
          isPriPipe ? '#fde047' :
          alt.has(e.id) ? '#6ee7b7' : '#e0f7ff'
        );
        g.appendChild(c);
        parts.push({
          el: c,
          a: nm[f.dir[0]],
          b: nm[f.dir[1]],
          k: i / k,
          v: (3.2 + f.flow / 24) / Math.max(6, e.len)
        });
      }
    });
  }
}

(function loop(t) {
  for (let i = 0; i < parts.length; i++) {
    const p = parts[i];
    if (!p.a || !p.b) continue;
    const u = ((t / 1000) * p.v + p.k) % 1;
    p.el.setAttribute('cx', p.a.x + (p.b.x - p.a.x) * u);
    p.el.setAttribute('cy', p.a.y + (p.b.y - p.a.y) * u);
  }
  requestAnimationFrame(loop);
})(0);

function renderSpofPanel() {
  const list = [];
  if (A) {
    (A.bridges || []).forEach(eid => {
      const e = S.edges.find(x => x.id === eid);
      if (!e) return;
      const na = S.nodes.find(n => n.id === e.a);
      const nb = S.nodes.find(n => n.id === e.b);
      const imp = A.edgeImpact && A.edgeImpact[eid] ? A.edgeImpact[eid] : { cutNeighbourhoods: 0, cutNodes: 0, cutPop: 0 };
      list.push({
        kind: 'e',
        id: eid,
        title: `Bridge Pipe: ${na ? na.name : e.a} – ${nb ? nb.name : e.b}`,
        cutN: imp.cutNeighbourhoods,
        cutPop: imp.cutPop,
        msg: `If this pipe fails, ${imp.cutNeighbourhoods} neighbourhood${imp.cutNeighbourhoods === 1 ? '' : 's'} (${imp.cutPop.toLocaleString()} ppl) go dry`
      });
    });

    (A.articulationPoints || []).forEach(nid => {
      const n = S.nodes.find(x => x.id === nid);
      if (!n) return;
      const imp = A.nodeImpact && A.nodeImpact[nid] ? A.nodeImpact[nid] : { cutNeighbourhoods: 0, cutNodes: 0, cutPop: 0 };
      list.push({
        kind: 'n',
        id: nid,
        title: `Articulation Hub: ${n.name}`,
        cutN: imp.cutNeighbourhoods,
        cutPop: imp.cutPop,
        msg: `If this hub fails, ${imp.cutNeighbourhoods} neighbourhood${imp.cutNeighbourhoods === 1 ? '' : 's'} (${imp.cutPop.toLocaleString()} ppl) go dry`
      });
    });
  }

  list.sort((x, y) => y.cutN - x.cutN || y.cutPop - x.cutPop);
  $('spofCount').textContent = list.length ? `${list.length} found` : '0';

  $('spofList').innerHTML = list.length
    ? list.slice(0, 8).map(item => `
      <div class="spof-item" data-spof-k="${item.kind}" data-spof-id="${item.id}">
        <div>
          <b>${item.kind === 'e' ? '⚠' : '🔸'} ${esc(item.title)}</b>
          <small>${esc(item.msg)}</small>
        </div>
        <span class="pill bad">-${item.cutN}</span>
      </div>`).join('')
    : '<div class="sub">Zero single points of failure — every active area has redundant connectivity!</div>';

  $('spofList').querySelectorAll('[data-spof-k]').forEach(el => {
    el.onclick = () => {
      sel = { k: el.dataset.spofK, id: el.dataset.spofK === 'e' ? +el.dataset.spofId : el.dataset.spofId };
      beep(680, 'sine', 0.06);
      refresh();
    };
  });
}

function renderInspector() {
  const box = $('inspector');
  if (!sel || !S || !A) {
    box.innerHTML = '<div class="sub">Click any node or pipe on the map to inspect its telemetry, capacity, SPOF impact, and adjacency connections.</div>';
    return;
  }
  if (sel.k === 'e') {
    const e = S.edges.find(x => x.id === sel.id);
    if (!e) { sel = null; return renderInspector(); }
    const a = S.nodes.find(n => n.id === e.a);
    const b = S.nodes.find(n => n.id === e.b);
    const f = A.edges[e.id];
    const imp = A.edgeImpact ? A.edgeImpact[e.id] : null;
    const isBridge = A.bridges.includes(e.id);
    const pct = f ? Math.round(f.util * 100) : 0;

    let impactHtml = '';
    if (e.s !== 'ok') {
      impactHtml = `<div class="impact-box warn-box">Pipe is currently <b>${e.s.toUpperCase()}</b>. Click Restore or Auto-Heal.</div>`;
    } else if (imp && imp.cutNodes > 0) {
      impactHtml = `<div class="impact-box warn-box">⚠ <b>Tarjan Bridge (SPOF):</b> If this pipe fails, <b>${imp.cutNeighbourhoods} neighbourhood(s)</b> (${imp.cutPop.toLocaleString()} people) go dry!</div>`;
    } else {
      impactHtml = `<div class="impact-box ok-box">✔ <b>Redundant pipe:</b> ${isBridge ? 'Bridge' : 'Alternate route available (0 neighbourhoods go dry)'}.</div>`;
    }

    box.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center">
        <b>Pipe #${e.id}: ${esc(a ? a.name : e.a)} ↔ ${esc(b ? b.name : e.b)}</b>
        <span class="pill ${e.s === 'ok' ? '' : 'bad'}">${e.s.toUpperCase()}</span>
      </div>
      <div class="insp-grid">
        <div class="insp-row"><label>Live Flow / Cap</label><b>${f ? Math.round(f.flow) : 0} / ${e.cap} (${pct}%)</b></div>
        <div class="insp-row"><label>Pipe Length</label><b>${e.len} units</b></div>
      </div>
      <div class="insp-row" style="margin-top:8px">
        <label>Adjust Capacity (<span id="capOut">${e.cap}</span> units)</label>
        <input type="range" id="capSlider" min="20" max="350" step="5" value="${e.cap}">
      </div>
      ${impactHtml}
      <div style="display:flex;gap:5px;flex-wrap:wrap;margin-top:8px">
        <button class="sm" onclick="setE('leak','Leak detected')">💧 Leak</button>
        <button class="sm" onclick="setE('blocked','Pipe blocked')">⛔ Block</button>
        <button class="sm" onclick="setE('maint','Maintenance shutdown')">🔧 Maint</button>
        <button class="sm" onclick="setE('ok','Pipe restored')">✅ Restore</button>
      </div>`;

    const sl = $('capSlider');
    sl.oninput = ev => {
      e.cap = +ev.target.value;
      $('capOut').textContent = e.cap;
      refresh();
    };
    sl.onchange = ev => {
      e.cap = +ev.target.value;
      commit(`Updated pipe #${e.id} capacity to ${e.cap}`);
    };
    return;
  }

  const n = S.nodes.find(x => x.id === sel.id);
  if (!n) { sel = null; return renderInspector(); }
  const info = NT[n.t] || NT.N;
  const dead = A.affected.includes(n.id);
  const psi = A.pressure ? A.pressure[n.id] : 100;
  const hop = A.levels ? A.levels[n.id] : undefined;
  const sv = A.served[n.id];
  const pct = sv && sv.need ? Math.round((100 * sv.got) / sv.need) : 100;
  const adj = (A.adjList && A.adjList[n.id]) || [];
  const nImp = A.nodeImpact ? A.nodeImpact[n.id] : null;
  const isAP = A.articulationPoints && A.articulationPoints.includes(n.id);

  box.innerHTML = `
    <div style="display:flex;justify-content:space-between;align-items:center">
      <b>${nodeIcon(n)} ${esc(n.name)} <small class="sub">(${n.id})</small></b>
      <span class="pill ${dead ? 'bad' : ''}">${dead ? 'NO WATER' : (n.pri ? 'PRIORITY' : info.label)}</span>
    </div>
    <div class="insp-grid">
      <div class="insp-row">
        <label>Name</label>
        <input type="text" id="nodeNameInp" value="${esc(n.name)}">
      </div>
      ${n.t === 'N' ? `
      <div class="insp-row">
        <label>Population</label>
        <input type="number" id="nodePopInp" min="100" max="100000" step="100" value="${n.pop}">
      </div>` : `<div class="insp-row"><label>BFS Hop Depth</label><b>${hop !== undefined ? 'Level ' + hop : 'Unreachable'}</b></div>`}
    </div>
    <div class="insp-grid" style="margin-top:6px">
      <div class="insp-row"><label>Pressure</label><b>${psi} PSI</b></div>
      <div class="insp-row"><label>${n.t === 'N' ? 'Water Served' : 'BFS Depth'}</label><b>${n.t === 'N' ? pct + '%' : (hop !== undefined ? hop + ' hops' : 'Offline')}</b></div>
    </div>
    ${isAP && nImp ? `<div class="impact-box warn-box">🔸 <b>Articulation Point (SPOF):</b> If this node fails, <b>${nImp.cutNeighbourhoods} neighbourhood(s)</b> (${nImp.cutPop.toLocaleString()} ppl) go dry!</div>` : ''}
    <div style="margin-top:7px">
      <div class="sub">Adjacency Connections (${adj.length}):</div>
      <div class="adj-mini">
        ${adj.length ? adj.map(x => `<button class="sm pill ${x.s !== 'ok' ? 'bad' : ''}" data-jumpe="${x.edgeId}">${esc(x.to)} (${x.len})</button>`).join('') : '<span class="sub">Isolated node</span>'}
      </div>
    </div>`;

  $('nodeNameInp').onchange = ev => {
    const val = ev.target.value.trim();
    if (val) {
      n.name = val;
      commit(`Renamed ${n.id} to ${val}`);
    }
  };
  if ($('nodePopInp')) {
    $('nodePopInp').onchange = ev => {
      n.pop = Math.max(100, parseInt(ev.target.value, 10) || 1000);
      commit(`Updated ${n.name} population to ${n.pop.toLocaleString()}`);
    };
  }
  box.querySelectorAll('[data-jumpe]').forEach(btn => {
    btn.onclick = () => {
      sel = { k: 'e', id: +btn.dataset.jumpe };
      refresh();
    };
  });
}

function panels() {
  const sc = A.score;
  const col = sc > 75 ? '#34d399' : sc > 45 ? '#fbbf24' : '#f43f5e';
  const C = 2 * Math.PI * 50;
  $('gauge').innerHTML = `<svg viewBox="0 0 120 120">
    <circle cx="60" cy="60" r="50" fill="none" stroke="#1b2a47" stroke-width="10"/>
    <circle cx="60" cy="60" r="50" fill="none" stroke="${col}" stroke-width="10" stroke-linecap="round"
      stroke-dasharray="${(sc / 100) * C} ${C}" transform="rotate(-90 60 60)"
      style="filter:drop-shadow(0 0 6px ${col});transition:.5s"/>
    <text x="60" y="58" text-anchor="middle" fill="${col}" font-size="30" font-weight="700">${sc}</text>
    <text x="60" y="75" text-anchor="middle" fill="#8aa0c4" font-size="10">/ 100</text>
  </svg>`;

  const ch = $('chip');
  ch.textContent = sc > 75 ? 'STABLE' : sc > 45 ? 'DEGRADED' : 'CRITICAL';
  ch.className = 'chip ' + (sc > 75 ? 'ok' : sc > 45 ? 'warn' : 'crit');

  const down = S.edges.filter(e => e.s !== 'ok');
  const totalSpofs = (A.bridges ? A.bridges.length : 0) + (A.articulationPoints ? A.articulationPoints.length : 0);
  $('s1').textContent = `${A.reach.length} / ${S.nodes.length}`;
  $('s2').textContent = A.affected.length;
  $('s3').textContent = down.length;
  $('s4').textContent = A.rer.length;
  $('s5').textContent = totalSpofs;
  $('s6').textContent = A.metrics ? A.metrics.totalFlow : 0;

  $('short').textContent = A.short.toLocaleString();
  $('loss').innerHTML = `${S.edges.reduce((s, e) => s + (e.s === 'leak' ? 120 : e.s === 'burst' ? 300 : 0), 0)} <small>L/m</small>`;
  $('avgPsi').innerHTML = `${A.metrics ? A.metrics.avgPsi : 0} <small>PSI</small>`;
  $('demPct').textContent = `${A.metrics ? A.metrics.demandPct : 100}%`;

  const priPct = A.metrics ? A.metrics.priorityPct : 100;
  const pp = $('priPill');
  pp.textContent = `🏥🏫 Priority Served: ${priPct}%`;
  pp.className = 'pri-pill' + (priPct < 100 ? ' warn' : '');

  $('bAutoHeal').classList.toggle('pulsing', down.length > 0 && (A.rer.length > 0 || A.affected.length > 0));

  $('served').innerHTML = S.nodes
    .filter(n => n.t === 'N')
    .sort((a, b) => (b.pri ? 1 : 0) - (a.pri ? 1 : 0))
    .map(n => {
      const v = A.served[n.id];
      const p = v && v.need ? Math.round((100 * v.got) / v.need) : 100;
      const psi = A.pressure ? A.pressure[n.id] : 0;
      const barCol = p > 99 ? '#34d399' : p > 50 ? '#fbbf24' : '#f43f5e';
      return `<div class="sv">
        <span title="${esc(n.name)}">${n.pri ? (n.kind === 'school' ? '🏫 ' : '🏥 ') : ''}${esc(n.name)}</span>
        <i><b style="width:${p}%;background:${barCol}"></b></i>
        <em>${p}%</em>
        <em>${psi}p</em>
      </div>`;
    }).join('');

  $('routes').innerHTML = A.rer.length
    ? A.rer.slice().sort((a, b) => b.extra - a.extra).map(r => {
      const cands = (r.candidates || []).map(c => `
        <div class="cand-item ${c.rank === 1 ? 'best' : ''}" data-cand-edges="${c.path.join(',')}">
          <span><b>#${c.rank}</b> ${c.route.join('→')}</span>
          <span>$${c.cost} · len ${c.len} · ${c.hops}h</span>
        </div>`).join('');
      return `
        <div class="rt ${highlightRouteId === r.id ? 'active' : ''}" data-rt="${r.id}">
          <b>${esc(r.name)}</b>
          <small>Active: ${r.route.join(' → ')} · $${r.cost} · len ${r.len} · ${r.hops} hops</small>
          ${cands ? `<div class="cand-list">${cands}</div>` : ''}
        </div>`;
    }).join('')
    : '<div class="sub">No rerouting needed. Disrupt a redundant pipe and click <b>Auto-Heal</b> to rank alternatives by cost, length, and hops.</div>';

  $('routes').querySelectorAll('[data-rt]').forEach(el => {
    el.onmouseenter = () => {
      highlightRouteId = el.dataset.rt;
      highlightPathEdges = null;
      draw($('svg'), S, A, true);
    };
    el.onmouseleave = () => {
      highlightRouteId = null;
      highlightPathEdges = null;
      draw($('svg'), S, A, true);
    };
  });
  $('routes').querySelectorAll('[data-cand-edges]').forEach(el => {
    el.onmouseenter = ev => {
      ev.stopPropagation();
      highlightPathEdges = el.dataset.candEdges.split(',').map(Number).filter(Boolean);
      draw($('svg'), S, A, true);
    };
    el.onclick = ev => {
      ev.stopPropagation();
      highlightPathEdges = el.dataset.candEdges.split(',').map(Number).filter(Boolean);
      chime();
      draw($('svg'), S, A, true);
    };
  });

  const hos = S.nodes.find(n => n.pri && A.affected.includes(n.id));
  const ban = $('ban');
  ban.style.display = hos ? 'block' : 'none';
  ban.textContent = hos ? `🚨 PRIORITY ALERT: ${hos.name} (${hos.kind === 'school' ? 'School' : 'Hospital'}) has lost its water supply!` : '';

  const isEdge = sel && sel.k === 'e';
  ['bl', 'bb', 'bm', 'br'].forEach(id => { $(id).disabled = !isEdge; });
  $('bra').disabled = down.length === 0;
  $('bd').disabled = !sel;
  $('bp').disabled = !(sel && sel.k === 'n' && (S.nodes.find(n => n.id === sel.id) || {}).t === 'N');
  $('ba').classList.toggle('on', mode === 'add');
  $('bn').classList.toggle('on', mode === 'place');
  $('bBio').classList.toggle('on', mode === 'bio');
  $('bk').classList.toggle('on', crit);
  $('bv').classList.toggle('on', split);
  $('nodePicker').classList.toggle('show', mode === 'place');
  $('mp1').classList.toggle('place-mode', mode === 'place');
  $('bUndo').disabled = hi <= 0;
  $('bRedo').disabled = hi >= hist.length - 1;
  $('tlStep').textContent = `Step ${Math.max(0, hi)} / ${Math.max(0, hist.length - 1)}`;

  renderSpofPanel();
  renderInspector();
  if ($('graphModal').classList.contains('show')) renderGraphModal();
}

function renderGraphModal() {
  if (!S || !A) return;
  $('graphStats').textContent = `|V| = ${S.nodes.length} nodes · |E| = ${S.edges.length} pipes (${A.metrics.activeEdges} active) · ${A.bridges.length} Bridge(s) · ${(A.articulationPoints || []).length} Articulation Point(s) · Routing: ${algo.toUpperCase()}`;

  $('adjTable').innerHTML = S.nodes.map(n => {
    const list = (A.adjList && A.adjList[n.id]) || [];
    const items = list.map(e =>
      `<span class="pill ${e.s !== 'ok' ? 'bad' : ''}">${esc(e.to)} (len:${e.len}, $${e.cost}, cap:${e.cap}, ${e.s})</span>`
    ).join(' ');
    return `<div class="adj-item"><b>${esc(n.id)} · ${esc(n.name)}</b> [${n.t}] → ${items || '<span class="sub">none</span>'}</div>`;
  }).join('');

  const bfsText = (A.bfsOrder || []).map(x => `${x.id}(d=${x.depth})`).join(' → ');
  const dfsText = (A.dfsOrder || []).map(x => x.id).join(' → ');
  const bridgeText = A.bridges.map(id => {
    const e = S.edges.find(x => x.id === id);
    return e ? `#${e.id} (${e.a}–${e.b})` : `#${id}`;
  }).join(', ');
  const apText = (A.articulationPoints || []).join(', ');

  $('algoXray').innerHTML = `
    <div class="trace-box">
      <b>Tarjan Bridges (Critical Pipes)</b>
      <div class="sub" style="margin-top:4px">${bridgeText || 'None — all pipes have redundant bypass!'}</div>
    </div>
    <div class="trace-box">
      <b>Tarjan Articulation Points (Critical Hubs)</b>
      <div class="sub" style="margin-top:4px">${apText || 'None — no single hub disconnects the graph!'}</div>
    </div>
    <div class="trace-box">
      <b>BFS Traversal Order (from Reservoirs)</b>
      <div class="sub" style="margin-top:4px">${bfsText || 'No reachable nodes'}</div>
    </div>
    <div class="trace-box">
      <b>DFS Traversal Order (from Reservoirs)</b>
      <div class="sub" style="margin-top:4px">${dfsText || 'No reachable nodes'}</div>
    </div>`;
}

async function refresh() {
  A = await api('analyze', { net: S, opts: { algo, demandMult, supplyPct } });
  if (split) {
    const baseNet = { ...S, edges: S.edges.map(e => ({ ...e, s: 'ok' })) };
    B = await api('analyze', { net: baseNet, opts: { algo, demandMult, supplyPct } });
    $('mp2').style.display = '';
    draw($('svg2'), baseNet, B, false);
  } else {
    $('mp2').style.display = 'none';
  }
  $('maps').classList.toggle('split', split);
  draw($('svg'), S, A, true);
  panels();
}

async function commit(msg) {
  hist = hist.slice(0, hi + 1);
  const prev = A ? A.affected.length : 0;
  if (msg) log(msg);
  await refresh();
  hist.push(JSON.stringify(S));
  hi = hist.length - 1;
  $('tl').max = hi;
  $('tl').value = hi;
  $('sugs').innerHTML = '<div class="sub">Press “Suggest” to find high-impact redundant pipes.</div>';
  if (A.affected.length > prev) alarm();
  panels();
}

async function setE(s, msg) {
  if (!sel || sel.k !== 'e') return;
  const e = S.edges.find(x => x.id === sel.id);
  if (!e) return;
  e.s = s;
  if (s === 'ok') {
    chime();
  } else {
    beep(300, 'sawtooth', 0.25);
    const a = S.nodes.find(n => n.id === e.a);
    const b = S.nodes.find(n => n.id === e.b);
    if (a && b) triggerWave((a.x + b.x) / 2, (a.y + b.y) / 2, 'burst');
  }
  await commit(`${msg}: ${e.a} – ${e.b}`);
}
window.setE = setE;

const addE = (a, b, cap = 80) => {
  const A_ = S.nodes.find(n => n.id === a);
  const B_ = S.nodes.find(n => n.id === b);
  if (!A_ || !B_) return false;
  S.edges.push({ id: S.eid++, a, b, s: 'ok', cap, len: plen(A_, B_) });
  return true;
};

// One-Click Auto-Heal
$('bAutoHeal').onclick = async () => {
  if (busy) return;
  const res = await api('autoheal', { net: S, opts: { algo, demandMult, supplyPct } });
  healActive = true;
  if (!res.reroutedCount && !res.affectedCount) {
    $('healText').textContent = '🩹 Auto-Heal: Network is already healthy — no disrupted routes detected.';
    $('bBuildBypass').style.display = 'none';
    $('healBan').classList.add('show');
    chime();
    return;
  }

  S.nodes.filter(n => A.rer.some(r => r.id === n.id)).forEach(n => triggerWave(n.x, n.y, 'heal'));
  chime();
  healBypass = res.bypasses && res.bypasses[0] ? res.bypasses[0] : null;
  $('bBuildBypass').style.display = healBypass ? '' : 'none';
  $('healText').textContent = `🩹 Auto-Heal engaged: ${res.reroutedCount} route(s) rerouted & ranked by Cost ($), Length, and Hops` +
    (res.affectedCount ? ` · ${res.affectedCount} stranded area(s) need bypass` : '!');
  $('healBan').classList.add('show');
  log(`Auto-Heal ranked ${res.reroutedCount} alternative route(s)`);
  draw($('svg'), S, A, true);
  setTimeout(() => { healActive = false; }, 4500);
};

$('bClearHeal').onclick = () => {
  healActive = false;
  $('healBan').classList.remove('show');
  draw($('svg'), S, A, true);
};

$('bBuildBypass').onclick = async () => {
  if (!healBypass) return;
  addE(healBypass.a, healBypass.b, 85);
  const nA = S.nodes.find(n => n.id === healBypass.a);
  if (nA) triggerWave(nA.x, nA.y, 'heal');
  chime();
  $('healBan').classList.remove('show');
  await commit(`Auto-Heal built bypass: ${healBypass.an} ↔ ${healBypass.bn} (+${healBypass.gain} resilience)`);
  healBypass = null;
};

// Event Listeners
$('bl').onclick = () => setE('leak', 'Leak detected');
$('bb').onclick = () => setE('blocked', 'Pipe blocked');
$('bm').onclick = () => setE('maint', 'Maintenance shutdown');
$('br').onclick = () => setE('ok', 'Pipe restored');
$('bra').onclick = async () => {
  let count = 0;
  S.edges.forEach(e => { if (e.s !== 'ok') { e.s = 'ok'; count++; } });
  if (count) {
    surgeBadges = {};
    chime();
    await commit(`Restored all ${count} disrupted pipe(s)`);
  }
};

$('bd').onclick = async () => {
  if (!sel) return;
  if (sel.k === 'e') {
    S.edges = S.edges.filter(e => e.id !== sel.id);
    sel = null;
    await commit('Pipe removed from network');
  } else {
    if (sel.id === 'R' && S.nodes.filter(n => n.t === 'R').length <= 1) {
      return log('Cannot remove the only reservoir');
    }
    const target = S.nodes.find(n => n.id === sel.id);
    S.nodes = S.nodes.filter(n => n.id !== sel.id);
    S.edges = S.edges.filter(e => e.a !== sel.id && e.b !== sel.id);
    sel = null;
    await commit(`Removed ${target ? target.name : 'node'} from network`);
  }
};

$('bp').onclick = async () => {
  if (!sel || sel.k !== 'n') return;
  const n = S.nodes.find(x => x.id === sel.id);
  if (!n || n.t !== 'N') return;
  n.pri = !n.pri;
  if (n.pri && n.kind === 'normal') n.kind = 'hospital';
  await commit(`${n.name} ${n.pri ? 'marked as PRIORITY site' : 'removed from priority'}`);
};

$('ba').onclick = () => {
  mode = mode === 'add' ? null : 'add';
  pend = null;
  if (mode) log('Add Pipe mode: click source node, then target node');
  panels();
};

$('bn').onclick = () => {
  mode = mode === 'place' ? null : 'place';
  pend = null;
  if (mode) log('Place Node mode: select type and click anywhere on the map');
  panels();
};
$('bCancelPlace').onclick = () => { mode = null; panels(); };
document.querySelectorAll('.nt-btn').forEach(btn => {
  btn.onclick = () => {
    placeType = btn.dataset.nt;
    document.querySelectorAll('.nt-btn').forEach(b => b.classList.toggle('on', b === btn));
  };
});

$('bBio').onclick = () => {
  mode = mode === 'bio' ? null : 'bio';
  if (mode) log('Bio/Contamination mode: click any node to trace downstream exposure');
  panels();
};
$('bClearBio').onclick = () => {
  bioState = null;
  $('bioBan').classList.remove('show');
  draw($('svg'), S, A, true);
};
$('bQuarantine').onclick = async () => {
  if (!bioState || !bioState.quarantineEdges.length) return;
  let shut = 0;
  bioState.quarantineEdges.forEach(eid => {
    const e = S.edges.find(x => x.id === eid);
    if (e && e.s === 'ok') { e.s = 'blocked'; shut++; }
  });
  bioState = null;
  $('bioBan').classList.remove('show');
  if (shut) {
    alarm();
    await commit(`Quarantine complete: closed ${shut} downstream valve(s)`);
  }
};

$('bk').onclick = () => { crit = !crit; refresh(); };
$('bv').onclick = () => { split = !split; refresh(); };
$('bsnd').onclick = e => { snd = !snd; e.currentTarget.classList.toggle('on', snd); };

$('algoSel').onchange = async e => {
  algo = e.target.value;
  log(`Routing algorithm switched to ${algo.toUpperCase()}`);
  await refresh();
};

$('presetSel').onchange = async e => {
  bioState = null;
  traceState = null;
  surgeBadges = {};
  $('bioBan').classList.remove('show');
  $('healBan').classList.remove('show');
  S = await api('network?preset=' + encodeURIComponent(e.target.value));
  sel = null;
  hist = [];
  hi = -1;
  await commit(`Loaded preset: ${e.target.options[e.target.selectedIndex].text}`);
};

$('demandRange').oninput = async e => {
  demandMult = parseFloat(e.target.value);
  $('demandVal').textContent = `${demandMult.toFixed(1)}x`;
  await refresh();
};

$('supplyRange').oninput = async e => {
  supplyPct = parseInt(e.target.value, 10);
  $('supplyVal').textContent = `${supplyPct}%`;
  await refresh();
};

async function runTraversal(kind) {
  if (busy || !A) return;
  busy = true;
  const order = kind === 'bfs' ? A.bfsOrder : A.dfsOrder;
  traceState = { kind, visited: new Set(), edges: new Set(), depthMap: {} };
  log(`Tracing ${kind.toUpperCase()} water wave from reservoir(s)...`);
  for (let i = 0; i < order.length; i++) {
    const step = order[i];
    traceState.visited.add(step.id);
    traceState.depthMap[step.id] = i;
    if (step.edgeId) traceState.edges.add(step.edgeId);
    beep(360 + i * 28, 'sine', 0.08, 0.03);
    draw($('svg'), S, A, true);
    await sleep(230);
  }
  await sleep(1100);
  traceState = null;
  draw($('svg'), S, A, true);
  busy = false;
}
$('bBfs').onclick = () => runTraversal('bfs');
$('bDfs').onclick = () => runTraversal('dfs');

$('bc').onclick = async () => {
  if (busy) return;
  busy = true;
  surgeBadges = {};
  const r = await api('cascade', { net: S, opts: { algo, demandMult, supplyPct } });
  if (!r.steps.length) {
    log('Network absorbed the shock: no cascade. Disrupt a trunk pipe or raise demand first!');
  } else {
    for (const step of r.steps) {
      surgeBadges = {};
      (step.overloadedNeighbors || []).forEach(nb => {
        surgeBadges[nb.id] = `+${nb.surgePct}% ⚡`;
      });
      await refresh();
      await sleep(650);

      const e = S.edges.find(x => x.id === step.id);
      if (e) {
        e.s = 'burst';
        const na = S.nodes.find(n => n.id === e.a);
        const nb = S.nodes.find(n => n.id === e.b);
        if (na && nb) triggerWave((na.x + nb.x) / 2, (na.y + nb.y) / 2, 'burst');
      }
      alarm();
      log(`💥 Cascade burst: ${step.a}–${step.b} (${step.utilPct}% load, +${step.surgePct}% surge)`);
      await refresh();
      await sleep(950);
    }
    surgeBadges = {};
    await commit(`Cascade chain reaction finished: ${r.steps.length} burst(s)`);
  }
  busy = false;
};

$('bs').onclick = async () => {
  const r = await api('suggest', { net: S, opts: { algo, demandMult, supplyPct } });
  $('sugs').innerHTML = r.length
    ? r.map((s, i) => `
      <div class="sg">
        <span>${i + 1}. ${esc(s.an)} ↔ ${esc(s.bn)}<br><small class="sub">len ${s.len} · $${s.cost} · resilience +${s.gain}</small></span>
        <button data-b="${i}" class="sm hot">Build</button>
      </div>`).join('')
    : '<div class="sub">Network is already well connected. No higher-resilience single pipe found.</div>';

  $('sugs').querySelectorAll('button').forEach(b => {
    b.onclick = async () => {
      const s = r[+b.dataset.b];
      addE(s.a, s.b, 80);
      const na = S.nodes.find(n => n.id === s.a);
      if (na) triggerWave(na.x, na.y, 'heal');
      chime();
      await commit(`Built suggested pipe: ${s.an} ↔ ${s.bn} (+${s.gain} resilience)`);
    };
  });
};

// Hover Telemetry Tooltip
$('svg').onpointermove = e => {
  if (drag || !S || !A) {
    $('mapTip').classList.remove('show');
    return;
  }
  const nEl = e.target.closest('[data-n]');
  const eEl = e.target.closest('[data-e]');
  const tip = $('mapTip');
  if (!nEl && !eEl) {
    tip.classList.remove('show');
    return;
  }
  const rect = $('mp1').getBoundingClientRect();
  const lx = Math.min(rect.width - 260, Math.max(10, e.clientX - rect.left + 14));
  const ly = Math.min(rect.height - 90, Math.max(10, e.clientY - rect.top + 14));
  tip.style.left = lx + 'px';
  tip.style.top = ly + 'px';

  if (nEl) {
    const n = S.nodes.find(x => x.id === nEl.dataset.n);
    if (!n) return;
    const psi = A.pressure ? A.pressure[n.id] : 100;
    const imp = A.nodeImpact ? A.nodeImpact[n.id] : null;
    const isAP = A.articulationPoints && A.articulationPoints.includes(n.id);
    const dead = A.affected.includes(n.id);
    tip.innerHTML = `<b>${nodeIcon(n)} ${esc(n.name)}</b> ${n.pri ? '(Priority)' : ''}<br>` +
      `<span class="sub">${dead ? 'NO WATER' : `Pressure: ${psi} PSI`}${n.t === 'N' ? ` · Pop: ${n.pop.toLocaleString()}` : ''}</span>` +
      (isAP && imp ? `<span class="spof-warn">🔸 Articulation Point: If this hub fails, ${imp.cutNeighbourhoods} neighbourhood(s) go dry!</span>` : '');
    tip.classList.add('show');
    return;
  }

  if (eEl) {
    const edge = S.edges.find(x => x.id === +eEl.dataset.e);
    if (!edge) return;
    const f = A.edges[edge.id];
    const imp = A.edgeImpact ? A.edgeImpact[edge.id] : null;
    const isBridge = A.bridges.includes(edge.id);
    tip.innerHTML = `<b>Pipe #${edge.id} (${edge.a} ↔ ${edge.b})</b> · ${edge.s.toUpperCase()}<br>` +
      `<span class="sub">Flow: ${f ? Math.round(f.flow) : 0}/${edge.cap} (${f ? Math.round(f.util * 100) : 0}%) · len ${edge.len}</span>` +
      (isBridge && imp && imp.cutNeighbourhoods > 0
        ? `<span class="spof-warn">⚠ Tarjan Bridge: If this pipe fails, ${imp.cutNeighbourhoods} neighbourhood(s) (${imp.cutPop.toLocaleString()} ppl) go dry!</span>`
        : '');
    tip.classList.add('show');
  }
};
$('svg').onpointerleave = () => $('mapTip').classList.remove('show');

// SVG coordinate helper & drag-and-drop
function svgCoords(evt) {
  const svg = $('svg');
  const rect = svg.getBoundingClientRect();
  return {
    x: Math.max(28, Math.min(852, Math.round(((evt.clientX - rect.left) / rect.width) * 880))),
    y: Math.max(28, Math.min(512, Math.round(((evt.clientY - rect.top) / rect.height) * 540)))
  };
}

$('svg').onpointerdown = e => {
  if (mode) return;
  const nd = e.target.closest('[data-n]');
  if (!nd) return;
  const node = S.nodes.find(n => n.id === nd.dataset.n);
  if (!node) return;
  const pt = svgCoords(e);
  drag = { id: node.id, startX: pt.x, startY: pt.y, origX: node.x, origY: node.y, moved: false };
};

window.onpointermove = e => {
  if (!drag) return;
  const pt = svgCoords(e);
  const dx = pt.x - drag.startX;
  const dy = pt.y - drag.startY;
  if (Math.hypot(dx, dy) > 4) drag.moved = true;
  if (!drag.moved) return;
  const node = S.nodes.find(n => n.id === drag.id);
  if (!node) return;
  node.x = Math.max(28, Math.min(852, drag.origX + dx));
  node.y = Math.max(28, Math.min(512, drag.origY + dy));
  S.edges.forEach(edge => {
    if (edge.a === node.id || edge.b === node.id) {
      const a = S.nodes.find(n => n.id === edge.a);
      const b = S.nodes.find(n => n.id === edge.b);
      if (a && b) edge.len = plen(a, b);
    }
  });
  draw($('svg'), S, A, true);
};

window.onpointerup = async () => {
  if (!drag) return;
  const wasMoved = drag.moved;
  const id = drag.id;
  drag = null;
  if (wasMoved) {
    const node = S.nodes.find(n => n.id === id);
    await commit(`Moved ${node ? node.name : id}`);
  }
};

$('svg').onclick = async e => {
  const nEl = e.target.closest('[data-n]');
  const pEl = e.target.closest('[data-e]');

  if (mode === 'place') {
    const pt = svgCoords(e);
    const isHosp = placeType === 'H';
    const isSchool = placeType === 'S';
    const actualType = (isHosp || isSchool) ? 'N' : placeType;
    const num = S.nid++;
    const id = actualType + num;
    const names = { R: 'Reservoir', T: 'Treatment', K: 'Tank', N: isHosp ? 'Hospital' : isSchool ? 'School' : 'Area' };
    const newNode = {
      id,
      t: actualType,
      x: pt.x,
      y: pt.y,
      name: `${names[actualType]} ${num}`,
      pop: actualType === 'N' ? (isHosp ? 3400 : isSchool ? 2800 : 4200) : 0,
      pri: isHosp || isSchool,
      kind: isHosp ? 'hospital' : isSchool ? 'school' : 'normal'
    };
    const nearest = S.nodes.slice().sort((a, b) => Math.hypot(a.x - pt.x, a.y - pt.y) - Math.hypot(b.x - pt.x, b.y - pt.y))[0];
    S.nodes.push(newNode);
    if (nearest) addE(nearest.id, id, actualType === 'R' || actualType === 'T' ? 180 : 90);
    mode = null;
    sel = { k: 'n', id };
    triggerWave(pt.x, pt.y, 'heal');
    chime();
    return commit(`Placed ${newNode.name}${nearest ? ' connected to ' + nearest.name : ''}`);
  }

  if (mode === 'add' && nEl) {
    const nid = nEl.dataset.n;
    if (!pend) {
      pend = nid;
      beep(660, 'sine', 0.06);
      return refresh();
    }
    if (pend !== nid) {
      addE(pend, nid, 85);
      const from = pend;
      pend = null;
      mode = null;
      chime();
      return commit(`Pipe added: ${from} – ${nid}`);
    }
    return refresh();
  }

  if (mode === 'bio' && nEl) {
    const sourceId = nEl.dataset.n;
    const res = await api('contaminate', { net: S, opts: { algo, demandMult, supplyPct }, sourceId });
    bioState = {
      sourceId,
      exposedNodes: new Set(res.exposedNodes),
      exposedEdges: new Set(res.exposedEdges),
      quarantineEdges: res.quarantineEdges
    };
    mode = null;
    const srcNode = S.nodes.find(n => n.id === sourceId);
    $('bioText').textContent = `☣️ Contamination at ${srcNode ? srcNode.name : sourceId}: ${res.exposedNodes.length} node(s) exposed (${res.exposedPop.toLocaleString()} people).`;
    $('bioBan').classList.add('show');
    alarm();
    log(`Bio trace from ${srcNode ? srcNode.name : sourceId}: ${res.exposedNodes.length} exposed`);
    return refresh();
  }

  sel = nEl ? { k: 'n', id: nEl.dataset.n } : pEl ? { k: 'e', id: +pEl.dataset.e } : null;
  beep(600, 'sine', 0.05);
  refresh();
};

// Time Travel & Undo / Redo / Export / Import
async function jumpTo(idx) {
  if (idx < 0 || idx >= hist.length) return;
  hi = idx;
  S = JSON.parse(hist[hi]);
  sel = null;
  $('tl').value = hi;
  await refresh();
}
$('tl').oninput = e => jumpTo(+e.target.value);
$('bUndo').onclick = () => jumpTo(hi - 1);
$('bRedo').onclick = () => jumpTo(hi + 1);

$('bExport').onclick = () => {
  const blob = new Blob([JSON.stringify(S, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'water-network.json';
  a.click();
  log('Exported network JSON');
};
$('bImport').onclick = () => $('importFile').click();
$('importFile').onchange = async e => {
  const file = e.target.files[0];
  if (!file) return;
  try {
    const parsed = JSON.parse(await file.text());
    if (!Array.isArray(parsed.nodes) || !Array.isArray(parsed.edges)) throw new Error('Invalid format');
    S = parsed;
    sel = null;
    await commit(`Imported network: ${file.name}`);
  } catch (err) {
    log('Import failed: ' + err.message);
  }
  e.target.value = '';
};

$('bReport').onclick = () => {
  const lines = [
    'EVERY DROP MATTERS — NETWORK INCIDENT REPORT',
    `Generated: ${new Date().toLocaleString()}`,
    `Resilience Score: ${A.score}/100 | Avg Pressure: ${A.metrics.avgPsi} PSI | Priority Served: ${A.metrics.priorityPct}%`,
    `Connected: ${A.reach.length}/${S.nodes.length} | Affected Areas: ${A.affected.length} | People Short: ${A.short}`,
    `Critical Bridges: ${A.bridges.length} | Articulation Points: ${(A.articulationPoints || []).length}`,
    '',
    'AFFECTED AREAS:',
    ...(A.affected.length ? A.affected.map(id => `- ${(S.nodes.find(n => n.id === id) || {}).name || id}`) : ['- None']),
    '',
    'AUTO-HEAL RANKED ALTERNATIVES:',
    ...(A.rer.length ? A.rer.map(r => `- ${r.name}: ${r.route.join(' -> ')} ($${r.cost}, len ${r.len}, ${r.hops} hops)`) : ['- None'])
  ];
  const blob = new Blob([lines.join('\n')], { type: 'text/plain' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'water-incident-report.txt';
  a.click();
  log('Downloaded incident report');
};

$('bGraph').onclick = () => {
  $('graphModal').classList.add('show');
  renderGraphModal();
};
$('bCloseGraph').onclick = () => $('graphModal').classList.remove('show');
$('graphModal').onclick = e => {
  if (e.target === $('graphModal')) $('graphModal').classList.remove('show');
};

// Keyboard shortcuts
window.onkeydown = e => {
  if (['INPUT', 'SELECT', 'TEXTAREA'].includes(document.activeElement.tagName)) return;
  if (e.key === '1') setE('leak', 'Leak detected');
  else if (e.key === '2') setE('blocked', 'Pipe blocked');
  else if (e.key === '3') setE('maint', 'Maintenance shutdown');
  else if (e.key === '4') setE('ok', 'Pipe restored');
  else if (e.key === 'Delete' || e.key === 'Backspace') $('bd').click();
  else if (e.key === 'Escape') {
    mode = null;
    pend = null;
    $('graphModal').classList.remove('show');
    panels();
  }
};

// Demo Walkthrough
$('bdemo').onclick = async () => {
  if (busy) return;
  busy = true;
  if ($('presetSel').value !== 'default') {
    $('presetSel').value = 'default';
    S = await api('network?preset=default');
    await commit('Reset to Default City for Demo');
  }
  const st = async (a, b, s, m) => {
    const e = S.edges.find(x => (x.a === a && x.b === b) || (x.a === b && x.b === a));
    if (!e) return;
    sel = { k: 'e', id: e.id };
    await refresh();
    await sleep(750);
    e.s = s;
    if (s !== 'ok') {
      const na = S.nodes.find(n => n.id === e.a);
      const nb = S.nodes.find(n => n.id === e.b);
      if (na && nb) triggerWave((na.x + nb.x) / 2, (na.y + nb.y) / 2, 'burst');
    }
    s === 'ok' ? chime() : alarm();
    await commit(m);
    await sleep(1300);
  };

  log('▶ Demo started');
  await st('K2', 'N3', 'leak', 'Leak at Tank 2 → Green Park');
  await $('bAutoHeal').onclick();
  await sleep(1500);
  await st('K3', 'N4', 'blocked', 'Blockage at Tank 3 → Riverside');
  const r = await api('suggest', { net: S, opts: { algo, demandMult, supplyPct } });
  if (r[0]) {
    addE(r[0].a, r[0].b, 80);
    chime();
    await commit(`AI built redundant pipe: ${r[0].an} ↔ ${r[0].bn}`);
    await sleep(1500);
  }
  for (const [a, b] of [['K2', 'N3'], ['K3', 'N4']]) {
    await st(a, b, 'ok', `Pipe restored: ${a} – ${b}`);
  }
  $('healBan').classList.remove('show');
  sel = null;
  await refresh();
  log('Demo complete ✔');
  busy = false;
};

// Boot
(async () => {
  S = await api('network?preset=default');
  await commit('System online. Hospitals & Schools protected. Tarjan SPOF Finder active.');
})();
