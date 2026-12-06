// Every Drop Matters – Smart Water Distribution Network · BACKEND (zero dependencies)
// Graph engine: adjacency list, BFS/DFS traversal, Dijkstra/BFS/Widest routing, ranked Auto-Heal,
// Tarjan bridges & articulation points (SPOF), Edmonds-Karp priority max-flow with supply cap,
// hydraulic pressure estimation, failure cascade pressure surge, contamination trace & suggestions.
const http = require('http');
const fs = require('fs');
const path = require('path');

const PORT = process.env.PORT || 3000;
const WEB = path.join(__dirname, '..', 'frontend');
const plen = (a, b) => Math.max(1, Math.round(Math.hypot(a.x - b.x, a.y - b.y) / 10));
const pipeCost = e => Math.round(e.len * (120 / Math.max(25, e.cap)) * 10);

function makeNet(nodeSpecs, edgeSpecs) {
  const nodes = nodeSpecs.map(([id, t, x, y, name, pop, pri, kind]) => ({
    id,
    t,
    x,
    y,
    name,
    pop: pop || 0,
    pri: !!pri,
    kind: kind || (pri ? 'hospital' : 'normal')
  }));
  const by = Object.fromEntries(nodes.map(n => [n.id, n]));
  const edges = edgeSpecs.map(([a, b, cap], i) => ({
    id: i + 1,
    a,
    b,
    s: 'ok',
    cap,
    len: plen(by[a], by[b])
  }));
  const maxN = nodes.reduce((m, n) => {
    const k = parseInt(n.id.replace(/\D/g, ''), 10);
    return Number.isFinite(k) ? Math.max(m, k) : m;
  }, 0);
  return { nodes, edges, nid: maxN + 1, eid: edges.length + 1 };
}

