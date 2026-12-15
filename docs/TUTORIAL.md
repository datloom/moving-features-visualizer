# Hands-on tutorial: visualizing moving features with STINUUM

This tutorial walks through the basic functions of STINUUM with the sample
data in this repository. It takes about 60 minutes. Parts 1–9 need only the
visualizer; Part 10 uses an MF-API server and is optional.

You will:

1. Start the visualizer
2. Open an MF-JSON FeatureCollection
3. Find, select and hide features
4. Play the movement and restrict the time window
5. Switch between the 3D map, the 2D map and the space-time cube
6. Read temporal properties as charts
7. Work with several datasets
8. Show 3D buildings with the moving features
9. See how invalid data is reported
10. (Optional) Load data from an MF-API server and compute a property

## What you need

- A recent desktop browser: Chrome, Edge, Firefox or Safari.
- One of:
  - Docker Desktop (or Docker Engine) with Docker Compose v2, or
  - Node.js 22.13 or newer.
- This repository on your computer.
- Internet access for the base map. Without it the map has no background,
  but every step still works.

The sample files are in `public/samples/`:

| File                                     | Used in   |
| ---------------------------------------- | --------- |
| `tokyo-fleet-collection.json`            | Parts 2–8 |
| `moving-point-3d-speed-status.json`      | Part 7    |
| `scene-layers/tokyo-route-buildings.gml` | Part 8    |
| `invalid-moving-feature.json`            | Part 9    |

`tokyo-fleet-collection.json` holds five synthetic vehicles (Van 01–03,
Bike 01, Bus 01) that move around Tokyo Station for ten minutes, from
09:00 to 09:10 UTC on 24 August 2026. Each has a `speed` property (Measure,
km/h) and a `status` property (Text).

## Part 1: Start the visualizer

Open a terminal in the repository root and start the visualizer in one of
two ways.

**With Docker** (visualizer only):

```bash
docker compose -f docker/docker-compose.visualizer.yml up --build -d
```

The first build takes a few minutes. Then open <http://localhost:9090>.

**With Node.js**:

```bash
npm ci
```

```bash
npm run dev
```

Open the URL that Vite prints, usually <http://localhost:5173>.

> **Checkpoint**: the app opens with a small demo dataset, _Tokyo field
> survey_, and the header shows **Dataset Ready**.

### The screen

| Area                | Where                 | What it does                                                                                            |
| ------------------- | --------------------- | ------------------------------------------------------------------------------------------------------- |
| Header              | Top                   | Current dataset, dataset list, **Open Data**                                                            |
| Feature Explorer    | Left                  | The features of the current dataset                                                                     |
| Map workspace       | Centre                | The map or the space-time cube, with the selected feature card at top left                              |
| Map toolbar         | Right side of the map | **Map** / **Space-Time**, panel toggles, **Fit selected trajectory**, **Scene layers**, **2D** / **3D** |
| Temporal Properties | Below the map         | Charts of the temporal properties                                                                       |
| Timeline            | Bottom                | Playback, speed, **Time Query** and the time slider                                                     |

Navigate the map with the mouse:

- Left drag: pan (2D) or rotate the globe (3D)
- Wheel or right drag: zoom
- Middle drag, or Ctrl + left drag: tilt and rotate the view

## Part 2: Open an MF-JSON FeatureCollection

1. Click **Open Data** in the header. The _Open Data_ dialog opens on the
   **Local File** tab.
2. Click **Browse files** and choose
   `public/samples/tokyo-fleet-collection.json`. You can also drag the file
   onto the dialog.

   With Docker you can download the file first from
   <http://localhost:9090/samples/tokyo-fleet-collection.json>.

3. The dialog closes when the file is loaded, and the camera moves to the
   trajectories.

> **Checkpoint**: the header shows `tokyo-fleet-collection.json`, and the
> Feature Explorer says **5 moving features**: Van 01, Van 02, Van 03,
> Bike 01 and Bus 01. Each has 31 samples.

The lines on the map are the trajectories. The red points are the positions
of the vehicles at the current time, 09:00:00.

## Part 3: Find, select and hide features

### Select a feature

1. Click **Van 02** in the Feature Explorer.
2. The camera flies to Van 02 and its trajectory is highlighted. The card at
   the top left of the map shows its geometry type (MovingPoint), number of
   samples (31) and time range (09:00:00–09:10:00).
3. Move the map away, then click **Fit selected trajectory** (the crosshair
   button in the map toolbar) to come back to the selected feature.

### Search

1. Type `van` in **Search features**. Only the three vans remain in the list.
2. Clear the search box to see all five features again.

### Show and hide features

Each row has an eye button on its right.

1. Click the eye button of **Bus 01**. Its row is dimmed, the bus disappears
   from the map, and the Feature Explorer header says **4 of 5 visible**.
2. Click it again to show the bus.
3. Type `van` in the search box. The buttons above the list now read
   **Show 3 matching** and **Hide 3 matching**: they act only on the search
   results. Click **Hide 3 matching**.
