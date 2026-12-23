import { useEffect, useRef } from "react";

// The square PrintStash Slice logo is "printed" bottom to top in serpentine
// strips, the way a nozzle lays down bricks. Every second strip starts from
// the opposite side, like BrickLayers staggers its layers.
const imageSize = 1024;
const printLeft = 230;
const printWidth = 570;
const printTop = 140;
const printBottom = 910;
const stripCount = 48;
const stripHeight = (printBottom - printTop) / stripCount;
const printMs = 7_000;
const stripOverlap = 3;
const stripMs = (printMs / stripCount) * stripOverlap;
const maxFrameDeltaMs = 34;
const ghostOpacity = 0.1;

// Keep the progress across sign-in remounts within the same page load.
let elapsedMs = 0;

function ease(value: number): number {
  return value * value * (3 - 2 * value);
}

export function AuthLogoArt({ animated = true }: { animated?: boolean }) {
  const clipRef = useRef<SVGClipPathElement>(null);
  const imageRef = useRef<SVGImageElement>(null);
  const nozzleRef = useRef<SVGGElement>(null);

  useEffect(() => {
    const clip = clipRef.current;
    const image = imageRef.current;
    const nozzle = nozzleRef.current;
    if (!clip || !image || !nozzle) return;

    const svgNs = "http://www.w3.org/2000/svg";
    const strips = Array.from({ length: stripCount }, (_, index) => {
      const rect = document.createElementNS(svgNs, "rect");
      rect.setAttribute("x", String(printLeft));
      // Strip 0 is the bottom one; adjacent strips overlap by half a pixel to avoid seams.
      rect.setAttribute("y", String(printBottom - (index + 1) * stripHeight - 0.5));
      rect.setAttribute("height", String(stripHeight + 1));
      rect.setAttribute("width", "0");
      clip.append(rect);
      return rect;
    });

    const desktop = window.matchMedia("(min-width: 1024px)");
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
    let frame: number | undefined;
    let previousTime: number | undefined;

    function stop() {
      if (frame !== undefined) window.cancelAnimationFrame(frame);
      frame = undefined;
      previousTime = undefined;
    }

    function draw(elapsed: number) {
      if (elapsed >= printMs + stripMs) {
        image?.removeAttribute("clip-path");
        nozzle?.setAttribute("visibility", "hidden");
        return;
      }
      image?.setAttribute("clip-path", "url(#auth-logo-clip)");
      let active = -1;
      strips.forEach((rect, index) => {
        const start = (index / stripCount) * printMs;
        const done = Math.max(0, Math.min(1, (elapsed - start) / stripMs));
        const leftToRight = index % 2 === 0;
        const width = ease(done) * printWidth;
        rect.setAttribute("width", String(width));
        rect.setAttribute("x", String(leftToRight ? printLeft : printLeft + printWidth - width));
        if (done > 0 && done < 1) active = index;
      });
      if (active < 0) {
        nozzle?.setAttribute("visibility", "hidden");
        return;
      }
      const done = ease(Math.max(0, Math.min(1, (elapsed - (active / stripCount) * printMs) / stripMs)));
      const x = printLeft + (active % 2 === 0 ? done : 1 - done) * printWidth;
      const y = printBottom - (active + 0.5) * stripHeight;
      nozzle?.setAttribute("transform", `translate(${x} ${y})`);
      nozzle?.removeAttribute("visibility");
    }

    function tick(time: number) {
      frame = undefined;
      if (!desktop.matches) return stop();
      if (reducedMotion.matches) {
        elapsedMs = printMs + stripMs;
      } else if (previousTime !== undefined) {
        elapsedMs = Math.min(
          printMs + stripMs,
          elapsedMs + Math.min(time - previousTime, maxFrameDeltaMs),
        );
      }
      previousTime = time;
      draw(elapsedMs);
      if (elapsedMs < printMs + stripMs) frame = window.requestAnimationFrame(tick);
    }

    function sync() {
      if (!desktop.matches) return stop();
      if (reducedMotion.matches || !animated) elapsedMs = printMs + stripMs;
      if (elapsedMs >= printMs + stripMs) {
        stop();
        draw(elapsedMs);
      } else if (frame === undefined) {
        draw(elapsedMs);
        frame = window.requestAnimationFrame(tick);
      }
    }

    sync();
    desktop.addEventListener("change", sync);
    reducedMotion.addEventListener("change", sync);
    return () => {
      stop();
      desktop.removeEventListener("change", sync);
      reducedMotion.removeEventListener("change", sync);
      for (const rect of strips) rect.remove();
      image.removeAttribute("clip-path");
    };
  }, [animated]);

  return (
    <svg
      className="auth-logo-art pointer-events-none"
      viewBox={`0 0 ${imageSize} ${imageSize}`}
      aria-hidden="true"
      focusable="false"
    >
      <defs>
        <clipPath id="auth-logo-clip" ref={clipRef} />
      </defs>
      <image
        href="/logo-square.jpg"
        width={imageSize}
        height={imageSize}
        opacity={ghostOpacity}
      />
      <image
        ref={imageRef}
        href="/logo-square.jpg"
        width={imageSize}
        height={imageSize}
        clipPath="url(#auth-logo-clip)"
      />
      <g ref={nozzleRef} visibility="hidden">
        <g transform="scale(1.6)">
        <rect x="-10" y="-14" width="20" height="14" rx="3" fill="#2cc4ae" />
        <path d="M-10 0h20l-7 12h-6z" fill="#f39433" />
        <circle r="26" fill="#2cc4ae" opacity="0.18" />
        </g>
      </g>
    </svg>
  );
}
