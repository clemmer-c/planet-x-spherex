import { useEffect, useRef } from "react";

// Pan/zoom sky map using Aladin Lite v3 (loaded in index.html as window.A).
// SPHEREx has no all-sky tile set (HiPS) yet, so the background is 2MASS; SPHEREx images
// show up in the FramePlayer. Clicking the map picks a new target.
//
// Aladin Lite API reference: https://aladin.cds.unistra.fr/AladinLite/doc/API/
export default function SkyViewer({ target, onPick, onReady }) {
  const containerRef = useRef(null);
  const aladinRef = useRef(null);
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
        // TODO: check the click payload shape against the Aladin Lite version we end up on.
        if (e && Number.isFinite(e.ra) && Number.isFinite(e.dec)) {
          onPickRef.current?.({ ra: e.ra, dec: e.dec });
        }
      });
      aladinRef.current = aladin;
      onReady?.(aladin);
    });
    return () => {
      cancelled = true;
    };
    // Create the viewer once; later target changes are handled below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (aladinRef.current && target) aladinRef.current.gotoRaDec(target.ra, target.dec);
  }, [target]);

  return <div ref={containerRef} className="sky-viewer" aria-label="Sky map" />;
}
