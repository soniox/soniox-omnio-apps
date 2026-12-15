const usd = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
  maximumFractionDigits: 0,
});
const number = new Intl.NumberFormat("en-US");

export const money = (n: number) => usd.format(n);
export const miles = (n: number) => `${number.format(n)} mi`;

export function duration(ms: number) {
  const s = Math.max(0, Math.floor(ms / 1000));
  const mm = String(Math.floor(s / 60)).padStart(2, "0");
  const ss = String(s % 60).padStart(2, "0");

  return `${mm}:${ss}`;
}

export const carName = (car: { make: string; model: string }) =>
  `${car.make} ${car.model}`;

export const carTrim = (car: { year: number; trim: string }) =>
  `${car.year} ${car.trim}`;