function getPreset(name = 'default') {
  if (name === 'grid') {
    return makeNet(
      [
        ['R1', 'R', 70, 270, 'West Reservoir', 0, false],
        ['T1', 'T', 210, 140, 'North Plant', 0, false],
        ['T2', 'T', 210, 400, 'South Plant', 0, false],
        ['K1', 'K', 380, 100, 'North Tank', 0, false],
        ['K2', 'K', 380, 270, 'Central Tank', 0, false],
        ['K3', 'K', 380, 440, 'South Tank', 0, false],
        ['N1', 'N', 580, 80, 'Metro Hospital', 4800, true, 'hospital'],
        ['N2', 'N', 580, 210, 'Civic Center', 7200, false],
        ['N3', 'N', 580, 340, 'Oak District', 6400, false],
        ['N4', 'N', 580, 460, 'South Gate', 5300, false],
        ['N5', 'N', 780, 130, 'State School', 4100, true, 'school'],
        ['N6', 'N', 780, 270, 'Market Square', 8100, false],
        ['N7', 'N', 780, 410, 'Port Authority', 4500, false]
      ],
      [
        ['R1', 'T1', 260], ['R1', 'T2', 260], ['T1', 'T2', 110],
        ['T1', 'K1', 150], ['T1', 'K2', 140], ['T2', 'K2', 140], ['T2', 'K3', 150],
        ['K1', 'K2', 90], ['K2', 'K3', 90],
        ['K1', 'N1', 80], ['K1', 'N2', 80], ['K2', 'N2', 90], ['K2', 'N3', 90],
        ['K3', 'N3', 80], ['K3', 'N4', 80],
        ['N1', 'N2', 60], ['N2', 'N3', 60], ['N3', 'N4', 60],
        ['N1', 'N5', 75], ['N2', 'N6', 85], ['N3', 'N6', 75], ['N4', 'N7', 70],
        ['N5', 'N6', 55], ['N6', 'N7', 55]
      ]
    );
  }
  if (name === 'valley') {
    return makeNet(
      [
        ['R1', 'R', 70, 270, 'Glacier Dam', 0, false],
        ['T1', 'T', 220, 270, 'Valley Treatment', 0, false],
        ['K1', 'K', 380, 130, 'Ridge Tank', 0, false],
        ['K2', 'K', 380, 410, 'Creek Tank', 0, false],
        ['N1', 'N', 560, 80, 'Hilltop Clinic', 3100, true, 'hospital'],
        ['N2', 'N', 560, 210, 'Pine Village', 4800, false],
        ['N3', 'N', 560, 340, 'River Bend', 6200, false],
        ['N4', 'N', 560, 470, 'Valley School', 3600, true, 'school'],
        ['N5', 'N', 780, 140, 'Summit Camp', 2900, false],
        ['N6', 'N', 780, 410, 'Delta Port', 6900, false]
      ],
      [
        ['R1', 'T1', 340], ['T1', 'K1', 170], ['T1', 'K2', 190],
        ['K1', 'N1', 60], ['K1', 'N2', 80], ['K2', 'N3', 90], ['K2', 'N4', 80],
        ['N2', 'N5', 50], ['N3', 'N6', 90]
      ]
    );
  }
  if (name === 'dual') {
    return makeNet(
      [
        ['R1', 'R', 70, 120, 'North Reservoir', 0, false],
        ['R2', 'R', 70, 420, 'South Reservoir', 0, false],
        ['T1', 'T', 230, 120, 'North Plant', 0, false],
        ['T2', 'T', 230, 420, 'South Plant', 0, false],
        ['K1', 'K', 410, 140, 'Upper Tank', 0, false],
        ['K2', 'K', 410, 270, 'Midway Booster', 0, false],
        ['K3', 'K', 410, 400, 'Lower Tank', 0, false],
        ['N1', 'N', 610, 80, 'General Hospital', 5200, true, 'hospital'],
        ['N2', 'N', 610, 210, 'Midtown', 8600, false],
        ['N3', 'N', 610, 340, 'Riverside', 7100, false],
        ['N4', 'N', 610, 460, 'Tech High School', 4400, true, 'school'],
        ['N5', 'N', 800, 170, 'Tech Campus', 5500, false],
        ['N6', 'N', 800, 360, 'East Harbour', 4900, false]
      ],
      [
        ['R1', 'T1', 220], ['R2', 'T2', 220],
        ['T1', 'K1', 160], ['T1', 'K2', 110], ['T2', 'K2', 110], ['T2', 'K3', 160],
        ['K1', 'N1', 80], ['K1', 'N2', 85], ['K2', 'N2', 75], ['K2', 'N3', 75],
        ['K3', 'N3', 80], ['K3', 'N4', 90],
        ['N1', 'N5', 65], ['N2', 'N5', 65], ['N3', 'N6', 65], ['N4', 'N6', 60]
      ]
    );
  }
  return makeNet(
    [
      ['R', 'R', 70, 270, 'Reservoir', 0, false],
      ['T1', 'T', 230, 140, 'Treatment A', 0, false],
      ['T2', 'T', 230, 400, 'Treatment B', 0, false],
      ['K1', 'K', 400, 90, 'Tank 1', 0, false],
      ['K2', 'K', 400, 270, 'Tank 2', 0, false],
      ['K3', 'K', 400, 450, 'Tank 3', 0, false],
      ['N1', 'N', 610, 50, 'City Hospital', 4200, true, 'hospital'],
      ['N2', 'N', 610, 180, 'Old Town', 8500, false],
      ['N3', 'N', 620, 300, 'Green Park', 6200, false],
      ['N4', 'N', 610, 420, 'Riverside', 7400, false],
      ['N5', 'N', 810, 130, 'Tech Hub', 5100, false],
      ['N6', 'N', 810, 440, 'Harbour', 3900, false],
      ['N7', 'N', 810, 300, 'Sunrise School', 3800, true, 'school']
    ],
    [
      ['R', 'T1', 230], ['R', 'T2', 230], ['T1', 'K1', 130], ['T1', 'K2', 140],
      ['T2', 'K2', 140], ['T2', 'K3', 130], ['K1', 'N1', 60], ['K1', 'N2', 80],
      ['K2', 'N2', 70], ['K2', 'N3', 80], ['K3', 'N4', 90], ['N3', 'N4', 40],
      ['N2', 'N5', 60], ['N3', 'N7', 60], ['N4', 'N6', 50]
    ]
  );
}

function buildAdj(nodes, es) {
  const adj = {};
  nodes.forEach(n => { adj[n.id] = []; });
  es.forEach(e => {
    if (!adj[e.a] || !adj[e.b]) return;
    const cost = pipeCost(e);
    adj[e.a].push({ to: e.b, len: e.len, cap: e.cap, cost, id: e.id });
    adj[e.b].push({ to: e.a, len: e.len, cap: e.cap, cost, id: e.id });
  });
  return adj;
}

function getSources(nodes) {
  return nodes.filter(n => n.t === 'R').map(n => n.id);
}

