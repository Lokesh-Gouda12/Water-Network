<<<<<<< HEAD
# 💧 Every Drop Matters – Smart Water Distribution Network
SDG 6 · Clean Water & Sanitation · Dynamic Graph & Hydraulic Simulation.

## Run
    node backend/server.js      # or: npm start
    open http://localhost:3000
Needs only Node.js 16+. No `npm install` required (zero dependencies).

## Structure
- `backend/server.js`   – graph engine + REST API (Adjacency list, BFS/DFS traversal, Dijkstra/BFS/Widest routing, Tarjan bridges, Edmonds-Karp priority max-flow, hydraulic pressure, what-if impact preview, cascade, contamination trace, pipe suggestions)
- `frontend/index.html` – dashboard shell & Graph X-Ray modal
- `frontend/styles.css` – dark glassmorphism UI styles
- `frontend/app.js`     – interactive SVG canvas, drag-and-drop, direction arrows & flow particles, inspector, time travel, JSON export/import

## API
- `GET /api/network?preset=default|grid|valley|dual`
- `POST /api/analyze`
- `POST /api/cascade`
- `POST /api/suggest`
- `POST /api/contaminate`

## Demo tips
Click **▶ Run Demo**, or click any pipe to toggle **Leak / Block / Maintenance / Restore** and watch affected areas, failure impact previews, and **Dijkstra / BFS / Widest** rerouting. Try **Trace BFS / DFS**, **Bio Trace** (with valve quarantine), **Peak Demand** surge slider, **Cascade**, **Suggest**, **Split view**, and **Graph X-Ray**!
=======
# Water-Network
>>>>>>> d15ef44c1ced99efbe60fbb4e38c3602cd5d129d
