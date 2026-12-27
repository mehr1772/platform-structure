// Alias Worker: blocks admin routes and forwards pathway/API requests via BACKEND service binding.
export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname.startsWith("/admin") || url.pathname.startsWith("/api/admin")) {
      return new Response("Not found", { status: 404 });
    }
    if (!env?.BACKEND) {
      return new Response("BACKEND service binding not configured.", { status: 501 });
    }
    return env.BACKEND.fetch(request);
  },
};
