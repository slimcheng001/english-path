const CACHE = "english-path-v18";
const COURSE = "./curriculum/%E9%98%B6%E6%AE%B5%E4%B8%80%E7%AC%AC1%E5%91%A8-%E6%AD%A3%E5%BC%8F%E8%AF%BE%E7%A8%8B%E5%8C%85.md";
const COURSE_2 = "./curriculum/%E9%98%B6%E6%AE%B5%E4%B8%80%E7%AC%AC2%E5%91%A8-%E6%AD%A3%E5%BC%8F%E8%AF%BE%E7%A8%8B%E5%8C%85.md";
const COURSE_3 = "./curriculum/%E9%98%B6%E6%AE%B5%E4%B8%80%E7%AC%AC3%E5%91%A8-%E6%AD%A3%E5%BC%8F%E8%AF%BE%E7%A8%8B%E5%8C%85.md";
const COURSE_4 = "./curriculum/%E9%98%B6%E6%AE%B5%E4%B8%80%E7%AC%AC4%E5%91%A8-%E6%AD%A3%E5%BC%8F%E8%AF%BE%E7%A8%8B%E5%8C%85.md";
const COURSE_5 = "./curriculum/%E9%98%B6%E6%AE%B5%E4%B8%80%E7%AC%AC5%E5%91%A8-%E6%AD%A3%E5%BC%8F%E8%AF%BE%E7%A8%8B%E5%8C%85.md";
const COURSE_6 = "./curriculum/%E9%98%B6%E6%AE%B5%E4%B8%80%E7%AC%AC6%E5%91%A8-%E6%AD%A3%E5%BC%8F%E8%AF%BE%E7%A8%8B%E5%8C%85.md";
const SHELL = [
  "./",
  "./index.html",
  "./styles.css",
  "./app.js",
  "./week.js",
  "./course-hub.js",
  "./manifest.webmanifest",
  "./icons/icon-192.png",
  "./icons/icon-512.png",
  COURSE,
  COURSE_2,
  COURSE_3,
  COURSE_4,
  COURSE_5,
  COURSE_6
];

self.addEventListener("install", event => {
  event.waitUntil(
    caches.open(CACHE)
      .then(cache => cache.addAll(SHELL))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(key => key !== CACHE).map(key => caches.delete(key))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("message", event => {
  if (event.data && event.data.type === "SKIP_WAITING") self.skipWaiting();
});

self.addEventListener("fetch", event => {
  const request = event.request;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  event.respondWith(
    fetch(request)
      .then(response => {
        if (response && response.ok && response.type === "basic") {
          const copy = response.clone();
          caches.open(CACHE).then(cache => cache.put(request, copy));
        }
        return response;
      })
      .catch(() =>
        caches.match(request).then(hit => {
          if (hit) return hit;
          if (request.mode === "navigate") return caches.match("./index.html");
          return caches.match(COURSE).then(course => course || Response.error());
        })
      )
  );
});
