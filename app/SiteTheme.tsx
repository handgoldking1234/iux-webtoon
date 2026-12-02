'use client';
import { useEffect, useState } from 'react';
import { usePathname } from 'next/navigation';

/** 밝은 화면 ↔ 어두운 화면 단추. 고른 값은 이 브라우저에 기억해요 (편집기와 같은 'wca-theme')
 *  nav: 첫 화면 위 메뉴 안에 (휴대폰 폭에서는 오른쪽 아래로) · 그 밖: 오른쪽 아래에 떠 있어요 (웹툰 보기 · 편집기는 따로 단추가 있어 숨겨요) */
const isDark = () => {
  const t = document.documentElement.dataset.theme;
  return t ? t === 'dark' : window.matchMedia('(prefers-color-scheme: dark)').matches;
};
export default function SiteTheme({ nav = false }: { nav?: boolean }) {
  const path = usePathname() || '/';
  const [dark, setDark] = useState<boolean | null>(null);
  useEffect(() => {
    setDark(isDark());
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const on = () => { if (!document.documentElement.dataset.theme) setDark(mq.matches); };
    mq.addEventListener?.('change', on);
    return () => mq.removeEventListener?.('change', on);
  }, []);
  if (!nav && (path.startsWith('/read') || path.startsWith('/studio'))) return null;
  const flip = () => {
    const next = !isDark();
    document.documentElement.dataset.theme = next ? 'dark' : 'light';
    try { localStorage.setItem('wca-theme', next ? 'dark' : 'light'); } catch { /* 기억 못 해도 괜찮아요 */ }
    setDark(next);
  };
  const label = dark ? '밝은 화면으로 바꾸기' : '어두운 화면으로 바꾸기';
  return (
    <button type="button" className={nav ? 'thtog nav' : path === '/' ? 'thtog home' : 'thtog'} aria-label={label} title={label} onClick={flip} suppressHydrationWarning>
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        {dark
          ? <><circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" /></>
          : <path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9z" />}
      </svg>
    </button>
  );
}
