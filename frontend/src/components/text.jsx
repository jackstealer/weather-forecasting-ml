import { useEffect, useRef, useState } from 'react';

const reduced = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

// True once the element has been on screen.
export function useSeen() {
  const ref = useRef(null);
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) {
        setSeen(true);
        observer.disconnect();
      }
    }, { threshold: 0.3 });
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, []);
  return [ref, seen];
}

// Letters rise through a mask, line by line.
export function MaskRise({ as: Tag = 'h2', lines, className = '' }) {
  const [ref, seen] = useSeen();
  return (
    <Tag ref={ref} className={`rise ${seen ? 'rise-in' : ''} ${className}`} aria-label={lines.join(' ')}>
      {lines.map((line, l) => (
        <span className="rise-line" aria-hidden="true" key={line}>
          {[...line].map((letter, i) => (
            <span key={i} style={{ '--delay': `${l * 60 + i * 26}ms` }}>{letter === ' ' ? '\u00a0' : letter}</span>
          ))}
        </span>
      ))}
    </Tag>
  );
}

const SYMBOLS = '!<>-_/[]{}=+*^?#%&01';
const LOCK = 34; // ms between letters settling

// Random symbols lock into the real text, left to right.
export function Scramble({ text, as: Tag = 'span', className = '' }) {
  const [ref, seen] = useSeen();
  const [shown, setShown] = useState('');

  useEffect(() => {
    if (!seen) return undefined;
    if (reduced()) {
      setShown(text);
      return undefined;
    }
    const start = performance.now();
    const timer = setInterval(() => {
      const locked = Math.floor((performance.now() - start - 160) / LOCK);
      if (locked >= text.length) clearInterval(timer);
      setShown([...text].map((c, i) => (
        i < locked || c === ' ' ? c : SYMBOLS[Math.floor(Math.random() * SYMBOLS.length)]
      )).join(''));
    }, 45);
    return () => clearInterval(timer);
  }, [seen, text]);

  return (
    <Tag ref={ref} className={`scramble ${className}`}>
      <span className="sr-only">{text}</span>
      <span aria-hidden="true">{shown || '\u00a0'}</span>
    </Tag>
  );
}

const DIGITS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9];

// Digits roll to the new value. Columns are keyed from the right so the units stay put.
export function Odometer({ value, decimals = 1, unit = '°C' }) {
  const text = value == null ? '––' : value.toFixed(decimals).replace(/^-(?=0(\.0*)?$)/, '').replace('-', '−');
  const label = value == null ? 'No value yet' : `${text}${unit}`;
  return (
    <span className="odometer">
      <span className="sr-only">{label}</span>
      <span aria-hidden="true" className="odometer-row">
        {[...text].map((c, i) => {
          const fromRight = text.length - i;
          if (!/\d/.test(c)) return <span key={`${fromRight}${c}`}>{c}</span>;
          return (
            <span className="odometer-column" key={fromRight}>
              <span style={{ transform: `translateY(${-c * 10}%)`, transitionDelay: `${i * 70}ms` }}>
                {DIGITS.map((d) => <span key={d}>{d}</span>)}
              </span>
            </span>
          );
        })}
        <span className="odometer-unit">{unit}</span>
      </span>
    </span>
  );
}
