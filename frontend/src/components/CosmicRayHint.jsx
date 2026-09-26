import { useI18n } from "../i18n/I18n.jsx";

// How to tell a real moving object from a cosmic-ray hit. SPHEREx's pixels are large enough that
// a single frame can't separate the two (see backend fits_render.DEFECT_FLAGS), so we explain it.
export default function CosmicRayHint() {
  const { rich } = useI18n();
  return <p className="hint">{rich("hint.cosmicRay")}</p>;
}
