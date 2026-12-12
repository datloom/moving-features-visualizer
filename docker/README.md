# Docker setups

Two Compose files are provided. Run every command below from the repository
root; the Compose files build the app from the parent directory.

| Compose file                    | Services                             | Use it for                                                                                    |
| ------------------------------- | ------------------------------------ | --------------------------------------------------------------------------------------------- |
| `docker-compose.visualizer.yml` | `visualizer`                         | Visualizer only: open local MF-JSON files, or connect to an MF-API server that runs elsewhere |
| `../../../../Downloads/moving-features-visualizer-main 7/docker/docker-compose.yml`            | `visualizer`, `mf-api`, `mobilitydb` | Workshop stack: the visualizer with an MF-API server and a MobilityDB database                |

Files in this directory:

```text
docker/
├── Dockerfile                     # Builds the app with Node 22, serves dist/ with nginx
├── Dockerfile.dockerignore        # Build context exclusions for that Dockerfile
├── nginx.conf                     # SPA fallback and caching rules
├── docker-compose.visualizer.yml  # Visualizer only
├── docker-compose.yml             # Visualizer + MF-API + MobilityDB
├── mf-api.config.yml              # pygeoapi configuration mounted into mf-api
└── README.md
```

Requirements: Docker Engine 23 or newer (or Docker Desktop) with Docker
Compose v2 (`docker compose`, not `docker-compose`). The image build
downloads npm packages, so the first build needs internet access and takes a
few minutes.

## Visualizer only

```bash
docker compose -f docker/docker-compose.visualizer.yml up --build -d
```

Open <http://localhost:9090>.

The sample data in `public/samples/` is part of the image and served at
<http://localhost:9090/samples/>, for example
<http://localhost:9090/samples/tokyo-fleet-collection.json>.

To use server data, open **Open Data > Server** in the app and enter the
base URL of an MF-API server that allows cross-origin requests (CORS). The
browser connects to it directly, so the URL must be reachable from the
computer running the browser.

Check status and logs:

```bash
docker compose -f docker/docker-compose.visualizer.yml ps
```

```bash
docker compose -f docker/docker-compose.visualizer.yml logs -f
```

Stop:

```bash
docker compose -f docker/docker-compose.visualizer.yml down
```

Rebuild after changing the source code:

```bash
docker compose -f docker/docker-compose.visualizer.yml up --build -d
```

Use another port:

```bash
VISUALIZER_PORT=9100 docker compose -f docker/docker-compose.visualizer.yml up --build -d
```

Without Compose, the same image can be built and run with plain Docker:

```bash
docker build -f docker/Dockerfile -t moving-features-visualizer:local .
```

```bash
docker run -d --name moving-features-visualizer -p 9090:80 moving-features-visualizer:local
```

## Workshop stack (visualizer + MF-API + MobilityDB)

### Prerequisite images

Pull the prebuilt server images first (they are large, so do this before the
workshop):

```bash
docker pull ghcr.io/taehoonk/pygeoapi-mf-api:latest
```

```bash
docker pull ghcr.io/taehoonk/pygeoapi-mf-api-mobilitydb:latest
```

On Apple silicon Macs, if a pull or start fails with a platform or
"no matching manifest" error, uncomment the `platform: linux/amd64` lines in
`../../../../Downloads/moving-features-visualizer-main 7/docker/docker-compose.yml`.

### Start

```bash
docker compose -f docker/docker-compose.yml up --build -d
```

The services start in order: `mobilitydb`, then `mf-api` once the database is
ready, then `visualizer` once the API answers. The first start can take a
minute.

- Visualizer: <http://localhost:9090>
- MF-API: <http://localhost:5050>
- MF-API collections: <http://localhost:5050/collections>
- MobilityDB: `localhost:25432`, database `mobilitydb`, user `docker`,
  password `docker`

In the visualizer, open **Open Data > Server**, keep the URL
`http://localhost:5050`, and click **Connect**.

`mf-api` uses `docker/mf-api.config.yml`, mounted read-only as
`/pygeoapi/local.config.yml`. Edit that file to change the server
configuration, then restart the service:

```bash
docker compose -f docker/docker-compose.yml restart mf-api
```

### Status and logs

```bash
docker compose -f docker/docker-compose.yml ps
```

```bash
docker compose -f docker/docker-compose.yml logs -f
```

Only the API:

```bash
docker compose -f docker/docker-compose.yml logs -f mf-api
```

### Stop

```bash
docker compose -f docker/docker-compose.yml down
```

### Full database reset

This removes the MobilityDB volume. The database initialization bundled with
the MobilityDB image runs again on the next start.

```bash
docker compose -f docker/docker-compose.yml down -v
```

```bash
docker compose -f docker/docker-compose.yml up --build -d
```

### Port overrides

Defaults are visualizer `9090`, MF-API `5050` and MobilityDB `25432`. They can
be overridden without editing the YAML:

```bash
VISUALIZER_PORT=9100 MF_API_PORT=5150 MOBILITYDB_PORT=25433 docker compose -f docker/docker-compose.yml up --build -d
```

If you change `MF_API_PORT`, also change `server.url` in
`docker/mf-api.config.yml` to the new address, and enter that address in
**Open Data > Server**.

For the workshop, keep the defaults unless a participant already uses one of
these ports.

## Running both setups

Both setups publish the visualizer on port 9090. Stop one before starting the
other, or give one of them another port with `VISUALIZER_PORT`.

## Troubleshooting

- **`port is already allocated`**: another program uses the port. Pick
  another one with the variables above.
- **The map has no background**: the base map comes from OpenStreetMap and
  needs internet access in the browser. Trajectories still display.
- **Uploaded 3D Tiles do not load when the app is opened from another
  computer**: the Service Worker that serves them only runs on `localhost` or
  HTTPS. Open the app on the same computer (`http://localhost:9090`) or put it
  behind HTTPS.
- **Changes to the source code do not appear**: rebuild with `--build`; the
  image contains a production build, not the development server.
