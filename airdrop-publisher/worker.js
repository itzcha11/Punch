const REPO = "itzcha11/Punch";
const BRANCH = "main";
const ALLOWED_ORIGINS = new Set([
  "https://itzcha11.github.io",
  "http://localhost:5173",
  "http://127.0.0.1:5173"
]);

function response(body, status, origin) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "access-control-allow-origin": origin || "https://itzcha11.github.io",
      "access-control-allow-methods": "POST, OPTIONS",
      "access-control-allow-headers": "content-type",
      "vary": "Origin",
      "cache-control": "no-store"
    }
  });
}

function validWallet(value) {
  return typeof value === "string" && /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(value);
}

function bytesToBase64(bytes) {
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

export default {
  async fetch(request, env) {
    const origin = request.headers.get("Origin") || "";
    if (!ALLOWED_ORIGINS.has(origin)) return response({ error: "Origin not allowed" }, 403, origin);

    if (request.method === "OPTIONS") {
      return new Response(null, {
        status: 204,
        headers: {
          "access-control-allow-origin": origin,
          "access-control-allow-methods": "POST, OPTIONS",
          "access-control-allow-headers": "content-type",
          "access-control-max-age": "86400",
          "vary": "Origin"
        }
      });
    }
    if (request.method !== "POST") return response({ error: "Method not allowed" }, 405, origin);
    if (!env.GITHUB_TOKEN) return response({ error: "GITHUB_TOKEN secret is not configured" }, 500, origin);

    let body;
    try {
      const raw = await request.text();
      if (raw.length > 100_000) return response({ error: "Request too large" }, 413, origin);
      body = JSON.parse(raw);
    } catch {
      return response({ error: "Invalid JSON" }, 400, origin);
    }

    const draw = body?.draw;
    if (!draw || typeof draw !== "object" || !Array.isArray(draw.winners) ||
        draw.winners.length > 100 || !draw.winners.every(w => validWallet(w?.wallet) && ["top", "lower"].includes(w?.pool))) {
      return response({ error: "Invalid draw or winner list" }, 400, origin);
    }
    if (typeof draw.date !== "string" || !Number.isFinite(Date.parse(draw.date)) ||
        typeof draw.seed !== "string" || typeof draw.snapshot !== "string" ||
        !draw.criteria || typeof draw.criteria !== "object") {
      return response({ error: "Draw is missing required metadata" }, 400, origin);
    }

    const api = "https://api.github.com/repos/" + REPO + "/contents/airdrops.json";
    const headers = {
      "authorization": "Bearer " + env.GITHUB_TOKEN,
      "accept": "application/vnd.github+json",
      "x-github-api-version": "2022-11-28",
      "user-agent": "Punch-Airdrop-Publisher"
    };

    // Retry once if another request updates airdrops.json between our read and write.
    for (let attempt = 0; attempt < 2; attempt++) {
      const get = await fetch(api + "?ref=" + BRANCH, { headers });
      if (!get.ok) return response({ error: "Could not read airdrops.json from GitHub", detail: await get.text() }, 502, origin);
      const file = await get.json();
      let current;
      try {
        const decoded = atob((file.content || "").replace(/\s/g, ""));
        const bytes = Uint8Array.from(decoded, c => c.charCodeAt(0));
        current = JSON.parse(new TextDecoder().decode(bytes));
      } catch {
        return response({ error: "Existing airdrops.json is not valid JSON" }, 500, origin);
      }

      current.draws = Array.isArray(current.draws) ? current.draws : [];
      current.excluded = Array.isArray(current.excluded) ? current.excluded : [];
      if (current.draws.some(d => d.id && d.id === draw.id)) {
        return response({ error: "This draw has already been published", duplicate: true }, 409, origin);
      }

      current.draws.push(draw);
      const content = JSON.stringify(current, null, 2) + "\n";
      const encoded = bytesToBase64(new TextEncoder().encode(content));
      const put = await fetch(api, {
        method: "PUT",
        headers: { ...headers, "content-type": "application/json" },
        body: JSON.stringify({
          message: "Publish Punch airdrop draw " + (draw.id || draw.date),
          content: encoded,
          sha: file.sha,
          branch: BRANCH
        })
      });
      if (put.ok) {
        const result = await put.json();
        return response({
          ok: true,
          drawId: draw.id,
          commit: result.commit?.sha || null,
          draws: current.draws,
          excluded: current.excluded
        }, 200, origin);
      }
      if (put.status !== 409 && put.status !== 422) {
        return response({ error: "GitHub could not save airdrops.json", detail: await put.text() }, 502, origin);
      }
    }
    return response({ error: "Airdrops changed concurrently. Please try publishing again." }, 409, origin);
  }
};
