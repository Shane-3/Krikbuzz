// The service worker. It keeps the files of the page on the phone, so that the page opens without a network (B1).
// The network always comes first: an old version is shown only if no new one can be loaded.
declare const self: ServiceWorkerGlobalScope;

const CACHE = "page";
/** A weak network can take a minute to fail. After this time a fan would rather see the page that is kept. */
const PATIENCE_MS = 4_000;

self.addEventListener("install", (event) => {
  event.waitUntil(fetch("/").then(keepPage));
  void self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  const { origin, pathname } = new URL(request.url);
  // The API is never answered from here: an old score must not look like a new one.
  if (request.method !== "GET" || origin !== self.location.origin) return;
  if (request.mode === "navigate" && pathname === "/") event.respondWith(openPage(event));
  // The name of such a file changes with its content, so a kept one is always right.
  else if (pathname.startsWith("/assets/")) event.respondWith(caches.match(request, { ignoreVary: true }).then((kept) => kept ?? fetch(request)));
});

self.addEventListener("push", (event) => {
  event.waitUntil(showWicket());
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  event.waitUntil(showPage());
});

/** The message is empty: it only says that a wicket fell, and the server says which (B3). A browser takes the right to push away if nothing is shown. */
async function showWicket(): Promise<void> {
  const answer = await fetch("/api/matches/demo/wicket", { signal: AbortSignal.timeout(PATIENCE_MS) })
    .then((response) => response.json() as Promise<{ wicket: { text: string; score: string } | null }>)
    .catch(() => null);
  const wicket = answer?.wicket ?? null;
  // One tag, so that a wicket takes the place of the one before it and they do not pile up.
  const options = { body: wicket?.score ?? "Open the match to see who is out.", tag: "wicket", renotify: true, icon: "/icon-192.png" };
  await self.registration.showNotification(wicket === null ? "Wicket" : `Wicket. ${wicket.text}`, options);
}

async function showPage(): Promise<void> {
  const [open] = await self.clients.matchAll({ type: "window" });
  await (open === undefined ? self.clients.openWindow("/") : open.focus());
}

async function openPage(event: FetchEvent): Promise<Response> {
  const loading = fetch(event.request);
  event.waitUntil(loading.then((response) => keepPage(response.clone())).catch(() => undefined));
  const kept = await caches.match("/");
  if (kept === undefined) return loading;
  const tooSlow = new Promise<Response>((resolve) => {
    setTimeout(() => {
      resolve(kept);
    }, PATIENCE_MS);
  });
  return Promise.race([loading.then((response) => (response.ok ? response : kept)), tooSlow]).catch(() => kept);
}

/** Keeps a page and the files it names, and then lets go of those of the version before. */
async function keepPage(page: Response): Promise<void> {
  if (!page.ok) return;
  const cache = await caches.open(CACHE);
  const files = filesIn(await page.clone().text());
  for (const file of files) await keepFile(cache, file);
  for (const style of files.filter((file) => file.endsWith(".css"))) {
    // The Latin letters only. The page has no other text of its own, and the rest is 135 KB.
    const fonts = filesIn((await (await cache.match(style))?.text()) ?? "").filter((file) => file.includes("-latin-wdth-"));
    for (const font of fonts) await keepFile(cache, font);
    files.push(...fonts);
  }
  // Last, so that a page is never kept without its files.
  await cache.put("/", page);
  for (const { url } of await cache.keys()) {
    const { pathname } = new URL(url);
    if (pathname !== "/" && !files.includes(pathname)) await cache.delete(url);
  }
}

function filesIn(text: string): string[] {
  return [...new Set(text.match(/\/assets\/[\w.-]+/g))];
}

async function keepFile(cache: Cache, file: string): Promise<void> {
  if ((await cache.match(file)) === undefined) await cache.add(file);
}

export {};
