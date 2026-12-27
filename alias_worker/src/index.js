// Alias Worker skeleton: blocks admin routes and forwards pathway requests via service binding.
export default {
  async fetch(request) {
    const url = new URL(request.url);
    if (url.pathname.startsWith("/admin") || url.pathname.startsWith("/api/admin")) {
      return new Response("Not found", { status: 404 });
    }
    return new Response("Template stub — not connected to any backend.", { status: 501 });
  },
};