function traverseGraph(nodes, adj) {
  const sources = getSources(nodes);
  const levels = {};
  const bfsOrder = [];
  const q = [];
  sources.forEach(s => {
    levels[s] = 0;
    bfsOrder.push({ id: s, parent: null, edgeId: null, depth: 0 });
    q.push(s);
  });
  while (q.length) {
    const u = q.shift();
    for (const edge of adj[u] || []) {
      if (levels[edge.to] === undefined) {
        levels[edge.to] = levels[u] + 1;
        bfsOrder.push({ id: edge.to, parent: u, edgeId: edge.id, depth: levels[edge.to] });
        q.push(edge.to);
      }
    }
  }

  const seen = new Set();
  const dfsOrder = [];
  function dfs(u, parent, edgeId, depth) {
    seen.add(u);
    dfsOrder.push({ id: u, parent, edgeId, depth });
    for (const edge of adj[u] || []) {
      if (!seen.has(edge.to)) dfs(edge.to, u, edge.id, depth + 1);
    }
  }
  sources.forEach(s => {
    if (!seen.has(s)) dfs(s, null, null, 0);
  });

  return { levels, bfsOrder, dfsOrder };
}

function routeSearch(nodes, es, algo = 'dijkstra') {
  const adj = buildAdj(nodes, es);
  const sources = getSources(nodes);
  const d = {};
  const c = {};
  const p = {};
  const hops = {};
  const bottle = {};
  const done = {};

  sources.forEach(s => {
    d[s] = 0;
    c[s] = 0;
    hops[s] = 0;
    bottle[s] = 1e9;
  });

  if (algo === 'widest') {
    for (;;) {
      let u = null;
      for (const k in bottle) {
        if (!done[k] && (u === null || bottle[k] > bottle[u] || (bottle[k] === bottle[u] && d[k] < d[u]))) u = k;
      }
      if (u === null) break;
      done[u] = 1;
      for (const e of adj[u] || []) {
        const nb = Math.min(bottle[u], e.cap);
        const nd = d[u] + e.len;
        if (bottle[e.to] === undefined || nb > bottle[e.to] || (nb === bottle[e.to] && nd < d[e.to])) {
          bottle[e.to] = nb;
          d[e.to] = nd;
          c[e.to] = c[u] + e.cost;
          hops[e.to] = hops[u] + 1;
          p[e.to] = [u, e.id];
        }
      }
    }
    return { d, c, hops, bottle, p, adj };
  }

  for (;;) {
    let u = null;
    for (const k in d) {
      if (!done[k]) {
        if (u === null) u = k;
        else if (algo === 'bfs') {
          if (hops[k] < hops[u] || (hops[k] === hops[u] && d[k] < d[u])) u = k;
        } else if (algo === 'cost') {
          if (c[k] < c[u] || (c[k] === c[u] && d[k] < d[u])) u = k;
        } else if (d[k] < d[u]) {
          u = k;
        }
      }
    }
    if (u === null) break;
    done[u] = 1;
    for (const e of adj[u] || []) {
      const nd = d[u] + e.len;
      const nc = c[u] + e.cost;
      const nh = hops[u] + 1;
      const better = d[e.to] === undefined || (
        algo === 'bfs' ? (nh < hops[e.to] || (nh === hops[e.to] && nd < d[e.to])) :
        algo === 'cost' ? (nc < c[e.to] || (nc === c[e.to] && nd < d[e.to])) :
        nd < d[e.to]
      );
      if (better) {
        d[e.to] = nd;
        c[e.to] = nc;
        hops[e.to] = nh;
        p[e.to] = [u, e.id];
      }
    }
  }
  return { d, c, hops, p, adj };
}

// Compute up to K ranked alternative paths from Reservoirs to targetId by excluding edges of prior paths
function findRankedPaths(nodes, es, targetId, k = 3) {
  const results = [];
  const seenKeys = new Set();
  const tryModes = ['dijkstra', 'bfs', 'cost', 'widest'];

  const extractPath = (g, id) => {
    if (g.d[id] === undefined) return null;
    const ed = [];
    const rt = [id];
    let cur = id;
    const guard = new Set();
    while (g.p[cur] && !guard.has(cur)) {
      guard.add(cur);
      ed.unshift(g.p[cur][1]);
      cur = g.p[cur][0];
      rt.unshift(cur);
    }
    const edgesUsed = ed.map(eid => es.find(x => x.id === eid)).filter(Boolean);
    const len = edgesUsed.reduce((s, x) => s + x.len, 0);
    const cost = edgesUsed.reduce((s, x) => s + pipeCost(x), 0);
    const minCap = edgesUsed.length ? Math.min(...edgesUsed.map(x => x.cap)) : 0;
    return { route: rt, path: ed, hops: ed.length, len, cost, minCap };
  };

  for (const mode of tryModes) {
    const g = routeSearch(nodes, es, mode);
    const p = extractPath(g, targetId);
    if (p && !seenKeys.has(p.path.join(','))) {
      seenKeys.add(p.path.join(','));
      results.push(p);
    }
  }

  // Also test removing each edge on the primary path to discover distinct backup routes
  if (results.length > 0) {
    const primaryEdges = results[0].path.slice();
    for (const skipId of primaryEdges) {
      if (results.length >= 6) break;
      const subEs = es.filter(e => e.id !== skipId);
      for (const mode of ['dijkstra', 'bfs']) {
        const g = routeSearch(nodes, subEs, mode);
        const p = extractPath(g, targetId);
        if (p && !seenKeys.has(p.path.join(','))) {
          seenKeys.add(p.path.join(','));
          results.push(p);
        }
      }
    }
  }

  results.sort((a, b) => a.cost - b.cost || a.len - b.len || a.hops - b.hops);
  return results.slice(0, k).map((r, idx) => ({
    rank: idx + 1,
    label: idx === 0 ? 'Optimal (Cost & Len)' : idx === 1 ? 'Secondary Backup' : 'Tertiary Detour',
    ...r
  }));
}