4. Clear the search box. The header says **2 of 5 visible**.
5. Click **Van 02** in the list. Selecting a hidden feature shows it again
   (**3 of 5 visible**).
6. Click **Show all**.

> Hiding a feature only removes it from the map and the space-time cube. The
> timeline and the charts still cover all features.

## Part 4: Play the movement and restrict the time window

### Play

1. In the timeline, set **Speed** to `10x`.
2. Click **Play**. The vehicles move along their trajectories and the clock
   in the middle of the timeline advances.
3. Click **Pause**, then drag the slider to move to any time.
4. **Start** and **End** jump to the beginning and the end of the data.

Notice that Van 02 stops for about a minute around 09:05 (a delivery), and
that Bus 01 stops twice.

### Time Query

A Time Query restricts the map, the playback and the charts to a time window.

1. Click **Time Query**.
2. Set **Start (UTC)** to `2026-08-24 09:02` and **End (UTC)** to
   `2026-08-24 09:06`, then click **Apply**.
3. The timeline now runs from 09:02:00 to 09:06:00, and **(range filtered)**
   appears next to **Time Query**. The trajectories show only that window.
4. To go back, click **Time Query**, then **Reset** (which restores the full
   range in the dialog) and **Apply**.

> **Checkpoint**: after the reset the timeline runs from 09:00:00 to
> 09:10:00 again.

You can also set a Time Query from a graph in **Temporal Properties**: press on
a Measure, Text or Image graph and drag left or right. The dragged range is
shaded with its start and end times, and releasing the mouse applies it as a
Time Query (press Escape while dragging to cancel). Double-click a graph to
clear the Time Query.

## Part 5: 3D map, 2D map and the space-time cube

1. Click **2D** in the map toolbar. The globe becomes a flat map. Click
   **3D** to go back.
2. Click **Space-Time**. The view becomes a space-time cube: the horizontal
   plane is space and the vertical axis is UTC time. Each trajectory becomes
   a line rising with time, labelled every two minutes.
3. Zoom in with the wheel and tilt the view with Ctrl + left drag to look at
   the lines from the side.
   - A vertical segment means the vehicle stays in place. Find Van 02's stop
     around 09:05.
   - A segment that leans strongly means fast movement.
4. Change **Time Axis Scale** (top right) from **Auto** to `8×` and look at how
   the vertical axis changes. Set it back to **Auto**.
5. Click **Map** to return to the map.

Hidden features (Part 3) are hidden in the space-time cube as well.

## Part 6: Read temporal properties

The **Temporal Properties** panel below the map has two modes.

### Property Comparison: several properties of one feature

1. Select **Van 02** in the Feature Explorer.
2. In the Temporal Properties panel, click **Property Comparison**.
3. The **Properties** list shows `speed (km/h) · Measure` and
   `status · Text`. The speed chart is shown: speed drops to 0 while the van
   delivers.
4. Tick `status · Text`. A step chart of the status appears: _departing_,
   _in-transit_, _delivering_, _in-transit_, _parked_.
5. Play or drag the time slider. The vertical line in the charts follows the
   current time, and the current value is shown at the top right of each
   chart.

### Feature Comparison: one property across features

1. Click **Feature Comparison**.
2. Keep **Property** on `speed`. Under **Features**, tick `van-01`,
   `van-02` and `bus-01`.
3. The chart compares the speed of the three vehicles. Bus 01 slows down
   twice at its stops.

The two buttons under **Map** / **Space-Time** hide and show the Feature
Explorer and the Temporal Properties panel, which gives the map more room.

## Part 7: Work with several datasets

STINUUM keeps up to 10 datasets and shows one at a time.

1. Click **Open Data** and open
   `public/samples/moving-point-3d-speed-status.json`.
2. The header now shows this dataset, and the map shows a 3D inspection
   route in Yokohama (the height of each point is used).
3. Click the dataset name in the header. The list shows three datasets with
   their type, number of features and time range:
   - _Tokyo field survey_ (the built-in sample)
   - `tokyo-fleet-collection.json`
   - `moving-point-3d-speed-status.json`
4. Choose `tokyo-fleet-collection.json` to switch back. The selection and
   the hidden features you set earlier are kept per dataset.
5. To remove a dataset, open the list, click the remove button next to
   _Tokyo field survey_, and confirm with **Remove**.

> Datasets are kept in the browser's memory only. Reloading the page starts
> again from the demo dataset.

## Part 8: Show 3D buildings with the moving features

The fleet sample comes with synthetic CityGML buildings along the route of
the vans.

1. Make sure `tokyo-fleet-collection.json` is the current dataset and the
   map is in **3D**.
2. Click **Scene layers** in the map toolbar (the stacked-layers button).
   The panel lists _Moving Features_ and **0 3D layers**.
3. Click **Add 3D layer**, choose the **CityGML** tab, click
   **Browse files** and choose
   `public/samples/scene-layers/tokyo-route-buildings.gml`.
