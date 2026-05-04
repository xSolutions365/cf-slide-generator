/**
 * cf-slides Presentation Configuration
 *
 * Edit these values to customize your presentation behavior.
 * This file is loaded by the reveal.js init script in your HTML.
 *
 * Usage: <script src="../../cf-slides.config.js"></script>
 *        (before reveal.js init script)
 */
window.CF_SLIDES_CONFIG = {

  // ── Navigation arrows ──
  // Show arrow controls on slide edges
  controls: true,

  // Arrow size: 'small' (20px) | 'medium' (30px) | 'large' (42px, reveal default)
  controlsSize: 'small',

  // ── Slide numbers ──
  // false = hidden, 'c/t' = "3/15", 'c' = "3", 'h.v' = "2.1"
  slideNumber: false,

  // Where to show: 'all' | 'speaker' | 'print'
  showSlideNumber: 'all',

  // ── Progress bar ──
  // Show thin progress bar at bottom
  progress: true,

  // ── Transitions ──
  // 'none' | 'fade' | 'slide' | 'convex' | 'concave' | 'zoom'
  transition: 'slide',
  transitionSpeed: 'default',       // 'default' | 'fast' | 'slow'
  backgroundTransition: 'fade',

  // ── Behavior ──
  hash: true,          // Update URL hash on slide change
  history: true,       // Push each slide to browser history
  jumpToSlide: true,   // Enable jump-to-slide (G key)
  loop: false,         // Loop back to first slide after last

  // ── Scaling ──
  // Presentation canvas size (do not change unless you know what you're doing)
  width: 1920,
  height: 1080,
  margin: 0,
  minScale: 0.2,
  maxScale: 2.0,

  // ── Build output ──
  // true  = auto-run `cf-slides build` after generation to produce a standalone
  //         folder (all CSS/JS inlined, images copied) that works anywhere
  // false = development mode only (requires the cf-slide-generator project)
  standalone: true,
};
