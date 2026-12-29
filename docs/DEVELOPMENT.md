# Build and test FLUX

Use the Node.js version pinned in [`.node-version`](../.node-version), stable Rust, and the [Tauri prerequisites](https://v2.tauri.app/start/prerequisites/) for your platform. See the [installation guide](INSTALLING.md#the-tools-flux-drives) for the transfer tools.

```sh
npm ci --prefix backend
npm ci --prefix frontend
npm ci --prefix desktop
npm test
npm run app:dev
```

The test runner uses a temporary queue and home. The desktop development build uses a separate profile and engine port. Read [the workspace isolation rules](../AGENTS.md) before starting other instances or running the CLI against a test engine.

For UI review without the engine, run `npm --prefix frontend run dev` and open the printed URL with `?demo`. Use `?demo=1000` for a large synthetic queue, `?demo=empty` for the empty state or `?demo=offline` for a disconnected sample.

Run `npm run app:build` to build the desktop bundle. Platform installer outputs go under `desktop/src-tauri/target/release/bundle/`. Use a scratch bundle identifier and profile for native smoke tests, as described in [native desktop verification](verification/NATIVE_DESKTOP.md).

[Architecture](ARCHITECTURE.md) · [Project status](PROJECT_STATUS.md) · [Release workflow](RELEASING.md) · [Brand assets](../brand/README.md)