// Tarjan's algorithm: detect BOTH bridges AND articulation points (single points of failure)
function findCriticalSPOFs(nodes, adj) {
  const sources = getSources(nodes);
  if (!sources.length) return { bridges: new Set(), articulationPoints: new Set() };

  const vAdj = {};
  Object.keys(adj).forEach(k => { vAdj[k] = adj[k].slice(); });
  vAdj['*'] = [];
  sources.forEach((s, idx) => {
    const eid = -10000 - idx;
    vAdj['*'].push({ to: s, id: eid });
    vAdj[s].push({ to: '*', id: eid });
  });

  const ti = {};
  const lo = {};
  const br = new Set();
  const ap = new Set();
  let t = 0;

  (function dfs(u, pe) {
    ti[u] = lo[u] = t++;
    let children = 0;
    for (const edge of vAdj[u] || []) {
      if (edge.id === pe) continue;
      if (ti[edge.to] !== undefined) {
        lo[u] = Math.min(lo[u], ti[edge.to]);
      } else {
        children++;
        dfs(edge.to, edge.id);
        lo[u] = Math.min(lo[u], lo[edge.to]);
        if (lo[edge.to] > ti[u] && edge.id > 0) br.add(edge.id);
        if (u !== '*' && lo[edge.to] >= ti[u]) ap.add(u);
      }
    }
    if (u === '*' && children > 1) {
      // Virtual super-source is ignored as a real node
    }
  })('*', -1);

  return { bridges: br, articulationPoints: ap };
}

// Edmonds-Karp max-flow with PRIORITY (Hospitals & Schools first) and optional supply cap
function maxflow(nodes, es, demandMult = 1.0, supplyPct = 100) {
  const sources = getSources(nodes);
  const ix = {};
  nodes.forEach((n, i) => { ix[n.id] = i; });
  const N = nodes.length;
  const S = N;
  const T = N + 1;
  const c = Array.from({ length: N + 2 }, () => Array(N + 2).fill(0));
  const pairCap = {};

  const need = {};
  let totalDemand = 0;
  nodes.filter(n => n.t === 'N').forEach(n => {
    const v = Math.max(1, Math.round((n.pop / 100) * demandMult));
    need[n.id] = v;
    totalDemand += v;
  });

  const maxSupply = supplyPct >= 100
    ? 1e9
    : Math.max(1, Math.round((totalDemand * supplyPct) / 100));
  const perSourceCap = sources.length
    ? Math.max(1, Math.floor(maxSupply / sources.length))
    : 0;

  sources.forEach((s, idx) => {
    const extra = idx === 0 && supplyPct < 100 ? maxSupply - perSourceCap * sources.length : 0;
    c[S][ix[s]] = supplyPct >= 100 ? 1e9 : perSourceCap + extra;
  });

  es.forEach(e => {
    const u = ix[e.a];
    const v = ix[e.b];
    if (u === undefined || v === undefined) return;
    c[u][v] += e.cap;
    c[v][u] += e.cap;
    const key = u < v ? `${u}:${v}` : `${v}:${u}`;
    pairCap[key] = (pairCap[key] || 0) + e.cap;
  });
  const o = c.map(r => r.slice());

  const aug = () => {
    for (;;) {
      const p = Array(N + 2).fill(-1);
      p[S] = S;
      const q = [S];
      while (q.length && p[T] < 0) {
        const u = q.shift();
        for (let v = 0; v <= T; v++) {
          if (p[v] < 0 && c[u][v] > 0) {
            p[v] = u;
            q.push(v);
          }
        }
      }
      if (p[T] < 0) return;
      let b = 1e9;
      for (let v = T; v !== S; v = p[v]) b = Math.min(b, c[p[v]][v]);
      for (let v = T; v !== S; v = p[v]) {
        c[p[v]][v] -= b;
        c[v][p[v]] += b;
      }
    }
  };

  // Serve PRIORITY nodes (Hospitals & Schools) first, then normal neighbourhoods
  [true, false].forEach(pri => {
    nodes.filter(n => n.t === 'N' && !!n.pri === pri).forEach(n => {
      c[ix[n.id]][T] = need[n.id];
    });
    aug();
  });

  const served = {};
  for (const id in need) {
    served[id] = { need: need[id], got: need[id] - c[ix[id]][T] };
  }

  const flowOf = e => {
    const u = ix[e.a];
    const v = ix[e.b];
    if (u === undefined || v === undefined) return 0;
    const key = u < v ? `${u}:${v}` : `${v}:${u}`;
    const totalCap = pairCap[key] || 1;
    const netUV = o[u][v] - c[u][v];
    return (netUV * e.cap) / totalCap;
  };

  return { served, flowOf };
}

