// How to tell a real moving object from a cosmic-ray hit. SPHEREx's pixels are large enough that
// a single frame can't separate the two (see backend fits_render.DEFECT_FLAGS), so we explain it.
export default function CosmicRayHint() {
  return (
    <p className="hint">
      <strong>Tip:</strong> a dot that shows up in only one frame is usually a cosmic ray, a particle from space
      hitting the detector. A real asteroid or comet appears in several frames in a row, moving steadily in one
      direction.
    </p>
  );
}
