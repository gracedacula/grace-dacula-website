// Sermon, podcast, and events feeds for gracebaptistdacula.com.
// The Sermons page and the home page ask this Worker for recent YouTube videos
// at /api/sermons. The Moments of Hope page asks for the Buzzsprout podcast
// feed at /api/podcast. The Events page and the mobile app read the church
// calendar at /api/events. Every other URL is served from the existing static site.

const CHANNEL_ID = "UCJoJOLxLC_5LtJ1MSISZhig";
const RSS_URL = `https://www.youtube.com/feeds/videos.xml?channel_id=${CHANNEL_ID}`;
const CACHE_SECONDS = 15 * 60;
const DEFAULT_LIMIT = 9;
const MAX_LIMIT = 20;
const FEED_CACHE_KEY = "https://grace-dacula-website.internal/sermons-feed";

// Buzzsprout feed for Moments of Hope. The public address
// feeds.buzzsprout.com/2620344.rss redirects here. Fetching from this Worker
// avoids the browser CORS check that currently fails on that redirect.
const PODCAST_RSS_URL = "https://rss.buzzsprout.com/2620344.rss";
const PODCAST_CACHE_SECONDS = 8 * 60;
const PODCAST_CACHE_KEY = "https://grace-dacula-website.internal/podcast-feed";

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);

    if (url.pathname === "/api/sermons" || url.pathname === "/api/sermons/") {
      return handleSermons(request, ctx);
    }

    if (url.pathname === "/api/podcast" || url.pathname === "/api/podcast/") {
      return handlePodcast(request, ctx);
    }

    if (url.pathname === "/api/events" || url.pathname === "/api/events/") {
      return handleEvents(request, env);
    }

    if (url.pathname === "/sitemap.xml") {
      return serveStaticAsset(request, env, "/sitemap.xml", "application/xml; charset=utf-8");
    }

    if (url.pathname === "/robots.txt") {
      return serveStaticAsset(request, env, "/robots.txt", "text/plain; charset=utf-8");
    }

    if (url.pathname === "/events" || url.pathname === "/events/" || url.pathname === "/events.html") {
      return serveEventsPage(request, env);
    }

    if (url.pathname.startsWith("/api/")) {
      return new Response("Not found", { status: 404 });
    }

    return env.ASSETS.fetch(request);
  },
};

async function handleSermons(request, ctx) {
  if (request.method !== "GET" && request.method !== "HEAD") {
    return jsonResponse({ error: "Method not allowed" }, 405);
  }

  try {
    const videos = await getVideos(ctx);
    const limit = parseLimit(new URL(request.url));
    const body = JSON.stringify(videos.slice(0, limit));
    const headers = {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": `public, max-age=${CACHE_SECONDS}`,
    };

    if (request.method === "HEAD") {
      return new Response(null, { status: 200, headers });
    }

    return new Response(body, { status: 200, headers });
  } catch (err) {
    return jsonResponse({ error: "Could not load sermons" }, 502);
  }
}

async function serveStaticAsset(request, env, pathname, contentType) {
  const assetResponse = await env.ASSETS.fetch(new URL(pathname, request.url));
  if (!assetResponse.ok) {
    return new Response("Not found", { status: 404 });
  }
  const headers = new Headers(assetResponse.headers);
  headers.set("Content-Type", contentType);
  return new Response(assetResponse.body, { status: 200, headers });
}

function eventsJsonLd(data) {
  const address = {
    "@type": "PostalAddress",
    streetAddress: "2980 Old Peachtree Rd NE",
    addressLocality: "Dacula",
    addressRegion: "GA",
    postalCode: "30019",
    addressCountry: "US",
  };
  const days = {
    Sunday: "https://schema.org/Sunday",
    Monday: "https://schema.org/Monday",
    Tuesday: "https://schema.org/Tuesday",
    Wednesday: "https://schema.org/Wednesday",
    Thursday: "https://schema.org/Thursday",
    Friday: "https://schema.org/Friday",
    Saturday: "https://schema.org/Saturday",
  };

  function to24h(start) {
    const match = String(start || "").match(/^(\d{1,2}):(\d{2})\s*(AM|PM)$/i);
    if (!match) return undefined;
    let hour = Number(match[1]);
    const minute = match[2];
    const period = match[3].toUpperCase();
    if (period === "PM" && hour !== 12) hour += 12;
    if (period === "AM" && hour === 12) hour = 0;
    return `${String(hour).padStart(2, "0")}:${minute}:00`;
  }

  const graph = [];
  for (const ev of data.recurring || []) {
    const item = {
      "@type": "Event",
      name: ev.title,
      description: ev.note || ev.title,
      eventSchedule: {
        "@type": "Schedule",
        repeatFrequency: "P1W",
        byDay: days[ev.weekday] || ev.weekday,
        startTime: to24h(ev.start),
        scheduleTimezone: "America/New_York",
      },
      organizer: {
        "@type": "Church",
        name: "Grace Baptist Church of Dacula",
        url: "https://gracebaptistdacula.com/",
      },
      url: "https://gracebaptistdacula.com/events",
    };
    if (ev.format === "online") {
      item.eventAttendanceMode = "https://schema.org/OnlineEventAttendanceMode";
      item.location = { "@type": "VirtualLocation", url: "https://gracebaptistdacula.com/events" };
    } else {
      item.eventAttendanceMode = "https://schema.org/OfflineEventAttendanceMode";
      item.location = {
        "@type": "Place",
        name: "Grace Baptist Church of Dacula",
        address,
      };
    }
    graph.push(item);
  }

  for (const ev of data.special || []) {
    const item = {
      "@type": "Event",
      name: ev.title,
      url: "https://gracebaptistdacula.com/events",
    };
    if (ev.date) item.startDate = ev.date;
    if (ev.note) item.description = ev.note;
    graph.push(item);
  }

  return { "@context": "https://schema.org", "@graph": graph };
}