function parseNetAndOpts(payload) {
  if (payload && payload.net) return { net: payload.net, opts: payload.opts || {} };
  return {
    net: payload,
    opts: {
      algo: (payload && payload.algo) || 'dijkstra',
      demandMult: payload && payload.demandMult !== undefined ? Number(payload.demandMult) : 1.0,
      supplyPct: payload && payload.supplyPct !== undefined ? Number(payload.supplyPct) : 100
    }
  };
}

function analyze(payload, extra = []) {
  const { net, opts } = parseNetAndOpts(payload);
  const algo = opts.algo || 'dijkstra';
  const demandMult = Number.isFinite(opts.demandMult) && opts.demandMult > 0 ? opts.demandMult : 1.0;
  const supplyPct = Number.isFinite(opts.supplyPct) && opts.supplyPct > 0 ? Math.min(100, opts.supplyPct) : 100;

  const nodes = net.nodes || [];
  const edges = net.edges || [];
  const es = edges.filter(e => e.s === 'ok').concat(extra);
  const g = routeSearch(nodes, es, algo);
  const trav = traverseGraph(nodes, g.adj);
  const spof = findCriticalSPOFs(nodes, g.adj);
  const br = spof.bridges;
  const all = routeSearch(nodes, edges.concat(extra), algo);
  const bad = new Set(edges.filter(e => e.s !== 'ok').map(e => e.id));

  const affected = nodes.filter(n => n.t !== 'R' && g.d[n.id] === undefined).map(n => n.id);
  const walk = (p, id) => {
    const ed = [];
    const rt = [id];
    let cur = id;
    const guard = new Set();
    while (p[cur] && !guard.has(cur)) {
      guard.add(cur);
      ed.push(p[cur][1]);
      cur = p[cur][0];
      rt.unshift(cur);
    }
    return { ed, rt };
  };

  const rer = [];
  nodes.forEach(n => {
    if (n.t === 'R' || g.d[n.id] === undefined) return;
    if (walk(all.p, n.id).ed.some(i => bad.has(i))) {
      const w = walk(g.p, n.id);
      const cost = w.ed.reduce((s, eid) => {
        const eObj = es.find(x => x.id === eid);
        return s + (eObj ? pipeCost(eObj) : 0);
      }, 0);
      const candidates = findRankedPaths(nodes, es, n.id, 3);
      rer.push({
        id: n.id,
        name: n.name,
        path: w.ed,
        route: w.rt,
        hops: w.ed.length,
        normalHops: walk(all.p, n.id).ed.length,
        len: g.d[n.id],
        normalLen: all.d[n.id],
        extra: g.d[n.id] - all.d[n.id],
        cost,
        candidates
      });
    }
  });

  const mf = maxflow(nodes, es, demandMult, supplyPct);
  const einfo = {};
  es.forEach(e => {
    if (e.id < 0) return;
    const f = mf.flowOf(e);
    einfo[e.id] = {
      flow: Math.abs(f),
      dir: f >= 0 ? [e.a, e.b] : [e.b, e.a],
      util: e.cap > 0 ? Math.abs(f) / e.cap : 0
    };
  });

  const pressure = {};
  const nodeMap = Object.fromEntries(nodes.map(n => [n.id, n]));
  nodes.forEach(n => {
    if (n.t === 'R') {
      pressure[n.id] = Math.round(100 * (supplyPct / 100));
      return;
    }
    if (g.d[n.id] === undefined) {
      pressure[n.id] = 0;
      return;
    }
    const w = walk(g.p, n.id);
    let psi = 100 * (0.6 + 0.4 * (supplyPct / 100));
    for (let i = 0; i < w.ed.length; i++) {
      const eid = w.ed[i];
      const edgeObj = es.find(x => x.id === eid);
      const info = einfo[eid];
      const util = info ? info.util : 0;
      const len = edgeObj ? edgeObj.len : 10;
      psi -= len * 0.45 + util * 10;
      const nodeAt = nodeMap[w.rt[i + 1]];
      if (nodeAt && nodeAt.t === 'K') psi += 6;
    }
    pressure[n.id] = Math.max(8, Math.min(100, Math.round(psi)));
  });

  // Exact single-point-of-failure impact for every active pipe AND every active hub/node
  const edgeImpact = {};
  const nodeImpact = {};
  const activeEdges = edges.filter(e => e.s === 'ok');
  const baseReach = new Set(Object.keys(g.d));

  if (edges.length <= 80) {
    for (const target of activeEdges) {
      const subAdj = buildAdj(nodes, activeEdges.filter(e => e.id !== target.id));
      const subTrav = traverseGraph(nodes, subAdj);
      let cutNodes = 0;
      let cutNeighbourhoods = 0;
      let cutPop = 0;
      const cutNames = [];
      nodes.forEach(n => {
        if (n.t !== 'R' && baseReach.has(n.id) && subTrav.levels[n.id] === undefined) {
          cutNodes++;
          if (n.t === 'N') cutNeighbourhoods++;
          cutPop += n.pop || 0;
          cutNames.push(n.name);
        }
      });
      edgeImpact[target.id] = { cutNodes, cutNeighbourhoods, cutPop, cutNames };
    }
  }

  const realAPs = [];
  if (nodes.length <= 60) {
    for (const target of nodes) {
      if (target.t === 'R' || !baseReach.has(target.id)) continue;
      const subNodes = nodes.filter(n => n.id !== target.id);
      const subEdges = activeEdges.filter(e => e.a !== target.id && e.b !== target.id);
      const subTrav = traverseGraph(subNodes, buildAdj(subNodes, subEdges));
      let cutNodes = 0;
      let cutNeighbourhoods = 0;
      let cutPop = 0;
      const cutNames = [];
      subNodes.forEach(n => {
        if (n.t !== 'R' && baseReach.has(n.id) && subTrav.levels[n.id] === undefined) {
          cutNodes++;
          if (n.t === 'N') cutNeighbourhoods++;
          cutPop += n.pop || 0;
          cutNames.push(n.name);
        }
      });
      nodeImpact[target.id] = { cutNodes, cutNeighbourhoods, cutPop, cutNames };
      if (spof.articulationPoints.has(target.id) && cutNodes > 0) {
        realAPs.push(target.id);
      }
    }
  }

  const adjList = {};
  nodes.forEach(n => { adjList[n.id] = []; });
  edges.forEach(e => {
    const info = einfo[e.id];
    const flow = info ? Math.round(info.flow) : 0;
    const util = info ? Math.round(info.util * 100) : 0;
    if (adjList[e.a]) adjList[e.a].push({ to: e.b, edgeId: e.id, len: e.len, cap: e.cap, cost: pipeCost(e), s: e.s, flow, util });
    if (adjList[e.b]) adjList[e.b].push({ to: e.a, edgeId: e.id, len: e.len, cap: e.cap, cost: pipeCost(e), s: e.s, flow, util });
  });

  const ns = nodes.filter(n => n.t === 'N');
  const total = ns.reduce((s, n) => s + n.pop, 0) || 1;
  const reachPop = ns.filter(n => g.d[n.id] !== undefined).reduce((s, n) => s + n.pop, 0);
  const servedPop = ns.reduce((s, n) => {
    const sv = mf.served[n.id];
    return s + n.pop * (sv && sv.need ? sv.got / sv.need : 1);
  }, 0);
  const score = nodes.some(n => n.t === 'R')
    ? Math.round(100 * (0.4 * reachPop / total + 0.35 * servedPop / total + 0.25 * (1 - br.size / Math.max(1, es.length))))
    : 0;

  const totalFlow = Object.values(einfo).reduce((s, v) => s + v.flow, 0);
  const totalNeed = Object.values(mf.served).reduce((s, v) => s + v.need, 0);
  const totalGot = Object.values(mf.served).reduce((s, v) => s + v.got, 0);
  const reachPsi = nodes.filter(n => n.t !== 'R' && g.d[n.id] !== undefined).map(n => pressure[n.id]);
  const avgPsi = reachPsi.length ? Math.round(reachPsi.reduce((a, b) => a + b, 0) / reachPsi.length) : 0;

  const priNodes = ns.filter(n => n.pri);
  const priNeed = priNodes.reduce((s, n) => s + (mf.served[n.id] ? mf.served[n.id].need : 0), 0);
  const priGot = priNodes.reduce((s, n) => s + (mf.served[n.id] ? mf.served[n.id].got : 0), 0);

  return {
    algo,
    demandMult,
    supplyPct,
    reach: Object.keys(g.d),
    affected,
    bridges: [...br],
    articulationPoints: realAPs,
    rer,
    edges: einfo,
    served: mf.served,
    pressure,
    levels: trav.levels,
    bfsOrder: trav.bfsOrder,
    dfsOrder: trav.dfsOrder,
    edgeImpact,
    nodeImpact,
    adjList,
    score,
    short: Math.round(total - servedPop),
    metrics: {
      totalFlow: Math.round(totalFlow),
      demandPct: totalNeed ? Math.round((100 * totalGot) / totalNeed) : 100,
      priorityPct: priNeed ? Math.round((100 * priGot) / priNeed) : 100,
      avgPsi,
      vertices: nodes.length,
      activeEdges: es.length,
      totalEdges: edges.length
    }
  };
}

