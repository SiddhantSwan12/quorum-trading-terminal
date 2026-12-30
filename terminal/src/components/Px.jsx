import { useEffect, useRef, useState } from 'react';

/** A printed price: flashes once, up or down, when it changes. Colour here repeats the tick direction only. */
export default function Px({ value, dir, children, className = '' }) {
  const prev = useRef(value);
  const [cls, setCls] = useState('');
  useEffect(() => {
    if (value === prev.current) return;
    const up = dir ? dir > 0 : value > prev.current;
    prev.current = value;
    setCls(up ? 'flash-up' : 'flash-down');
    const t = setTimeout(() => setCls(''), 650);
    return () => clearTimeout(t);
  }, [value, dir]);
  return <span className={`px ${cls} ${className}`}>{children}</span>;
}
