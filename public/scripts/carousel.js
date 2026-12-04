const SLIDE_INTERVAL_MS = 4500;
const INITIAL_SLIDE_DELAY_MS = 2500;
const TRANSITION_MS = 650;
const TRANSITION_STYLE = `transform ${TRANSITION_MS}ms cubic-bezier(0.22, 1, 0.36, 1)`;
const SWIPE_THRESHOLD_PX = 40;

// Each card is 46% wide with a 0.75rem gap; index 1 sits centered at 27%..73%.
const REST_TRANSFORM = "translateX(calc(-19% - 0.75rem))";
const NEXT_TRANSFORM = "translateX(calc(-65% - 1.5rem))";

/**
 * Initializes a 3-up center-focused infinite carousel without duplicating HTML.
 * Clones the source items once in memory so both left and right peeks stay
 * populated throughout every slide transition.
 */
export function initMediaCarousel() {
  const container = document.querySelector(".media-placeholder");
  const track = container?.querySelector(".media-track");
  if (!container || !track || track.children.length < 2) return;

  const sourceItems = Array.from(track.children);
  sourceItems.forEach((item) => {
    const clone = item.cloneNode(true);
    clone.setAttribute("aria-hidden", "true");
    if (clone.tagName === "VIDEO") {
      clone.muted = true;
      clone.loop = true;
      clone.playsInline = true;
      clone.autoplay = true;
    }
    track.appendChild(clone);
  });

  // Start with the first HTML item centered (index 1) and the last item peeking left.
  track.prepend(track.lastElementChild);
  track.style.transition = "none";
  track.style.transform = REST_TRANSFORM;

  let isAnimating = false;
  let timerId = null;
  let touchStartX = null;

  function syncVideos() {
    const items = Array.from(track.children);
    items.forEach((item, index) => {
      if (item.tagName !== "VIDEO") return;
      if (index <= 2) {
        item.play().catch(() => {});
      } else {
        item.pause();
      }
    });
  }

  function finishSlide(onComplete) {
    let settled = false;
    let fallbackId = null;

    const settle = () => {
      if (settled) return;
      settled = true;
      track.removeEventListener("transitionend", handleEnd);
      if (fallbackId !== null) window.clearTimeout(fallbackId);
      onComplete();
      isAnimating = false;
      syncVideos();
    };

    const handleEnd = (event) => {
      if (event.target !== track || event.propertyName !== "transform") return;
      settle();
    };

    track.addEventListener("transitionend", handleEnd);
    fallbackId = window.setTimeout(settle, TRANSITION_MS + 100);
  }

  function slideNext() {
    if (isAnimating) return;

    isAnimating = true;
    track.style.transition = TRANSITION_STYLE;
    track.style.transform = NEXT_TRANSFORM;

    finishSlide(() => {
      track.style.transition = "none";
      track.appendChild(track.firstElementChild);
      track.style.transform = REST_TRANSFORM;
      void track.offsetWidth;
    });
  }

  function slidePrev() {
    if (isAnimating) return;

    isAnimating = true;
    track.style.transition = "none";
    track.prepend(track.lastElementChild);
    track.style.transform = NEXT_TRANSFORM;
    void track.offsetWidth;

    track.style.transition = TRANSITION_STYLE;
    track.style.transform = REST_TRANSFORM;

    finishSlide(() => {
      track.style.transition = "none";
    });
  }

  function stopAutoPlay() {
    if (timerId !== null) {
      window.clearInterval(timerId);
      timerId = null;
    }
  }

  function startAutoPlay() {
    stopAutoPlay();
    if (document.hidden) return;
    timerId = window.setTimeout(() => {
      slideNext();
      timerId = window.setInterval(slideNext, SLIDE_INTERVAL_MS);
    }, INITIAL_SLIDE_DELAY_MS);
  }

  container.addEventListener("mouseenter", stopAutoPlay);
  container.addEventListener("mouseleave", startAutoPlay);

  container.addEventListener(
    "touchstart",
    (event) => {
      touchStartX = event.touches[0]?.clientX ?? null;
      stopAutoPlay();
    },
    { passive: true },
  );

  container.addEventListener(
    "touchend",
    (event) => {
      const touchEndX = event.changedTouches[0]?.clientX ?? null;
      if (touchStartX !== null && touchEndX !== null) {
        const deltaX = touchEndX - touchStartX;
        if (Math.abs(deltaX) > SWIPE_THRESHOLD_PX) {
          if (deltaX < 0) slideNext();
          else slidePrev();
        }
      }
      touchStartX = null;
      startAutoPlay();
    },
    { passive: true },
  );

  document.addEventListener("visibilitychange", () => {
    if (document.hidden) stopAutoPlay();
    else startAutoPlay();
  });

  syncVideos();
  startAutoPlay();
}