// Cascade: one failure raises pressure on neighboring pipes; overloaded neighbors burst in a chain reaction.
function cascade(payload) {
  const { net, opts } = parseNetAndOpts(payload);
  const n = JSON.parse(JSON.stringify(net));
  const steps = [];
  const broken = n.edges.filter(e => e.s !== 'ok');
  if (!broken.length) return { steps };

  const baselineAnalysis = analyze({ net: { ...n, edges: n.edges.map(e => ({ ...e, s: 'ok' })) }, opts });

  for (let i = 0; i < 4; i++) {
    const a = analyze({ net: n, opts });
    const badNodes = new Set();
    n.edges.filter(e => e.s !== 'ok').forEach(e => { badNodes.add(e.a); badNodes.add(e.b); });

    const candidates = [];
    n.edges.forEach(e => {
      if (e.s !== 'ok') return;
      const f = a.edges[e.id];
      if (!f || f.flow <= 0) return;
      const prevF = baselineAnalysis.edges[e.id];
      const prevUtil = prevF ? prevF.util : 0;
      const isNeighbor = badNodes.has(e.a) || badNodes.has(e.b);
      const surge = Math.max(0, f.util - prevUtil) + (isNeighbor ? 0.14 : 0);
      const effectiveStress = f.util + (isNeighbor ? 0.12 : 0);
      if (f.util >= 0.88 || (isNeighbor && effectiveStress >= 0.92 && f.util > prevUtil + 0.05)) {
        candidates.push({
          edge: e,
          util: f.util,
          surge,
          effectiveStress,
          isNeighbor
        });
      }
    });

    if (!candidates.length) break;
    candidates.sort((x, y) => y.effectiveStress - x.effectiveStress || y.util - x.util);
    const winner = candidates[0];
    const overloadedNeighbors = candidates.slice(0, 4).map(c => ({
      id: c.edge.id,
      a: c.edge.a,
      b: c.edge.b,
      utilPct: Math.round(c.util * 100),
      surgePct: Math.round(c.surge * 100)
    }));

    winner.edge.s = 'burst';
    steps.push({
      id: winner.edge.id,
      a: winner.edge.a,
      b: winner.edge.b,
      utilPct: Math.round(winner.util * 100),
      surgePct: Math.round(winner.surge * 100),
      overloadedNeighbors
    });
  }

  return { steps };
}

