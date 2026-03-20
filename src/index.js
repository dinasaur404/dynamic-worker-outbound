import { WorkerEntrypoint } from "cloudflare:workers";

// Outbound interceptor — runs in the host worker's context.
// All fetch() calls from the dynamic worker are routed here.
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

// Host worker
export default {
  async fetch(request, env, ctx) {
    // Extract subdomain from hostname (e.g., "alice" from "alice.deenbean.vip")
    const hostname = new URL(request.url).hostname;
    const subdomain = hostname.split(".")[0];

    // Use subdomain as the worker ID — warm isolates are reused per subdomain
    const worker = env.LOADER.get(subdomain, () => ({
      compatibilityDate: "2026-03-17",
      mainModule: "worker.js",
      modules: {
        "worker.js": `
          export default {
            async fetch(request, env) {
              return new Response("Hello from " + env.NAME + "'s dynamic worker!");
            },
          };
        `,
      },
      // Pass the subdomain name to the dynamic worker
      env: {
        NAME: subdomain,
      },
      // Wire all dynamic worker fetch() calls through OutboundFilter via RPC
      globalOutbound: ctx.exports.OutboundFilter,
    }));

    return worker.getEntrypoint().fetch(request);
  },
};
