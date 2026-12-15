import { CalendarCheck, Phone } from "lucide-react";
import type { TestDrive } from "../../shared/cars.ts";
import { carName, carTrim } from "../lib/format.ts";
import { paintStyle } from "../lib/paint.ts";

export function Home({
  ready,
  testDrive,
  again,
  onCall,
  error,
}: {
  testDrive?: TestDrive;
  again: boolean;
  ready: boolean;
  onCall: () => void;
  error: string | null;
}) {
  return (
    <section className="home">
      <div className="home-brand">
        <h1 className="brand">
          Soniox Cars <span>Palo Alto</span>
        </h1>

        {testDrive && (
          <article
            className="drive-card"
            style={paintStyle(testDrive.car.exteriorColor)}
          >
            {testDrive.car.photo && <img src={testDrive.car.photo} alt="" />}
            <div>
              <p className="drive-card-label">
                <CalendarCheck size={16} aria-hidden /> Your test drive
              </p>
              <strong>{testDrive.when}</strong>
              <span>
                {carName(testDrive.car)}, {carTrim(testDrive.car)}
              </span>
              <span>El Camino Real, Palo Alto. Bring your license.</span>
            </div>
          </article>
        )}

        {error && (
          <p className="home-error" role="alert">
            {error}
          </p>
        )}
      </div>

      <div className="start">
        <button
          type="button"
          className="start-button"
          onClick={onCall}
          disabled={!ready}
          aria-label={again ? "Call Jenna back" : "Call Jenna at Soniox Cars"}
        >
          <Phone aria-hidden />
        </button>
        <p className="start-label" aria-hidden>
          {again ? "Call back" : "Call now"}
        </p>
      </div>
    </section>
  );
}
