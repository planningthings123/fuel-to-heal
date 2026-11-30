function showVersion(text) {
  var el = document.getElementById("app-version");
  if (el) {
    el.textContent = text;
  }
}

function askServiceWorkerForVersion(worker) {
  if (!worker) return;
  worker.postMessage({ type: "GET_VERSION" });
}

if ("serviceWorker" in navigator) {
  navigator.serviceWorker.addEventListener("message", function (event) {
    if (event.data && event.data.type === "VERSION") {
      showVersion("v" + event.data.version);
    }
  });

  var refreshing = false;
  navigator.serviceWorker.addEventListener("controllerchange", function () {
    if (refreshing) return;
    refreshing = true;
    window.location.reload();
  });

  window.addEventListener("load", function () {
    navigator.serviceWorker
      .register("./service-worker.js")
      .then(function (registration) {
        if (navigator.serviceWorker.controller) {
          askServiceWorkerForVersion(navigator.serviceWorker.controller);
        }
        navigator.serviceWorker.ready.then(function (readyRegistration) {
          askServiceWorkerForVersion(readyRegistration.active);
        });
      })
      .catch(function () {
        showVersion("offline build");
      });
  });

  document.addEventListener("visibilitychange", function () {
    if (document.visibilityState === "visible") {
      navigator.serviceWorker.getRegistration().then(function (registration) {
        if (registration) {
          registration.update();
        }
      });
    }
  });
} else {
  showVersion("");
}
