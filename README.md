# STINUUM (Spatio-Temporal continua on Cesium)

STINUUM is a web application to visualize and analyze moving objects on
[Cesium](https://cesium.com/platform/cesiumjs/). It imports OGC Moving Features
JSON (MF-JSON) data and supports animated maps, static trajectory maps and a
space-time cube for navigating the movement of objects over space and time.
The main characteristics of STINUUM are:

- Diverse geometry types to represent movements
- Multiscale data analysis in space and time
- High accessibility and lightweight deployment

New to STINUUM? Follow the hands-on tutorial in
[`docs/TUTORIAL.md`](docs/TUTORIAL.md).

## Features

- **MF-JSON loading**: open a local `.json` / `.mfjson` file (a single
  Feature or a FeatureCollection) by drag and drop or file selection, or load
  Moving Feature Collections from an OGC API – Moving Features server.
  Invalid documents are rejected with a list of validation issues.
- **Several datasets**: up to 10 datasets are kept at once; switch between
  them from the header.
- **Feature Explorer**: search, select and fly to features, and show or hide
  each feature on the map.
- **Map**: 3D globe or 2D map, with trajectories and the moving positions at
  the current time. A MovingPoint with a glTF `base` model is drawn as that
  model on the 3D globe (see [3D models](#3d-models-base-and-orientations)).
- **Space-Time view**: a space-time cube with time on the vertical axis and an
  adjustable time axis scale.
- **Timeline**: play, pause, jump, playback speed from 0.5x to 10000x, and a
  Time Query to restrict the time window. Dragging across a Temporal
  Properties graph sets a Time Query too; double-clicking a graph clears it.
- **Temporal Properties**: Measure charts, Text (categorical) timelines and
  Image timelines; compare one property across features or several
  properties of one feature.
- **Compute Temporal Property** (server data only): ask the MF-API server to
  derive velocity, acceleration or distance from a temporal geometry.
- **Scene layers**: show 3D Tiles and CityGML city models together with the
  moving features.

## OGC Moving Features Encoding Extension - JSON

STINUUM reads the [OGC Moving Features JSON format](https://docs.ogc.org/is/19-045r3/19-045r3.html)
described in [OGC 19-045r3 Section 7](https://docs.ogc.org/is/19-045r3/19-045r3.html#_moving_features_json_encodings).

- Temporal geometries: MovingPoint, MovingLineString and MovingPolygon, with
  Discrete, Step (also written Stepwise), Linear, Quadratic and Cubic
  interpolation.
- Temporal properties: Measure, Text and Image values.
- 3D models of MovingPoints: `base` (glTF) and `orientations`.

## Quick start

There are three ways to run STINUUM. Choose one.

|                                                                 | What runs                                | Needs                              |
| --------------------------------------------------------------- | ---------------------------------------- | ---------------------------------- |
| [A. Docker, visualizer only](#a-docker-visualizer-only)         | The visualizer                           | Docker                             |
| [B. Docker, full workshop stack](#b-docker-full-workshop-stack) | Visualizer, MF-API server and MobilityDB | Docker and the two prebuilt images |
| [C. Node.js](#c-nodejs-development-server)                      | Vite development server                  | Node.js 22.13 or newer             |

### A. Docker, visualizer only

Builds the app and serves it with nginx. Use it to open local MF-JSON files,
or to connect to an MF-API server that runs somewhere else.

```bash
docker compose -f docker/docker-compose.visualizer.yml up --build -d
```

Open <http://localhost:9090>. To stop it:

```bash
docker compose -f docker/docker-compose.visualizer.yml down
```

### B. Docker, full workshop stack

Runs the visualizer together with an MF-API server
([pygeoapi](https://pygeoapi.io) with the Moving Features plugin) and a
MobilityDB database with sample data.

```bash
docker compose -f docker/docker-compose.yml up --build -d
```

- Visualizer: <http://localhost:9090>
- MF-API: <http://localhost:5050> (collections:
  <http://localhost:5050/collections>)
- MobilityDB: `localhost:25432` (database `mobilitydb`, user and password
  `docker`)

See [`docker/README.md`](docker/README.md) for prerequisites, logs, port
overrides and resetting the database.

### C. Node.js development server

Requires Node.js 22.13 or newer (check with `node -v`).

```bash
npm ci
npm run dev
```

Open the URL printed by Vite (usually <http://localhost:5173>).

`npm ci` installs the exact versions in `package-lock.json`. Use
`npm install` only when you change dependencies.

## Using STINUUM

When the app starts, it shows a small built-in demo dataset
(_Tokyo field survey_). Use **Open Data** in the header to open your own data:

- **Local File**: drop an MF-JSON file on the dialog or click
  **Browse files**.
- **Server**: enter the MF-API base URL (default `http://localhost:5050`),
  **Connect**, choose a collection and **Load features**. The server must
  allow cross-origin requests (CORS); the workshop MF-API does.

The [hands-on tutorial](docs/TUTORIAL.md) walks through every panel step by
step.

### Sample data

`public/samples/` holds sample files. When the app is running they are also
served at `/samples/<file name>` (for example
<http://localhost:9090/samples/tokyo-fleet-collection.json>).

| File                                                                          | Content                                                                                                 |
| ----------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| `tokyo-fleet-collection.json`                                                 | FeatureCollection of 5 vehicles around Tokyo Station, 10 minutes, `speed` (Measure) and `status` (Text) |
| `moving-point-2d-speed.json`                                                  | One 2D MovingPoint with `speed`                                                                         |
| `moving-point-3d-speed-status.json`                                           | One 3D MovingPoint with `speed` and `status`                                                            |
| `moving-linestring-3d.json`                                                   | One 3D MovingLineString                                                                                 |
| `invalid-moving-feature.json`                                                 | A deliberately invalid document, to see the validation messages                                         |
| `scene-layers/tokyo-route-buildings.gml`                                      | Synthetic CityGML buildings along the route of `tokyo-fleet-collection.json`                            |
| `scene-layers/tokyo-towers-3dtiles.zip`, `scene-layers/tokyo-towers-3dtiles/` | A small 3D Tiles tileset (ZIP and folder)                                                               |

All sample data is synthetic.

### Browser and network notes

- Use a recent desktop Chrome, Edge, Firefox or Safari with WebGL enabled.
- The base map is loaded from OpenStreetMap, so the map background needs
  internet access. Without it the globe is shown plain and a notice appears;
  everything else keeps working.
- Uploaded 3D Tiles use a Service Worker, which needs a secure context:
  open the app as `http://localhost:...` or over HTTPS (see
  [Scene layers](#scene-layers-3d-tiles-and-citygml)).

## 3D models (base and orientations)

A MovingPoint can carry a 3D model in MF-JSON:

```json
"temporalGeometry": {
  "type": "MovingPoint",
  "datetimes": ["2026-03-02T00:00:00Z", "2026-03-02T00:00:04Z"],
  "coordinates": [[139.7683, 35.6720], [139.7680, 35.6721]],
  "base": { "type": "glTF", "href": "https://example.com/models/car.glb" },
  "orientations": [
    { "scales": [4.4, 4.4, 4.4], "angles": [0, 0, 140.2] },
    { "scales": [4.4, 4.4, 4.4], "angles": [0, 0, 54.8] }
  ]
}
```

On the 3D globe the model replaces the point; on the 2D map, in the
Space-Time view and from more than 10 km away the point is shown. The
**3D models** button (cube) in the map toolbar switches between models and
points. The Selected Feature panel shows the model file and whether it
loaded.

How the data is read, following OGC 19-045r3:

- The model is fitted into a 1 m box (-0.5 to 0.5) keeping its proportions,
  then `scales` give its size in meters. It is centered on the point, with
  its bottom on the point's height.
- The model frame has +X forward, +Y left and +Z up; glTF files (+Y up, +Z
  forward) are turned into it automatically, so no extra rotation is needed
  for them. `angles` are roll (x), pitch (y) and yaw (z) in degrees, applied
  in that order in the local east-north-up frame: yaw 0 faces east and 90
  faces north.
- `orientations` need one entry per datetime. Between datetimes they are
  interpolated linearly (held for Step and Discrete motion), as written:
  angles counted past 360 keep turning the same way.
- Without `orientations` the model faces its direction of travel at its own
  size.
- The app ships one model to use: `models/ToyCar-no-fabric.glb`, the
  Khronos Toy Car (CC0) without its cloth (see
  [public/models/README.md](public/models/README.md)). A relative `href`
  like this is resolved against the page.
- `href` must be reachable from the browser with CORS. A GitHub file page
  (`github.com/.../blob/...`) is turned into its raw file URL. Only glTF
  (`.gltf`, `.glb`) is supported. If the model cannot be loaded, or `base`
  is not usable, the point is shown and the panel says why.

## Scene layers (3D Tiles and CityGML)

The map can show 3D city models together with the moving features. Open the
**Scene layers** button in the map toolbar, then **Add 3D layer**:

- **3D Tiles** (1.0 / 1.1): drop or choose a folder or a ZIP that contains a
  `tileset.json`, or enter the URL of a tileset served with CORS.
- **CityGML** (1.0 / 2.0 / 3.0): choose `.gml` / `.xml` files or a ZIP of them.
  The files are converted in a Web Worker; each object keeps its highest LOD
  and its attributes. The coordinate system is read from `srsName` and can be
  overridden (EPSG code or proj4 string) under _Coordinate system_. Built-in
  definitions: WGS 84, JGD2000/2011 (geographic, plane rectangular I–XIX,
  UTM), ETRS89 / WGS 84 / NAD83 UTM, DHDN Gauss-Krüger and Web Mercator.

Each layer can be shown or hidden, removed, zoomed to, and given an opacity
and a height offset. CityGML heights are usually above sea level, so PLATEAU
data in Japan needs about +35 to +40 m to sit on the WGS 84 ellipsoid. Clicking
a building or tile feature shows its attributes. The _Moving Features_ row hides
the trajectories or draws them on top of the buildings (_On top_).

Uploaded tilesets are written to Cache Storage and served by
`public/scene-layer-sw.js`, which keeps relative and implicit-tiling URIs
working. The Service Worker needs a secure context (HTTPS or `localhost`).
Elsewhere the tileset is rewritten to blob URLs, and implicit tiling is then
unavailable. Layers are not persisted: they disappear on reload.

## Development

| Command                                   | Purpose                                      |
| ----------------------------------------- | -------------------------------------------- |
| `npm run dev`                             | Development server with hot reload           |
| `npm run build`                           | Type check and production build into `dist/` |
| `npm run preview`                         | Serve the production build locally           |
| `npm run lint`                            | ESLint (no warnings allowed)                 |
| `npm run test`                            | Unit and component tests (Vitest)            |
| `npm run test:watch`                      | Tests in watch mode                          |
| `npm run format` / `npm run format:check` | Prettier                                     |
| `npm run test:e2e`                        | Playwright end-to-end tests                  |

Before sending a change, run:

```bash
npm run lint
npm run test
npm run build
```

Playwright is configured (`playwright.config.ts`, tests in `tests/e2e/`) but
the repository does not contain end-to-end tests yet. Its browser is
installed with `npx playwright install chromium`.

## Architecture

Raw MF-JSON flows through validation and normalization before it reaches the
visualization adapters:

| Path                | Role                                                                                                     |
| ------------------- | -------------------------------------------------------------------------------------------------------- |
| `src/mfjson`        | MF-JSON types, validation, parsing, normalization and interpolation. Independent of Cesium and ECharts.  |
| `src/services`      | Data sources (local files, OGC API – Moving Features client), loading, playback and scene layer loading  |
| `src/store`         | Application state (Zustand): datasets, features, the shared time store, server collections, scene layers |
| `src/visualization` | Cesium (map, space-time) and ECharts adapters, scene layer rendering                                     |
| `src/components`    | React UI: header, Feature Explorer, map workspace, timeline, temporal property charts                    |
| `public/samples`    | Sample data                                                                                              |
| `docker`            | Dockerfile, nginx configuration and Compose files                                                        |

React components consume normalized models and a single shared time store
rather than parsing source documents.
