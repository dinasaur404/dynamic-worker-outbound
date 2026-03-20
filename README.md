# Dynamic Worker — Subdomain Routing & Credential Injection

A starter template demonstrating **subdomain-based routing**, **HTTP filtering**, and **credential injection** with [Dynamic Worker Loaders](https://developers.cloudflare.com/workers/runtime-apis/bindings/worker-loader/) on Cloudflare Workers.

Each subdomain gets its own isolated dynamic worker. Outbound requests are intercepted for credential injection — the dynamic worker never sees the secrets.

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/dinasaur404/dynamic-worker-hello-world)

## How it works

```
alice.deenbean.vip  →  Host Worker
                            ↓ extracts "alice"
                      spawns dynamic worker with env.NAME = "alice"
                            ↓
                      returns "Hello from alice's dynamic worker!"

bob.deenbean.vip    →  Host Worker
                            ↓ extracts "bob"
                      spawns dynamic worker with env.NAME = "bob"
                            ↓
                      returns "Hello from bob's dynamic worker!"
```

Each subdomain gets its own isolated worker instance. The subdomain is used as the worker ID, so warm isolates are reused per subdomain.

## Project structure

```
├── src/index.js      # Host worker + OutboundFilter entrypoint
├── wrangler.toml     # Config with wildcard route + worker_loaders binding
└── package.json
```

## Get started

```sh
npm install
npm run dev
# Visit http://localhost:8787 (subdomain routing won't work locally)
```

## Deploy

```sh
npm run deploy
# Then visit alice.deenbean.vip, bob.deenbean.vip, etc.
```

## Code walkthrough

### Subdomain routing

The host worker extracts the subdomain and uses it as both the worker ID (for caching) and the worker's name:

```js
const hostname = new URL(request.url).hostname;
const subdomain = hostname.split(".")[0];

const worker = env.LOADER.get(subdomain, () => ({
  // ...
  env: {
    NAME: subdomain,
  },
}));
```

### Credential injection with OutboundFilter

The `OutboundFilter` class intercepts all `fetch()` calls from dynamic workers:

```js
export class OutboundFilter extends WorkerEntrypoint {
  async fetch(request) {
    const url = new URL(request.url);

    // Block any host that isn't Anthropic
    if (url.hostname !== "api.anthropic.com") {
      return new Response("Blocked: host not allowed", { status: 403 });
    }

    // Inject the API key — the dynamic worker never sees this value
    const authed = new Request(request, {
      headers: {
        ...Object.fromEntries(request.headers),
        "x-api-key": this.env.ANTHROPIC_API_KEY,
        "anthropic-version": "2023-06-01",
      },
    });

    return fetch(authed);
  }
}
```

This pattern is useful when:
- Running untrusted or user-provided code that needs API access
- Preventing credential leakage from sandboxed code
- Restricting which hosts sandboxed code can access

### Key points

| | |
|---|---|
| `env.LOADER.get(subdomain, ...)` | Uses subdomain as worker ID — warm isolates reused per subdomain |
| `env: { NAME: subdomain }` | Passes the subdomain into the dynamic worker's environment |
| `globalOutbound: ctx.exports.OutboundFilter` | Routes all outbound `fetch()` calls through the filter |
| `this.env.ANTHROPIC_API_KEY` | Available in `OutboundFilter` but never passed to dynamic workers |

## Extending this example

### Run different code per subdomain

Store worker code in KV, keyed by subdomain:

```js
const code = await env.WORKER_CODE.get(subdomain);
const worker = env.LOADER.get(subdomain, () => ({
  mainModule: "worker.js",
  modules: { "worker.js": code },
  // ...
}));
```

### Add more allowed hosts

```js
const ALLOWED_HOSTS = ["api.anthropic.com", "api.openai.com"];

if (!ALLOWED_HOSTS.includes(url.hostname)) {
  return new Response("Blocked: host not allowed", { status: 403 });
}
```

### Inject different credentials per host

```js
if (url.hostname === "api.anthropic.com") {
  request.headers.set("x-api-key", this.env.ANTHROPIC_API_KEY);
} else if (url.hostname === "api.openai.com") {
  request.headers.set("Authorization", `Bearer ${this.env.OPENAI_API_KEY}`);
}
```

## Learn more

- [Dynamic Worker Loaders docs](https://developers.cloudflare.com/workers/runtime-apis/bindings/worker-loader/)
- [Service Bindings & RPC](https://developers.cloudflare.com/workers/runtime-apis/bindings/service-bindings/rpc)
- [Cloudflare Workers docs](https://developers.cloudflare.com/workers/)