4. The file is converted in the browser and added. The layer row reads
   _52 buildings, 3 roads · LOD1/2 · EPSG:6697_.
5. Tilt the view to see the buildings along the trajectories of Van 01 and
   Van 02.
6. Try the buttons of the layer row:
   - the eye button shows or hides the layer;
   - **Zoom to layer** moves the camera to it;
   - **Layer settings** sets the opacity and a height offset;
   - **Remove layer** removes it.
7. Click a building on the map to see its attributes.
8. In the _Moving Features_ row, **On top** draws the trajectories over the
   buildings so they are never hidden.

3D Tiles work the same way on the **3D Tiles** tab: try
`public/samples/scene-layers/tokyo-towers-3dtiles.zip` (**Choose ZIP**).

## Part 9: See how invalid data is reported

STINUUM validates every file before it shows it.

1. Click **Open Data** and open `public/samples/invalid-moving-feature.json`.
2. The file is not loaded. The dialog shows **MF-JSON validation failed.**
   and one entry per problem, with the JSON path, the expected value and the
   actual value. For example:
   - `$.temporalGeometry.interpolation`: _Spline_ is not a supported
     interpolation.
   - `$.temporalGeometry.datetimes[1]`: _not-a-datetime_ is not an ISO 8601
     date-time.
   - `$.temporalGeometry.datetimes[2]`: datetimes must be strictly
     increasing.
   - `$.temporalGeometry.coordinates[0][0]`: longitude out of range.
3. Close the dialog. The current dataset is unchanged.

Open the file in a text editor and compare it with
`moving-point-3d-speed-status.json` to see what a valid document looks like.

## Part 10 (optional): Data from an MF-API server

This part needs the workshop stack, which runs an
[OGC API – Moving Features](https://docs.ogc.org/is/22-003r3/22-003r3.html)
server (pygeoapi) with MobilityDB. See [`docker/README.md`](../docker/README.md)
for the prerequisite images.

1. If the visualizer-only setup is running, stop it first (both use port
   9090):

   ```bash
   docker compose -f docker/docker-compose.visualizer.yml down
   ```

2. Start the workshop stack:

   ```bash
   docker compose -f docker/docker-compose.yml up --build -d
   ```

3. Check that <http://localhost:5050/collections> answers in the browser,
   then open <http://localhost:9090>.
4. Click **Open Data**, then the **Server** tab. Keep **Server URL**
   `http://localhost:5050` and click **Connect**.
5. Under **Moving Feature Collections**, choose a collection. Each entry
   shows its title, description, temporal extent and spatial extent.
6. Set **Feature limit** (1–1000) and click **Load features**. The status
   line reports how many features were loaded and whether more are available
   on the server.
7. The server dataset behaves like a file: Parts 3–8 work the same way.

### Compute a temporal property

For server data, the server can derive a property from the temporal
geometry.

1. Select a feature and click **Compute** in the Temporal Properties panel.
2. Choose a **Metric** (_Velocity_, _Acceleration_ or _Distance_), the
   **Temporal Geometry**, and a **Start (UTC)** / **End (UTC)** range.
3. Run the computation. The result is added to the feature as a new Measure
   property and appears in the charts.

For local files, the Compute dialog explains that server-derived properties
are available for server-loaded features only.

## Clean up

Stop the containers you started:

```bash
docker compose -f docker/docker-compose.visualizer.yml down
```

```bash
docker compose -f docker/docker-compose.yml down
```

With Node.js, press Ctrl + C in the terminal that runs `npm run dev`.

## Troubleshooting

| Symptom                                                                               | What to do                                                                                                                                                    |
| ------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `port is already allocated` when starting Docker                                      | Another program uses port 9090. Start with `VISUALIZER_PORT=9100` before the command and open <http://localhost:9100>.                                        |
| The map is a plain blue globe with _OpenStreetMap imagery is temporarily unavailable_ | The browser cannot reach the OpenStreetMap tiles. Check the internet connection or proxy. Data still displays.                                                |
| _Dataset list is full_                                                                | Remove a dataset from the list in the header (Part 7).                                                                                                        |
| Nothing happens after **Connect** in the Server tab                                   | Check that the MF-API answers at <http://localhost:5050/collections> and that `docker compose -f docker/docker-compose.yml ps` shows the services as healthy. |
| Uploaded 3D Tiles do not appear                                                       | Open the app as `http://localhost:...` or over HTTPS. The Service Worker that serves the tiles does not run on plain HTTP addresses other than localhost.     |

## Next steps

- Load your own MF-JSON data. The format is described in
  [OGC 19-045r3](https://docs.ogc.org/is/19-045r3/19-045r3.html).
- Add your own CityGML or 3D Tiles city models (for example PLATEAU data;
  use a height offset of about +35 to +40 m in Japan).
- Read the [README](../README.md) for the development commands and the
  project structure.
