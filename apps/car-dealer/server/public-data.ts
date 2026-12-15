import type { Car } from "./data.ts";

const TIMEOUT_MS = 6000;
const HEADERS = {
  "user-agent": "Mozilla/5.0 (compatible; car-dealer-demo/1.0)",
};
const PALO_ALTO = { latitude: 37.4419, longitude: -122.143 };
const MAX_RECALLS = 5;
const MAX_COMPLAINT_TOPICS = 3;

const WEATHER: [number, string][] = [
  [0, "clear skies"],
  [2, "partly cloudy"],
  [3, "overcast"],
  [48, "foggy"],
  [57, "drizzle"],
  [67, "rain"],
  [77, "snow"],
  [82, "rain showers"],
  [86, "snow showers"],
  [99, "thunderstorms"],
];

interface Recall {
  Component: string;
  Summary: string;
  Consequence: string;
  Remedy: string;
}

interface Complaint {
  components: string;
  crash: boolean;
  fire: boolean;
}

interface Rating {
  OverallRating: string;
  OverallFrontCrashRating: string;
  OverallSideCrashRating: string;
  RolloverRating: string;
}

const cache = new Map<string, Promise<unknown>>();

function getJson<T>(url: string): Promise<T> {
  const cached = cache.get(url);
  if (cached) {
    return cached as Promise<T>;
  }
  const request = fetch(url, {
    headers: HEADERS,
    signal: AbortSignal.timeout(TIMEOUT_MS),
  }).then(async (res) => {
    const body = (await res.json().catch(() => null)) as {
      results?: unknown;
      Results?: unknown;
    } | null;
    const hasResults =
      Array.isArray(body?.results) || Array.isArray(body?.Results);
    if (!res.ok && !hasResults) {
      throw new Error(`${new URL(url).hostname} answered ${res.status}`);
    }

    return body as T;
  });
  cache.set(url, request);
  request.catch(() => cache.delete(url));

  return request;
}

const vehicleQuery = (car: Car) =>
  `modelYear=${car.year}&make=${encodeURIComponent(car.make)}&model=${encodeURIComponent(car.model)}`;

const firstSentence = (text: string) => text.split(/(?<=\.)\s/)[0] ?? text;

const stars = (rating?: string) => {
  const n = Number(rating);

  return Number.isInteger(n) && n > 0 ? n : null;
};

async function crashRating(car: Car) {
  const path = `${car.year}/make/${encodeURIComponent(car.make)}/model/${encodeURIComponent(car.model)}`;
  const { Results: versions } = await getJson<{
    Results: { VehicleId: number; VehicleDescription: string }[];
  }>(`https://api.nhtsa.gov/SafetyRatings/modelyear/${path}`);
  const version =
    versions.find((v) => v.VehicleDescription.includes(car.drivetrain)) ??
    versions[0];
  if (!version) {
    return null;
  }
  const { Results } = await getJson<{ Results: Rating[] }>(
    `https://api.nhtsa.gov/SafetyRatings/VehicleId/${version.VehicleId}`,
  );
  const rating = Results[0];
  const overall = stars(rating?.OverallRating);
  if (!rating || overall === null) {
    return null;
  }

  return {
    tested: version.VehicleDescription,
    overall_stars: overall,
    front_crash_stars: stars(rating.OverallFrontCrashRating),
    side_crash_stars: stars(rating.OverallSideCrashRating),
    rollover_stars: stars(rating.RolloverRating),
  };
}

async function recalls(car: Car) {
  const { results } = await getJson<{ results: Recall[] }>(
    `https://api.nhtsa.gov/recalls/recallsByVehicle?${vehicleQuery(car)}`,
  );

  return {
    count: results.length,
    latest: results.slice(0, MAX_RECALLS).map((recall) => ({
      part: recall.Component.toLowerCase(),
      problem: firstSentence(recall.Consequence),
      fix: firstSentence(recall.Remedy),
    })),
  };
}

async function complaints(car: Car) {
  const { results } = await getJson<{ results: Complaint[] }>(
    `https://api.nhtsa.gov/complaints/complaintsByVehicle?${vehicleQuery(car)}`,
  );
  const byPart = new Map<string, number>();
  for (const complaint of results) {
    for (const part of complaint.components.split(",")) {
      const name = part.trim().toLowerCase();
      byPart.set(name, (byPart.get(name) ?? 0) + 1);
    }
  }
  const topics = [...byPart]
    .sort((a, b) => b[1] - a[1])
    .slice(0, MAX_COMPLAINT_TOPICS)
    .map(([part, count]) => ({ part, count }));

  return {
    count: results.length,
    involving_a_crash: results.filter((c) => c.crash).length,
    involving_a_fire: results.filter((c) => c.fire).length,
    most_common: topics,
  };
}

const settle = <T>(promise: Promise<T>) =>
  promise.catch((error: unknown) => ({
    unavailable: error instanceof Error ? error.message : String(error),
  }));

export async function safetyRecord(car: Car) {
  const [rating, recallList, complaintList] = await Promise.all([
    settle(crashRating(car)),
    settle(recalls(car)),
    settle(complaints(car)),
  ]);

  return {
    model: `${car.year} ${car.make} ${car.model}`,
    source: "NHTSA, the US government's road safety agency",
    crash_rating: rating ?? "not crash-tested by NHTSA",
    recalls: recallList,
    owner_complaints: complaintList,
  };
}

const describeWeather = (code: number) =>
  WEATHER.find(([upTo]) => code <= upTo)?.[1] ?? "mixed weather";

export async function paloAltoWeather(date: string) {
  const params = new URLSearchParams({
    latitude: String(PALO_ALTO.latitude),
    longitude: String(PALO_ALTO.longitude),
    daily:
      "weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max",
    temperature_unit: "fahrenheit",
    timezone: "America/Los_Angeles",
    start_date: date,
    end_date: date,
  });
  const { daily } = await getJson<{
    daily: {
      weather_code: number[];
      temperature_2m_max: number[];
      temperature_2m_min: number[];
      precipitation_probability_max: (number | null)[];
    };
  }>(`https://api.open-meteo.com/v1/forecast?${params}`);

  return {
    date,
    sky: describeWeather(daily.weather_code[0] ?? 0),
    high_f: Math.round(daily.temperature_2m_max[0] ?? 0),
    low_f: Math.round(daily.temperature_2m_min[0] ?? 0),
    chance_of_rain_percent: daily.precipitation_probability_max[0] ?? 0,
  };
}

export async function paloAltoWeatherInWords(date: string) {
  const day = await paloAltoWeather(date);
  if (day.chance_of_rain_percent >= 50) {
    return "rainy";
  }

  return day.sky.includes("clear") ? "sunny" : "cloudy";
}
