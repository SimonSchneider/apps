// Passes each request on to the app whose address it's for.
export default {
  async fetch(request, env) {
    const { host, pathname } = new URL(request.url);
    const app = env.HOSTS[host];
    if (app) return env[app].fetch(request);
    if (pathname === "/healthz") return health(env);
    return new Response(`No app has the address ${host}. A proxy in front has to pass on the name that people open, in the header Host.\n`, { status: 404 });
  },
};

/** Whether all apps work. */
async function health(env) {
  const failed = [];
  for (const [host, app] of Object.entries(env.HOSTS)) {
    const res = await env[app].fetch(`http://${host}/healthz`).catch(() => undefined);
    await res?.body?.cancel();
    if (!res?.ok) failed.push(app);
  }
  return failed.length > 0 ? new Response(`failed: ${failed.join(", ")}\n`, { status: 500 }) : new Response("ok\n");
}
