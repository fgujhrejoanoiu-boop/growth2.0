# Growth 2.0

Open-source feature flags, experimentation, and product analytics.

<p align="center">
    <a href="https://github.com/fgujhrejoanoiu-boop/growth2.0/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/fgujhrejoanoiu-boop/growth2.0/ci.yml?branch=main" alt="Build Status" height="22"/></a>
    <a href="https://github.com/fgujhrejoanoiu-boop/growth2.0/releases"><img src="https://img.shields.io/github/v/release/fgujhrejoanoiu-boop/growth2.0?color=blue&sort=semver" alt="Release" height="22"/></a>
</p>

Growth 2.0 is a standalone fork of GrowthBook. See the [dependency audit](DEPENDENCY_AUDIT.md) for build inputs and optional integrations.

Build and run this standalone snapshot locally with Docker Compose. On Windows, run these commands in WSL 2 with Docker Desktop's WSL integration enabled.

```sh
git clone https://github.com/fgujhrejoanoiu-boop/growth2.0.git
cd growth2.0

if [ ! -e .env.local ]; then
  (
    umask 077
    printf 'JWT_SECRET=%s\nENCRYPTION_KEY=%s\n' \
      "$(openssl rand -hex 32)" "$(openssl rand -hex 32)" > .env.local
  )
fi

docker compose --env-file .env.local -f docker-compose.local.yml up --build -d
```

Open http://localhost:3000. The API runs on http://localhost:3100. The local stack builds the app from `Dockerfile.local` using public Node and Python base images and keeps MongoDB and uploads in Docker volumes.

For optional email, storage, and authentication settings, see the [environment variable reference](https://docs.growthbook.io/self-host/env). To use the hardened `Dockerfile`, run `docker login dhi.io` and then `docker compose --env-file .env.local up --build -d`. The Compose app image is tagged `ghcr.io/fgujhrejoanoiu-boop/growth2.0:latest`. To include the optional SDK proxy, add `-f docker-compose.proxy.yml` to that Compose command.

![Feature flags screenshot](/features-screenshot.png)

## Our Philosophy

The top 1% of companies spend thousands of hours building their own in-house experimentation, feature flagging, and analytics platforms.
The other 99% are left paying for expensive 3rd party SaaS tools or hacking together unmaintained open source libraries.

We want to give all companies the flexibility and power of a fully-featured in-house platform without needing to build it themselves.

## Major Features

- 🏁 Feature flags with advanced targeting, gradual rollouts, and experiments
- 💻 24 SDKs including [React](https://docs.growthbook.io/lib/react), [Python](https://docs.growthbook.io/lib/python), [Android](https://docs.growthbook.io/lib/kotlin), and [iOS](https://docs.growthbook.io/lib/swift). [View all](https://docs.growthbook.io/lib)
- 🆎 World class experiment stats engine (CUPED, Sequential, Bayesian, Post-Strat, Bandits, SRM checks).
- ❄️ Warehouse Native. Query 11 data sources including BigQuery, Snowflake, and Databricks. [View all](https://docs.growthbook.io/app/datasources).
- 🎯 Flexible SQL-backed metric definitions. Simple conversion rates, ratios, quantiles, and more.
- 📊 Built-in Product Analytics suite to build dashboards and share with your team.
- 📝 Document everything with screenshots, custom meta fields, and Markdown throughout.
- 🔔 Webhooks and a full REST API for building integrations and custom workflows.
- 🤖 MCP server to create features, start experiments, clean up stale flags, and more.

## Documentation and Support

View the [GrowthBook Docs](https://docs.growthbook.io) for info on how to configure and use the platform.

Ask for help or report a bug in the [Growth 2.0 issue tracker](https://github.com/fgujhrejoanoiu-boop/growth2.0/issues).

## Contributors

We ❤️ all contributions, big and small!

Read [CONTRIBUTING.md](/CONTRIBUTING.md) for how to set up your local development environment.

## License

GrowthBook is an Open Core product. The bulk of the code is under the permissive MIT license. There are several directories that are governed under a separate commercial license, the GrowthBook Enterprise License.

View the `LICENSE` file in this repository for the full text and details.
