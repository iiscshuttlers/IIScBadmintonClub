// The PWA service worker was retired (vite.config.ts: selfDestroying). Remove
// any old app worker still registered from earlier builds, but never the
// Firebase push worker: unregistering it ends the browser's push subscription,
// so web push alerts would stop after every page load.
const isPushWorker = (registration: ServiceWorkerRegistration) => {
  const script =
    registration.active?.scriptURL ?? registration.waiting?.scriptURL ?? registration.installing?.scriptURL ?? "";
  return script.includes("firebase-messaging-sw.js") || registration.scope.includes("firebase-cloud-messaging-push-scope");
};

if ("serviceWorker" in navigator) {
  navigator.serviceWorker
    .getRegistrations()
    .then((registrations) => {
      for (const registration of registrations) {
        if (!isPushWorker(registration)) registration.unregister();
      }
    })
    .catch((err) => {
      console.error("Service worker unregistration failed: ", err);
    });
}

export {};
