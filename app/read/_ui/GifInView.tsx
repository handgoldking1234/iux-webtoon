'use client';
import { useEffect } from 'react';

/** 움직이는 컷(GIF)은 화면에 들어올 때 처음부터 다시 재생해요 — 독자가 도착했을 때 움직임의 시작을 보게 */
export default function GifInView() {
  useEffect(() => {
    if (typeof IntersectionObserver === 'undefined') return;
    const imgs = Array.from(document.querySelectorAll<HTMLImageElement>('img[data-gif]'));
    if (!imgs.length) return;
    const seen = new WeakMap<Element, boolean>();
    const io = new IntersectionObserver((list) => {
      for (const e of list) {
        const im = e.target as HTMLImageElement, was = !!seen.get(im), now = e.isIntersecting && e.intersectionRatio >= 0.35;
        if (now && !was) { const base = (im.dataset.src || im.currentSrc || im.src).split('#')[0]; im.dataset.src = base; im.src = `${base}#${Date.now()}`; }
        if (now !== was && (now || !e.isIntersecting)) seen.set(im, now);
      }
    }, { threshold: [0, 0.35] });
    imgs.forEach((im) => io.observe(im));
    return () => io.disconnect();
  }, []);
  return null;
}
