import { useState, useEffect, useRef } from "react";

// ─── Lazy Image Component ───────────────────────────────────────────────────
export function LazyImage({
  moduleLoader,
  url,
  alt,
  className,
  onClick,
}: {
  moduleLoader?: () => Promise<{ default: string }>;
  url?: string;
  alt: string;
  className?: string;
  onClick?: () => void;
}) {
  const [src, setSrc] = useState<string | null>(null);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) {
          if (url) {
            setSrc(url);
          } else if (moduleLoader) {
            moduleLoader().then((mod) => setSrc(mod.default));
          }
          observer.disconnect();
        }
      },
      { rootMargin: "300px" },
    );
    if (ref.current) observer.observe(ref.current);
    return () => observer.disconnect();
  }, [moduleLoader, url]);

  return (
    <div ref={ref} className={className} onClick={onClick}>
      {src ? (
        <img
          loading="lazy"
          src={src}
          alt={alt}
          className="w-full h-full object-cover"
        />
      ) : (
        <div className="w-full h-full bg-soft animate-pulse" />
      )}
    </div>
  );
}
