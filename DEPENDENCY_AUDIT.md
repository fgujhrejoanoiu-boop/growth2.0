# Growth 2.0 dependency audit

## Package sources

The tracked `package.json` and `pyproject.toml` manifests declare **zero package dependencies fetched from external Git repositories, including GitHub**. The pnpm and Poetry lockfiles contain no Git-sourced packages. The existing `@growthbook/*` workspace package names and Python `gbstats` package and import names are retained. JavaScript and Python dependencies are installed from their normal registries. GitHub repository and homepage metadata do not affect dependency resolution.

The Dockerfiles build app code from the local checkout. The hardened `Dockerfile` downloads the zlib 1.4 release tarball from [madler/zlib](https://github.com/madler/zlib/releases/tag/v1.4), verifies it against the pinned `ZLIB_SHA256`, and builds and tests zlib in a separate stage. Its base images include Docker Hardened Images from `dhi.io`, which requires a Docker login. `Dockerfile.local` uses public Node and Python base images.

Both standard Compose files build the app locally as `ghcr.io/fgujhrejoanoiu-boop/growth2.0:latest`. MongoDB still uses an external container image. The optional proxy configuration also uses the upstream `growthbook/proxy` image. The app can run with the bundled skills. A separately supplied canonical agent-skills checkout is optional.

## Usage telemetry

Backend usage telemetry and frontend Jitsu and SDK tracking default to disabled. The Compose files default `DISABLE_TELEMETRY` to `true`. Set it to `false` to opt in, or use `enable-with-debug` to opt in with logging. The `debug` mode logs SDK telemetry locally without sending it. Opting in can send data to upstream telemetry endpoints, including `t.growthbook.io` and the configured ingestion host.

The telemetry setting controls usage reporting. Optional integrations, asset downloads, and app feature-configuration fetches have separate network behavior.

## Enterprise code and integrations

The [root license](LICENSE) and the separate enterprise licenses govern their respective code. Enterprise code is present under [back-end](packages/back-end/src/enterprise/LICENSE), [front-end](packages/front-end/enterprise/LICENSE), and [shared](packages/shared/src/enterprise/LICENSE).

The core local app uses MongoDB. External data warehouses, such as BigQuery, Snowflake, Databricks, and Redshift, are optional and connect using configured data sources. AI providers such as OpenAI, Anthropic, xAI, Mistral, and Google AI require their own configuration and may receive requests when those features are used. Those integrations are separate from the JavaScript and Python package install.
