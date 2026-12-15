import { ChevronLeft, ChevronRight, ImageOff } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { CarCard } from "../../shared/cars.ts";
import { carName, carTrim, miles, money } from "../lib/format.ts";
import { paintStyle } from "../lib/paint.ts";

const centered = (el: HTMLElement, slide: HTMLElement) =>
  slide.offsetLeft - (el.clientWidth - slide.offsetWidth) / 2;

function nearestSlide(el: HTMLElement) {
  const center = el.scrollLeft + el.clientWidth / 2;
  let best = 0;
  let distance = Number.POSITIVE_INFINITY;
  [...el.children].forEach((child, i) => {
    const slide = child as HTMLElement;
    const d = Math.abs(slide.offsetLeft + slide.offsetWidth / 2 - center);
    if (d < distance) {
      [best, distance] = [i, d];
    }
  });

  return best;
}

export function CarGallery({
  cars,
  onFocus,
  showCar,
}: {
  cars: CarCard[];
  onFocus: (car: CarCard) => void;
  showCar?: { id: number } | null;
}) {
  const track = useRef<HTMLDivElement>(null);
  const prev = useRef<HTMLButtonElement>(null);
  const next = useRef<HTMLButtonElement>(null);
  const [start] = useState(() =>
    Math.max(
      0,
      cars.findIndex((c) => c.id === showCar?.id),
    ),
  );
  const opened = useRef(showCar);
  const [current, setCurrent] = useState(start);
  const [settled, setSettled] = useState(start);
  const [status, setStatus] = useState("");
  const pending = useRef<number | null>(null);
  const shownAt = useRef(performance.now());
  const settledRef = useRef(start);
  const focus = useRef(onFocus);
  focus.current = onFocus;

  const nearest = () => (track.current ? nearestSlide(track.current) : 0);

  const go = (i: number) => {
    const el = track.current;
    const slide = el?.children[i] as HTMLElement | undefined;
    if (!el || !slide) {
      return;
    }
    pending.current = i;
    setCurrent(i);
    el.scrollTo({ left: centered(el, slide) });
  };
  const step = (by: number) =>
    go(
      Math.min(
        cars.length - 1,
        Math.max(0, (pending.current ?? nearest()) + by),
      ),
    );

  useLayoutEffect(() => {
    const el = track.current;
    const slide = el?.children[start] as HTMLElement | undefined;
    if (el && slide) {
      el.scrollTo({ left: centered(el, slide), behavior: "instant" });
    }
    const car = cars[start];
    if (car) {
      focus.current(car);
    }
  }, [cars, start]);

  useEffect(() => {
    const el = track.current;
    if (!el) {
      return;
    }

    let frame = 0;
    const onScroll = () => {
      if (pending.current !== null || frame) {
        return;
      }
      frame = requestAnimationFrame(() => {
        frame = 0;
        setCurrent(nearestSlide(el));
      });
    };
    const onSettle = () => {
      pending.current = null;
      const i = nearestSlide(el);
      setCurrent(i);
      if (i === settledRef.current) {
        return;
      }
      settledRef.current = i;
      setSettled(i);
      setStatus(`Car ${i + 1} of ${cars.length}`);
      const car = cars[i];
      if (car) {
        focus.current(car);
      }
    };

    let debounce: ReturnType<typeof setTimeout> | undefined;
    const onScrollFallback = () => {
      clearTimeout(debounce);
      debounce = setTimeout(onSettle, 120);
    };
    const native = "onscrollend" in window;
    el.addEventListener("scroll", onScroll, { passive: true });
    if (native) {
      el.addEventListener("scrollend", onSettle);
    } else {
      el.addEventListener("scroll", onScrollFallback, { passive: true });
    }

    return () => {
      cancelAnimationFrame(frame);
      clearTimeout(debounce);
      el.removeEventListener("scroll", onScroll);
      el.removeEventListener("scrollend", onSettle);
      el.removeEventListener("scroll", onScrollFallback);
    };
  }, [cars]);

  useEffect(() => {
    const el = track.current;
    const i = showCar ? cars.findIndex((c) => c.id === showCar.id) : -1;
    const slide = el?.children[i] as HTMLElement | undefined;
    if (!el || !slide || showCar === opened.current) {
      return;
    }
    const arriving = performance.now() - shownAt.current < 1000;
    pending.current = arriving ? null : i;
    setCurrent(i);
    el.scrollTo({
      left: centered(el, slide),
      behavior: arriving ? "instant" : "smooth",
    });
  }, [showCar, cars]);

  useEffect(() => {
    const active = document.activeElement;
    if (active === prev.current && settled === 0) {
      next.current?.focus();
    }
    if (active === next.current && settled === cars.length - 1) {
      prev.current?.focus();
    }
  }, [settled, cars.length]);

  if (cars.length === 0) {
    return <p className="gallery-empty">No cars match that right now.</p>;
  }

  return (
    <section
      className="gallery"
      aria-roledescription="carousel"
      aria-label="Matching cars"
      style={paintStyle(cars[current]?.exteriorColor)}
    >
      <div className="gallery-controls">
        <button
          ref={prev}
          type="button"
          className="round-button nav-button"
          aria-label="Previous car"
          disabled={settled === 0}
          onClick={() => step(-1)}
        >
          <ChevronLeft aria-hidden />
        </button>
        <button
          ref={next}
          type="button"
          className="round-button nav-button"
          aria-label="Next car"
          disabled={settled === cars.length - 1}
          onClick={() => step(1)}
        >
          <ChevronRight aria-hidden />
        </button>
      </div>

      {/* biome-ignore lint/a11y/useSemanticElements: carousel pattern, not a form group */}
      <div
        ref={track}
        className="gallery-track"
        // biome-ignore lint/a11y/noNoninteractiveTabindex: scrollers must be focusable
        tabIndex={0}
        role="group"
        aria-label="Cars"
      >
        {cars.map((car, i) => (
          <CarSlide
            key={car.id}
            car={car}
            label={`${i + 1} of ${cars.length}`}
            eager={i === 0}
          />
        ))}
      </div>

      <p className="visually-hidden" role="status" aria-live="polite">
        {status}
      </p>

      <div className="gallery-footer">
        <nav className="gallery-markers" aria-label="Choose a car">
          {cars.map((car, i) => (
            <button
              key={car.id}
              type="button"
              aria-label={`Car ${i + 1}: ${carName(car)}`}
              aria-current={i === current}
              onClick={() => go(i)}
            />
          ))}
        </nav>
        <p className="gallery-hint">Tell Jenna which one you like</p>
      </div>
    </section>
  );
}

