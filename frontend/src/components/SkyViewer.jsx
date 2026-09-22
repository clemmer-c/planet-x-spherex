import { useEffect, useRef, useState } from "react";

// Pan/zoom sky map using Aladin Lite v3 (loaded in index.html as window.A).
// SPHEREx has no all-sky tile set (HiPS) yet, so the background is 2MASS; SPHEREx images
// show up in the FramePlayer.
//
// target   { ra, dec } to center on (spot mode)
// onPick   called with { ra, dec } when the map is clicked (spot mode only)
// overlay  { path: [{ra, dec}], current: {ra, dec} } for a moving object: draws its track and
//          where it is in the frame being shown, and keeps the map centered on it
//
// Aladin Lite API reference: https://aladin.cds.unistra.fr/AladinLite/doc/API/
export default function SkyViewer({ target, onPick, onReady, overlay }) {
  const containerRef = useRef(null);
  const aladinRef = useRef(null);
  const layerRef = useRef(null);
  const [ready, setReady] = useState(false);
  const onPickRef = useRef(onPick);
  onPickRef.current = onPick;

  useEffect(() => {
    let cancelled = false;
    const A = window.A;
    if (!A) {
      console.error("Aladin Lite did not load (check the script tag in index.html)");
      return undefined;
    }
    A.init.then(() => {
      if (cancelled || aladinRef.current) return;
      const aladin = A.aladin(containerRef.current, {
        survey: "P/2MASS/color",
        fov: 1.0,
        target: target ? `${target.ra} ${target.dec}` : "M42",
        showCooGrid: false,
      });
      aladin.on("click", (e) => {
        if (e && Number.isFinite(e.ra) && Number.isFinite(e.dec)) onPickRef.current?.({ ra: e.ra, dec: e.dec });
      });
      layerRef.current = A.graphicOverlay({ color: "#ff5050", lineWidth: 2 });
      aladin.addOverlay(layerRef.current);
      aladinRef.current = aladin;
      setReady(true);
      onReady?.(aladin);
    });
    return () => {
      cancelled = true;
    };
    // Create the viewer once; later changes are handled below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (ready && target) aladinRef.current.gotoRaDec(target.ra, target.dec);
  }, [ready, target]);

  useEffect(() => {
    const layer = layerRef.current;
    if (!ready || !layer) return;
    const A = window.A;
    layer.removeAll();
    if (!overlay) return;
    const { path = [], current } = overlay;
    if (path.length > 1) layer.add(A.polyline(path.map((p) => [p.ra, p.dec])));
    if (current) {
      layer.add(A.circle(current.ra, current.dec, 0.06));
      aladinRef.current.gotoRaDec(current.ra, current.dec);
    }
  }, [ready, overlay]);

  return <div ref={containerRef} className="sky-viewer" aria-label="Sky map" />;
}
