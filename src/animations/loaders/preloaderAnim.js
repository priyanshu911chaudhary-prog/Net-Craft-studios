import gsap from 'gsap';

export const runPreloaderAnim = (refs, onComplete) => {
  const { loadingScreen, counter1, counter2, counter3, digits } = refs;
  let disposed = false;
  let readinessTimer = null;
  const stopWaiting = () => {
    if (readinessTimer !== null) {
      clearInterval(readinessTimer);
      readinessTimer = null;
    }
  };

  // Avoid animated digits and screen wipes when reduced motion is requested.
  // Keep the same bounded readiness contract and disposal behavior.
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    const deadline = performance.now() + 3000;
    readinessTimer = setInterval(() => {
      if (disposed) { stopWaiting(); return; }
      const frameReady = Boolean(document.querySelector('canvas[data-hero-frame-ready="true"]'));
      const fontsReady = !document.fonts || document.fonts.status === 'loaded';
      if ((frameReady && fontsReady) || performance.now() >= deadline) {
        stopWaiting();
        onComplete?.();
      }
    }, 50);
    return () => {
      disposed = true;
      stopWaiting();
    };
  }

  const getScrollDist = (el) => {
    if (!el) return 0;
    const numHeight = el.querySelector('.num')?.clientHeight || 0;
    return -(el.querySelectorAll('.num').length - 1) * numHeight;
  };

  const tl = gsap.timeline({
    onComplete: () => {
      stopWaiting();
      if (!disposed) onComplete?.();
    }
  });

  // The animated counter is decorative, not a byte-progress indicator.
  // Wait for the initial Canvas frame and fonts, not the entire gallery or
  // all 300 desktop animation frames. Bound the extra wait to three seconds.
  tl.to(counter3, { y: () => getScrollDist(counter3), duration: 0.8, ease: 'power4.inOut' }, 0)
    .to(counter2, { y: () => getScrollDist(counter2), duration: 1, ease: 'power4.inOut' }, 0)
    .to(counter1, { y: () => getScrollDist(counter1), duration: 0.4, ease: 'power4.inOut' }, 0.6)
    .addPause(1, () => {
      const deadline = performance.now() + 3000;
      readinessTimer = setInterval(() => {
        if (disposed) { stopWaiting(); return; }
        const frameReady = Boolean(document.querySelector('canvas[data-hero-frame-ready="true"]'));
        const fontsReady = !document.fonts || document.fonts.status === 'loaded';
        if ((frameReady && fontsReady) || performance.now() >= deadline) {
          stopWaiting();
          tl.resume();
        }
      }, 50);
    })
    .to(digits, { top: '-150px', stagger: 0.08, duration: 0.35, ease: 'power4.inOut' }, 1.1)
    .set(loadingScreen, { transformOrigin: 'bottom' }, 1.65)
    .to(loadingScreen, { scaleY: 0, duration: 0.55, ease: 'power3.inOut' }, 1.65);

  return () => {
    disposed = true;
    stopWaiting();
    tl.kill();
  };
};