function suggest(payload) {
  const { net, opts } = parseNetAndOpts(payload);
  const base = analyze({ net, opts }).score;
  const out = [];
  for (let i = 0; i < net.nodes.length; i++) {
    for (let j = i + 1; j < net.nodes.length; j++) {
      const a = net.nodes[i];
      const b = net.nodes[j];
      if (a.t === 'R' || b.t === 'R') continue;
      if (net.edges.some(e => (e.a === a.id && e.b === b.id) || (e.a === b.id && e.b === a.id))) continue;
      const L = plen(a, b);
      if (L > 35) continue;
      const gain = analyze({ net, opts }, [{ id: -1, a: a.id, b: b.id, cap: 80, len: L }]).score - base;
      if (gain > 0) {
        out.push({
          a: a.id,
          b: b.id,
          an: a.name,
          bn: b.name,
          len: L,
          cost: pipeCost({ len: L, cap: 80 }),
          gain
        });
      }
    }
  }
  return out.sort((x, y) => y.gain - x.gain || x.len - y.len).slice(0, 4);
}

// One-click Auto-Heal: ranks active alternative routes & finds emergency bypasses if nodes are stranded
function autoHeal(payload) {
  const { net, opts } = parseNetAndOpts(payload);
  const a = analyze({ net, opts });
  const bypasses = a.affected.length ? suggest({ net, opts }) : [];
  const rankedRoutes = a.rer.map(r => ({
    nodeId: r.id,
    nodeName: r.name,
    best: r.candidates[0] || { route: r.route, path: r.path, hops: r.hops, len: r.len, cost: r.cost },
    candidates: r.candidates
  }));
  return {
    reroutedCount: rankedRoutes.length,
    affectedCount: a.affected.length,
    rankedRoutes,
    bypasses
  };
}

