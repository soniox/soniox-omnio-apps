import { ChevronDown } from "lucide-react";
import { type ReactNode, useEffect, useId, useRef } from "react";

export function Sheet({
  title,
  subtitle,
  onClose,
  children,
}: {
  title: string;
  subtitle?: string;
  onClose: () => void;
  children: ReactNode;
}) {
  const id = useId();
  const heading = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    const lost =
      !document.activeElement || document.activeElement === document.body;
    if (lost) {
      heading.current?.focus({ preventScroll: true });
    }
  }, []);

  return (
    <section className="sheet" aria-labelledby={id}>
      <header className="sheet-head">
        <div>
          <h2 id={id} ref={heading} tabIndex={-1}>
            {title}
          </h2>
          {subtitle && <p>{subtitle}</p>}
        </div>
        <button
          type="button"
          className="icon-button"
          aria-label="Close panel"
          onClick={onClose}
        >
          <ChevronDown aria-hidden />
        </button>
      </header>
      <div className="sheet-body">{children}</div>
    </section>
  );
}
