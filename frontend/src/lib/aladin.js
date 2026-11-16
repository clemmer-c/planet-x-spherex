// Aladin Lite, the sky map (CDS, Strasbourg; GPL-3, source: https://github.com/cds-astro/aladin-lite).
//
// It used to be loaded from CDS's own server (aladin.cds.unistra.fr), but in November 2026 that
// address started answering "404 Page unavailable" and the map went blank. Now it comes from the
// official npm package (pinned in package.json) and is served by our own site, as a separate file
// loaded only when the map is first shown, so the rest of the page doesn't wait for its 2 MB.
// The sky tiles themselves still come from CDS's tile servers (alasky.cds.unistra.fr).
//
// The other components expect the library as window.A, so it's put there once loaded.

let loading = null;

export function loadAladin() {
  if (!loading) {
    loading = import("aladin-lite").then(async (module) => {
      const A = module.default;
      await A.init;
      window.A = A;
      return A;
    });
    loading.catch(() => {
      loading = null; // let a later attempt try again
    });
  }
  return loading;
}