function contaminate(payload) {
  const { net, opts } = parseNetAndOpts(payload);
  const sourceId = payload.sourceId;
  const a = analyze({ net, opts });
  const nodeMap = Object.fromEntries(net.nodes.map(n => [n.id, n]));
  if (!sourceId || !nodeMap[sourceId]) return { exposedNodes: [], exposedEdges: [], quarantineEdges: [], exposedPop: 0 };

  const downAdj = {};
  net.nodes.forEach(n => { downAdj[n.id] = []; });
  net.edges.forEach(e => {
    if (e.s !== 'ok') return;
    const f = a.edges[e.id];
    if (f && f.flow > 0) {
      downAdj[f.dir[0]].push({ to: f.dir[1], edgeId: e.id });
    } else if (a.levels[e.a] !== undefined && a.levels[e.b] !== undefined) {
      if (a.levels[e.a] < a.levels[e.b]) downAdj[e.a].push({ to: e.b, edgeId: e.id });
      else if (a.levels[e.b] < a.levels[e.a]) downAdj[e.b].push({ to: e.a, edgeId: e.id });
    }
  });

  const visited = new Set([sourceId]);
  const exposedEdges = [];
  const q = [sourceId];
  while (q.length) {
    const u = q.shift();
    for (const next of downAdj[u] || []) {
      exposedEdges.push(next.edgeId);
      if (!visited.has(next.to)) {
        visited.add(next.to);
        q.push(next.to);
      }
    }
  }

  const quarantineEdges = (downAdj[sourceId] || []).map(x => x.edgeId);
  const exposedNodes = [...visited];
  const exposedPop = exposedNodes.reduce((s, id) => s + ((nodeMap[id] && nodeMap[id].pop) || 0), 0);
  return { sourceId, exposedNodes, exposedEdges, quarantineEdges, exposedPop };
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8'
};

const routes = { network: q => getPreset(q.preset), analyze, cascade, suggest, autoheal: autoHeal, contaminate };

function createAppServer() {
  return http.createServer((req, res) => {
    const urlObj = new URL(req.url, `http://localhost:${PORT}`);
    if (urlObj.pathname.startsWith('/api/')) {
      const ep = urlObj.pathname.slice(5);
      let body = '';
      req.on('data', c => { body += c; });
      req.on('end', () => {
        try {
          const fn = routes[ep];
          if (!fn) throw new Error('unknown endpoint');
          const payload = body ? JSON.parse(body) : Object.fromEntries(urlObj.searchParams.entries());
          res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
          res.end(JSON.stringify(fn(payload)));
        } catch (e) {
          res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
          res.end(JSON.stringify({ error: e.message }));
        }
      });
      return;
    }

    const reqPath = urlObj.pathname === '/' ? 'index.html' : urlObj.pathname.replace(/^\/+/, '');
    const safePath = path.normalize(reqPath).replace(/^(\.\.[/\\])+/, '');
    const fullPath = path.join(WEB, safePath);
    if (!fullPath.startsWith(WEB)) {
      res.writeHead(403);
      return res.end('Forbidden');
    }
    fs.readFile(fullPath, (err, data) => {
      if (err) {
        fs.readFile(path.join(WEB, 'index.html'), (e2, html) => {
          res.writeHead(e2 ? 404 : 200, { 'Content-Type': 'text/html; charset=utf-8' });
          res.end(e2 ? 'Not found' : html);
        });
        return;
      }
      const ext = path.extname(fullPath);
      res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
      res.end(data);
    });
  });
}

if (require.main === module) {
  createAppServer().listen(PORT, () => console.log(`💧 Smart Water Network running at http://localhost:${PORT}`));
}

module.exports = { getPreset, analyze, cascade, suggest, autoHeal, contaminate, createAppServer };