function CarSlide({
  car,
  label,
  eager,
}: {
  car: CarCard;
  label: string;
  eager: boolean;
}) {
  let economy = "—";
  if (car.electricRangeMiles) {
    economy = `${car.electricRangeMiles} mi range`;
  } else if (car.mpgCombined) {
    economy = `${car.mpgCombined} mpg`;
  }
  const history = [
    car.owners === 1 ? "1 owner" : `${car.owners} owners`,
    car.accidents === 0
      ? "no accidents"
      : `${car.accidents} accident${car.accidents > 1 ? "s" : ""}`,
  ].join(", ");

  return (
    // biome-ignore lint/a11y/useSemanticElements: carousel slide pattern
    <article
      className="car"
      role="group"
      aria-roledescription="slide"
      aria-label={label}
      style={paintStyle(car.exteriorColor)}
    >
      <div className="car-photo">
        {car.photo ? (
          <img
            src={car.photo}
            alt={`${car.make} ${car.model}`}
            data-car-photo={car.id}
            loading={eager ? "eager" : "lazy"}
            fetchPriority={eager ? "high" : "auto"}
          />
        ) : (
          <span className="no-image">
            <ImageOff aria-hidden /> No image
          </span>
        )}
        {car.certifiedPreOwned && <span className="tag">Certified</span>}
      </div>
      <div className="car-body">
        <div className="car-title">
          <div>
            <h3>{carName(car)}</h3>
            <p>{carTrim(car)}</p>
          </div>
          <p className="car-price">{money(car.price)}</p>
        </div>
        <dl className="specs">
          <div>
            <dt>Mileage</dt>
            <dd>{miles(car.mileage)}</dd>
          </div>
          <div>
            <dt>Drive</dt>
            <dd>{car.drivetrain}</dd>
          </div>
          <div>
            <dt>Engine</dt>
            <dd>{car.horsepower} hp</dd>
          </div>
          <div>
            <dt>Top speed</dt>
            <dd>{car.topSpeedMph} mph</dd>
          </div>
          <div>
            <dt>Economy</dt>
            <dd>{economy}</dd>
          </div>
          <div>
            <dt>Seats</dt>
            <dd>{car.seats}</dd>
          </div>
          <div className="specs-wide">
            <dt>Color</dt>
            <dd>{car.exteriorColor}</dd>
          </div>
          <div className="specs-wide">
            <dt>History</dt>
            <dd>{history}</dd>
          </div>
        </dl>
      </div>
    </article>
  );
}
