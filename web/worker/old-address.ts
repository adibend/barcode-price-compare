/**
 * The site's first address (sal-chacham.…workers.dev). People are sent on to the new one; the prices and
 * the version check are still answered here, because Android phones with v1.0.0 read them from this address.
 */
interface OldEnv {
  MAIN: { fetch: (request: Request) => Promise<Response> };
  NEW_NAME: string;
}

const STILL_SERVED = /^\/(data\/|version\.json$)/;

export default {
  async fetch(request: Request, env: OldEnv): Promise<Response> {
    const url = new URL(request.url);
    const target = new URL(url);
    target.hostname = url.hostname.replace(/^[^.]+/, env.NEW_NAME);
    if (STILL_SERVED.test(url.pathname)) return env.MAIN.fetch(new Request(target, request));
    return new Response(null, { status: 302, headers: { location: target.toString() } });
  },
};
