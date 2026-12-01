export default {
  async fetch(req, env) {
    const cors = {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type, Authorization, X-API-Key, X-Requested-With"
    };
    if (req.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: cors });
    }

    const u = new URL(req.url);
    let path = u.pathname || "/";
    if (path.length > 1 && path.endsWith("/")) path = path.slice(0, -1);

    if (path === "/health" || path === "/") {
      return Response.json(
        { ok: true, service: "corvbo-dumper", v: "0.7.0" },
        { headers: cors }
      );
    }

    if (
      path === "/api/session" ||
      path === "/session" ||
      path === "/api/ingest" ||
      path === "/ingest"
    ) {
      if (req.method !== "POST") {
        return Response.json(
          { ok: false, error: "method" },
          { status: 405, headers: cors }
        );
      }
      let body;
      try {
        body = await req.json();
      } catch (e) {
        return Response.json(
          { ok: false, error: "invalid_json" },
          { status: 400, headers: cors }
        );
      }
      const byUrl = body && body.byUrl ? body.byUrl : null;
      const count = body && body.entries
        ? body.entries.length
        : byUrl
          ? Object.keys(byUrl).length
          : 0;
      const pageUrl = body && body.page ? body.page.url : null;
      const id =
        "sd_" +
        Date.now().toString(36) +
        "_" +
        Math.random().toString(36).slice(2, 8);
      const types = {};
      if (body && body.entries) {
        for (let i = 0; i < body.entries.length; i++) {
          const t = body.entries[i].type || "?";
          types[t] = (types[t] || 0) + 1;
        }
      }
      return Response.json(
        {
          ok: true,
          id: id,
          count: count,
          pageUrl: pageUrl,
          types: types,
          urls: byUrl ? Object.keys(byUrl).length : undefined,
          receivedAt: new Date().toISOString()
        },
        { headers: cors }
      );
    }

    if (path === "/api/dump") {
      let body = {};
      if (req.method === "POST") {
        try {
          body = await req.json();
        } catch (e) {
          return Response.json(
            { ok: false, error: "invalid_json" },
            { status: 400, headers: cors }
          );
        }
      } else if (req.method === "GET") {
        body = {
          url: u.searchParams.get("url"),
          refresh: u.searchParams.get("refresh") === "1"
        };
      } else {
        return Response.json(
          { ok: false, error: "method" },
          { status: 405, headers: cors }
        );
      }
      if (!body.url) {
        return Response.json(
          { ok: false, error: "url_required" },
          { status: 400, headers: cors }
        );
      }
      try {
        const target = new URL(body.url);
        if (target.protocol !== "http:" && target.protocol !== "https:") {
          throw new Error("only_http_https");
        }
        let fetchUrl = target.href;
        if (body.refresh) {
          fetchUrl += (target.search ? "&" : "?") + "_oll=" + Date.now();
        }
        const t0 = Date.now();
        const res = await fetch(fetchUrl, {
          headers: {
            "User-Agent":
              body.ua ||
              "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36"
          },
          redirect: "follow"
        });
        const text = await res.text();
        const headers = {};
        res.headers.forEach(function (v, k) {
          headers[k] = v;
        });
        return Response.json(
          {
            ok: true,
            request: { url: fetchUrl, finalUrl: res.url },
            response: {
              status: res.status,
              headers: headers,
              size: text.length,
              elapsed_ms: Date.now() - t0
            },
            body: text.slice(0, 512000)
          },
          { headers: cors }
        );
      } catch (e) {
        return Response.json(
          { ok: false, error: String(e && e.message ? e.message : e) },
          { status: 502, headers: cors }
        );
      }
    }

    if (path === "/api/replay" && req.method === "POST") {
      let body;
      try {
        body = await req.json();
      } catch (e) {
        return Response.json(
          { ok: false, error: "invalid_json" },
          { status: 400, headers: cors }
        );
      }
      try {
        if (!body.url) throw new Error("url_required");
        const target = new URL(body.url);
        if (target.protocol !== "http:" && target.protocol !== "https:") {
          throw new Error("only_http_https");
        }
        const method = (body.method || "GET").toUpperCase();
        const hdrs = Object.assign(
          { "User-Agent": "Mozilla/5.0" },
          body.headers || {}
        );
        let b;
        if (method !== "GET" && method !== "HEAD") {
          if (typeof body.body === "string") b = body.body;
          else if (body.body != null) b = JSON.stringify(body.body);
        }
        const res = await fetch(target.href, {
          method: method,
          headers: hdrs,
          body: b,
          redirect: "follow"
        });
        const text = await res.text();
        const headers = {};
        res.headers.forEach(function (v, k) {
          headers[k] = v;
        });
        let json = null;
        try {
          json = JSON.parse(text);
        } catch (e) {}
        return Response.json(
          {
            ok: true,
            response: {
              status: res.status,
              headers: headers,
              size: text.length,
              finalUrl: res.url
            },
            body: text.slice(0, 256000),
            json: json
          },
          { headers: cors }
        );
      } catch (e) {
        return Response.json(
          { ok: false, error: String(e && e.message ? e.message : e) },
          { status: 502, headers: cors }
        );
      }
    }

    return Response.json(
      {
        ok: false,
        error: "not_found",
        path: path,
        endpoints: [
          "GET /health",
          "POST /api/session",
          "POST /session",
          "POST /api/dump",
          "POST /api/replay"
        ]
      },
      { status: 404, headers: cors }
    );
  }
};