async function serveEventsPage(request, env) {
  const pageResponse = await env.ASSETS.fetch(new URL("/events.html", request.url));
  if (!pageResponse.ok) return pageResponse;

  let html = await pageResponse.text();
  try {
    const dataResponse = await env.ASSETS.fetch(new URL("/assets/data/events.json", request.url));
    if (dataResponse.ok) {
      const jsonLd = JSON.stringify(eventsJsonLd(await dataResponse.json()));
      const script = `<script type="application/ld+json" id="page-jsonld">${jsonLd}</script>`;
      if (html.includes('id="page-jsonld"')) {
        html = html.replace(/<script type="application\/ld\+json" id="page-jsonld">[\s\S]*?<\/script>/, script);
      } else {
        html = html.replace("</head>", `${script}\n</head>`);
      }
    }
  } catch (_) {
    // Keep the inline JSON-LD already in events.html if the data file cannot be read.
  }

  return new Response(html, {
    status: 200,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "public, max-age=60",
    },
  });
}

async function handleEvents(request, env) {
  if (request.method !== "GET" && request.method !== "HEAD") {
    return jsonResponse({ error: "Method not allowed" }, 405);
  }

  const assetUrl = new URL("/assets/data/events.json", request.url);
  const assetResponse = await env.ASSETS.fetch(assetUrl);
  if (!assetResponse.ok) {
    return jsonResponse({ error: "Could not load events" }, 502);
  }

  const headers = {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "public, max-age=60",
    "Access-Control-Allow-Origin": "*",
  };

  if (request.method === "HEAD") {
    return new Response(null, { status: 200, headers });
  }

  return new Response(await assetResponse.text(), { status: 200, headers });
}

async function handlePodcast(request, ctx) {
  if (request.method !== "GET" && request.method !== "HEAD") {
    return jsonResponse({ error: "Method not allowed" }, 405);
  }

  try {
    const xml = await getPodcastFeed(ctx);
    const headers = {
      "Content-Type": "application/rss+xml; charset=utf-8",
      "Cache-Control": `public, max-age=${PODCAST_CACHE_SECONDS}`,
    };

    if (request.method === "HEAD") {
      return new Response(null, { status: 200, headers });
    }

    return new Response(xml, { status: 200, headers });
  } catch (err) {
    return jsonResponse({ error: "Could not load episodes" }, 502);
  }
}

function parseLimit(url) {
  const raw = url.searchParams.get("limit");
  if (raw == null || raw === "") return DEFAULT_LIMIT;
  const n = Number.parseInt(raw, 10);
  if (!Number.isFinite(n) || n < 1) return DEFAULT_LIMIT;
  return Math.min(n, MAX_LIMIT);
}

async function getVideos(ctx) {
  const cache = caches.default;
  const cached = await cache.match(FEED_CACHE_KEY);
  if (cached) return cached.json();

  const res = await fetch(RSS_URL, {
    headers: { Accept: "application/atom+xml, application/xml, text/xml" },
  });
  if (!res.ok) throw new Error(`YouTube RSS ${res.status}`);

  const videos = parseFeed(await res.text());
  if (!videos.length) throw new Error("No videos in feed");

  const cachedResponse = new Response(JSON.stringify(videos), {
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": `public, max-age=${CACHE_SECONDS}`,
    },
  });
  ctx.waitUntil(cache.put(FEED_CACHE_KEY, cachedResponse));
  return videos;
}

async function getPodcastFeed(ctx) {
  const cache = caches.default;
  const cached = await cache.match(PODCAST_CACHE_KEY);
  if (cached) return cached.text();

  const res = await fetch(PODCAST_RSS_URL, {
    headers: { Accept: "application/rss+xml, application/xml, text/xml" },
  });
  if (!res.ok) throw new Error(`Buzzsprout RSS ${res.status}`);

  const xml = await res.text();
  if (!xml.includes("<rss") && !xml.includes("<item")) {
    throw new Error("Buzzsprout response was not an RSS feed");
  }

  const cachedResponse = new Response(xml, {
    headers: {
      "Content-Type": "application/rss+xml; charset=utf-8",
      "Cache-Control": `public, max-age=${PODCAST_CACHE_SECONDS}`,
    },
  });
  ctx.waitUntil(cache.put(PODCAST_CACHE_KEY, cachedResponse));
  return xml;
}

function parseFeed(xml) {
  const videos = [];
  const entryRe = /<entry>([\s\S]*?)<\/entry>/g;
  let match;

  while ((match = entryRe.exec(xml)) && videos.length < MAX_LIMIT) {
    const block = match[1];
    const videoId =
      firstTag(block, "yt:videoId") ||
      firstTag(block, "id").replace(/^yt:video:/, "");
    const title = decodeXml(firstTag(block, "title") || "Untitled");
    const published = firstTag(block, "published");
    const pubDate = Date.parse(published) || Date.now();

    if (videoId) videos.push({ videoId, title, pubDate });
  }

  return videos;
}

function firstTag(xml, tag) {
  const re = new RegExp(`<${tag}[^>]*>([\\s\\S]*?)</${tag}>`);
  const match = xml.match(re);
  if (!match) return "";
  return match[1].replace(/^<!\[CDATA\[/, "").replace(/\]\]>$/, "").trim();
}

function decodeXml(text) {
  return text
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/&#x([0-9a-fA-F]+);/g, (_, n) => String.fromCharCode(parseInt(n, 16)))
    .replace(/&amp;/g, "&");
}

function jsonResponse(data, status) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
    },
  });
}
