// The airports Soniox Air flies to (122). The first ten are its hubs; which
// pairs have nonstop flights is decided in server/schedule.ts (routeExists).
import type { Airport, AirportCode } from "../shared/types.ts";

export const AIRPORTS: Airport[] = [
  { code: "LHR", city: "London", name: "Heathrow", country: "United Kingdom", tz: "Europe/London", lat: 51.47, lon: -0.4543 },
  { code: "CDG", city: "Paris", name: "Charles de Gaulle", country: "France", tz: "Europe/Paris", lat: 49.0097, lon: 2.5479 },
  { code: "FRA", city: "Frankfurt", name: "Frankfurt", country: "Germany", tz: "Europe/Berlin", lat: 50.0379, lon: 8.5622 },
  { code: "AMS", city: "Amsterdam", name: "Schiphol", country: "Netherlands", tz: "Europe/Amsterdam", lat: 52.3105, lon: 4.7683 },
  { code: "IST", city: "Istanbul", name: "Istanbul", country: "Türkiye", tz: "Europe/Istanbul", lat: 41.2753, lon: 28.7519 },
  { code: "DXB", city: "Dubai", name: "Dubai International", country: "United Arab Emirates", tz: "Asia/Dubai", lat: 25.2532, lon: 55.3657 },
  { code: "JFK", city: "New York", name: "John F. Kennedy", country: "United States", tz: "America/New_York", lat: 40.6413, lon: -73.7781 },
  { code: "LAX", city: "Los Angeles", name: "Los Angeles International", country: "United States", tz: "America/Los_Angeles", lat: 33.9416, lon: -118.4085 },
  { code: "SIN", city: "Singapore", name: "Changi", country: "Singapore", tz: "Asia/Singapore", lat: 1.3644, lon: 103.9915 },
  { code: "HND", city: "Tokyo", name: "Haneda", country: "Japan", tz: "Asia/Tokyo", lat: 35.5494, lon: 139.7798 },
  // Beyond the hubs: flown nonstop from the hubs in range, and between neighbours (see schedule.ts).
  { code: "MAD", city: "Madrid", name: "Barajas", country: "Spain", tz: "Europe/Madrid", lat: 40.47, lon: -3.56 },
  { code: "BCN", city: "Barcelona", name: "El Prat", country: "Spain", tz: "Europe/Madrid", lat: 41.30, lon: 2.08 },
  { code: "LIS", city: "Lisbon", name: "Humberto Delgado", country: "Portugal", tz: "Europe/Lisbon", lat: 38.77, lon: -9.13 },
  { code: "FCO", city: "Rome", name: "Fiumicino", country: "Italy", tz: "Europe/Rome", lat: 41.80, lon: 12.25 },
  { code: "MXP", city: "Milan", name: "Malpensa", country: "Italy", tz: "Europe/Rome", lat: 45.63, lon: 8.72 },
  { code: "ZRH", city: "Zurich", name: "Zurich", country: "Switzerland", tz: "Europe/Zurich", lat: 47.46, lon: 8.55 },
  { code: "VIE", city: "Vienna", name: "Vienna International", country: "Austria", tz: "Europe/Vienna", lat: 48.11, lon: 16.57 },
  { code: "MUC", city: "Munich", name: "Munich", country: "Germany", tz: "Europe/Berlin", lat: 48.35, lon: 11.79 },
  { code: "BER", city: "Berlin", name: "Brandenburg", country: "Germany", tz: "Europe/Berlin", lat: 52.37, lon: 13.50 },
  { code: "CPH", city: "Copenhagen", name: "Kastrup", country: "Denmark", tz: "Europe/Copenhagen", lat: 55.62, lon: 12.65 },
  { code: "ARN", city: "Stockholm", name: "Arlanda", country: "Sweden", tz: "Europe/Stockholm", lat: 59.65, lon: 17.92 },
  { code: "OSL", city: "Oslo", name: "Gardermoen", country: "Norway", tz: "Europe/Oslo", lat: 60.19, lon: 11.10 },
  { code: "HEL", city: "Helsinki", name: "Helsinki-Vantaa", country: "Finland", tz: "Europe/Helsinki", lat: 60.32, lon: 24.96 },
  { code: "DUB", city: "Dublin", name: "Dublin", country: "Ireland", tz: "Europe/Dublin", lat: 53.42, lon: -6.27 },
  { code: "EDI", city: "Edinburgh", name: "Edinburgh", country: "United Kingdom", tz: "Europe/London", lat: 55.95, lon: -3.37 },
  { code: "BRU", city: "Brussels", name: "Brussels", country: "Belgium", tz: "Europe/Brussels", lat: 50.90, lon: 4.48 },
  { code: "PRG", city: "Prague", name: "Václav Havel", country: "Czechia", tz: "Europe/Prague", lat: 50.10, lon: 14.26 },
  { code: "WAW", city: "Warsaw", name: "Chopin", country: "Poland", tz: "Europe/Warsaw", lat: 52.17, lon: 20.97 },
  { code: "BUD", city: "Budapest", name: "Ferenc Liszt", country: "Hungary", tz: "Europe/Budapest", lat: 47.44, lon: 19.26 },
  { code: "ATH", city: "Athens", name: "Eleftherios Venizelos", country: "Greece", tz: "Europe/Athens", lat: 37.94, lon: 23.94 },
  { code: "LJU", city: "Ljubljana", name: "Jože Pučnik", country: "Slovenia", tz: "Europe/Ljubljana", lat: 46.22, lon: 14.46 },
  { code: "ZAG", city: "Zagreb", name: "Franjo Tuđman", country: "Croatia", tz: "Europe/Zagreb", lat: 45.74, lon: 16.07 },
  { code: "KEF", city: "Reykjavik", name: "Keflavík", country: "Iceland", tz: "Atlantic/Reykjavik", lat: 63.99, lon: -22.61 },
  { code: "DOH", city: "Doha", name: "Hamad", country: "Qatar", tz: "Asia/Qatar", lat: 25.27, lon: 51.61 },
  { code: "AUH", city: "Abu Dhabi", name: "Zayed International", country: "United Arab Emirates", tz: "Asia/Dubai", lat: 24.43, lon: 54.65 },
  { code: "RUH", city: "Riyadh", name: "King Khalid", country: "Saudi Arabia", tz: "Asia/Riyadh", lat: 24.96, lon: 46.70 },
  { code: "AMM", city: "Amman", name: "Queen Alia", country: "Jordan", tz: "Asia/Amman", lat: 31.72, lon: 35.99 },
  { code: "CAI", city: "Cairo", name: "Cairo International", country: "Egypt", tz: "Africa/Cairo", lat: 30.12, lon: 31.41 },
  { code: "CMN", city: "Casablanca", name: "Mohammed V", country: "Morocco", tz: "Africa/Casablanca", lat: 33.37, lon: -7.59 },
  { code: "JNB", city: "Johannesburg", name: "O. R. Tambo", country: "South Africa", tz: "Africa/Johannesburg", lat: -26.14, lon: 28.24 },
  { code: "CPT", city: "Cape Town", name: "Cape Town International", country: "South Africa", tz: "Africa/Johannesburg", lat: -33.97, lon: 18.60 },
  { code: "NBO", city: "Nairobi", name: "Jomo Kenyatta", country: "Kenya", tz: "Africa/Nairobi", lat: -1.32, lon: 36.93 },
  { code: "ADD", city: "Addis Ababa", name: "Bole", country: "Ethiopia", tz: "Africa/Addis_Ababa", lat: 8.98, lon: 38.80 },
  { code: "LOS", city: "Lagos", name: "Murtala Muhammed", country: "Nigeria", tz: "Africa/Lagos", lat: 6.58, lon: 3.32 },
  { code: "ACC", city: "Accra", name: "Kotoka", country: "Ghana", tz: "Africa/Accra", lat: 5.61, lon: -0.17 },
  { code: "DEL", city: "Delhi", name: "Indira Gandhi", country: "India", tz: "Asia/Kolkata", lat: 28.56, lon: 77.10 },
  { code: "BOM", city: "Mumbai", name: "Chhatrapati Shivaji Maharaj", country: "India", tz: "Asia/Kolkata", lat: 19.09, lon: 72.87 },
  { code: "BLR", city: "Bengaluru", name: "Kempegowda", country: "India", tz: "Asia/Kolkata", lat: 13.20, lon: 77.71 },
  { code: "BKK", city: "Bangkok", name: "Suvarnabhumi", country: "Thailand", tz: "Asia/Bangkok", lat: 13.69, lon: 100.75 },
  { code: "KUL", city: "Kuala Lumpur", name: "Kuala Lumpur International", country: "Malaysia", tz: "Asia/Kuala_Lumpur", lat: 2.75, lon: 101.71 },
  { code: "CGK", city: "Jakarta", name: "Soekarno-Hatta", country: "Indonesia", tz: "Asia/Jakarta", lat: -6.13, lon: 106.66 },
  { code: "DPS", city: "Bali", name: "Ngurah Rai", country: "Indonesia", tz: "Asia/Makassar", lat: -8.75, lon: 115.17 },
  { code: "MNL", city: "Manila", name: "Ninoy Aquino", country: "Philippines", tz: "Asia/Manila", lat: 14.51, lon: 121.02 },
  { code: "SGN", city: "Ho Chi Minh City", name: "Tan Son Nhat", country: "Vietnam", tz: "Asia/Ho_Chi_Minh", lat: 10.82, lon: 106.66 },
  { code: "HAN", city: "Hanoi", name: "Noi Bai", country: "Vietnam", tz: "Asia/Ho_Chi_Minh", lat: 21.22, lon: 105.81 },
  { code: "HKG", city: "Hong Kong", name: "Hong Kong International", country: "Hong Kong", tz: "Asia/Hong_Kong", lat: 22.31, lon: 113.91 },
  { code: "TPE", city: "Taipei", name: "Taoyuan", country: "Taiwan", tz: "Asia/Taipei", lat: 25.08, lon: 121.23 },
  { code: "ICN", city: "Seoul", name: "Incheon", country: "South Korea", tz: "Asia/Seoul", lat: 37.46, lon: 126.44 },
  { code: "KIX", city: "Osaka", name: "Kansai", country: "Japan", tz: "Asia/Tokyo", lat: 34.43, lon: 135.23 },
  { code: "PVG", city: "Shanghai", name: "Pudong", country: "China", tz: "Asia/Shanghai", lat: 31.14, lon: 121.81 },
  { code: "PEK", city: "Beijing", name: "Capital", country: "China", tz: "Asia/Shanghai", lat: 40.08, lon: 116.58 },
  { code: "CMB", city: "Colombo", name: "Bandaranaike", country: "Sri Lanka", tz: "Asia/Colombo", lat: 7.18, lon: 79.88 },
  { code: "MLE", city: "Malé", name: "Velana", country: "Maldives", tz: "Indian/Maldives", lat: 4.19, lon: 73.53 },
  { code: "KTM", city: "Kathmandu", name: "Tribhuvan", country: "Nepal", tz: "Asia/Kathmandu", lat: 27.70, lon: 85.36 },
  { code: "SYD", city: "Sydney", name: "Kingsford Smith", country: "Australia", tz: "Australia/Sydney", lat: -33.95, lon: 151.18 },
  { code: "MEL", city: "Melbourne", name: "Tullamarine", country: "Australia", tz: "Australia/Melbourne", lat: -37.67, lon: 144.84 },
  { code: "BNE", city: "Brisbane", name: "Brisbane", country: "Australia", tz: "Australia/Brisbane", lat: -27.38, lon: 153.12 },
  { code: "PER", city: "Perth", name: "Perth", country: "Australia", tz: "Australia/Perth", lat: -31.94, lon: 115.97 },
  { code: "AKL", city: "Auckland", name: "Auckland", country: "New Zealand", tz: "Pacific/Auckland", lat: -37.01, lon: 174.79 },
  { code: "ORD", city: "Chicago", name: "O'Hare", country: "United States", tz: "America/Chicago", lat: 41.97, lon: -87.91 },
  { code: "SFO", city: "San Francisco", name: "San Francisco International", country: "United States", tz: "America/Los_Angeles", lat: 37.62, lon: -122.38 },
  { code: "MIA", city: "Miami", name: "Miami International", country: "United States", tz: "America/New_York", lat: 25.80, lon: -80.29 },
  { code: "ATL", city: "Atlanta", name: "Hartsfield-Jackson", country: "United States", tz: "America/New_York", lat: 33.64, lon: -84.43 },
  { code: "BOS", city: "Boston", name: "Logan", country: "United States", tz: "America/New_York", lat: 42.37, lon: -71.01 },
  { code: "SEA", city: "Seattle", name: "Seattle-Tacoma", country: "United States", tz: "America/Los_Angeles", lat: 47.45, lon: -122.31 },
  { code: "DFW", city: "Dallas", name: "Dallas/Fort Worth", country: "United States", tz: "America/Chicago", lat: 32.90, lon: -97.04 },
  { code: "DEN", city: "Denver", name: "Denver International", country: "United States", tz: "America/Denver", lat: 39.86, lon: -104.67 },
  { code: "IAD", city: "Washington", name: "Dulles", country: "United States", tz: "America/New_York", lat: 38.95, lon: -77.46 },
  { code: "LAS", city: "Las Vegas", name: "Harry Reid", country: "United States", tz: "America/Los_Angeles", lat: 36.08, lon: -115.15 },
  { code: "PHX", city: "Phoenix", name: "Sky Harbor", country: "United States", tz: "America/Phoenix", lat: 33.43, lon: -112.01 },
  { code: "IAH", city: "Houston", name: "George Bush Intercontinental", country: "United States", tz: "America/Chicago", lat: 29.99, lon: -95.34 },
  { code: "MSP", city: "Minneapolis", name: "Minneapolis-Saint Paul", country: "United States", tz: "America/Chicago", lat: 44.88, lon: -93.22 },
  { code: "DTW", city: "Detroit", name: "Detroit Metropolitan", country: "United States", tz: "America/Detroit", lat: 42.21, lon: -83.35 },
  { code: "PHL", city: "Philadelphia", name: "Philadelphia International", country: "United States", tz: "America/New_York", lat: 39.87, lon: -75.24 },
  { code: "CLT", city: "Charlotte", name: "Charlotte Douglas", country: "United States", tz: "America/New_York", lat: 35.21, lon: -80.94 },
  { code: "MCO", city: "Orlando", name: "Orlando International", country: "United States", tz: "America/New_York", lat: 28.43, lon: -81.31 },
  { code: "SAN", city: "San Diego", name: "San Diego International", country: "United States", tz: "America/Los_Angeles", lat: 32.73, lon: -117.19 },
  { code: "HNL", city: "Honolulu", name: "Daniel K. Inouye", country: "United States", tz: "Pacific/Honolulu", lat: 21.32, lon: -157.92 },
  { code: "YYZ", city: "Toronto", name: "Pearson", country: "Canada", tz: "America/Toronto", lat: 43.68, lon: -79.63 },
  { code: "YVR", city: "Vancouver", name: "Vancouver International", country: "Canada", tz: "America/Vancouver", lat: 49.19, lon: -123.18 },
  { code: "YUL", city: "Montreal", name: "Trudeau", country: "Canada", tz: "America/Toronto", lat: 45.47, lon: -73.74 },
  { code: "MEX", city: "Mexico City", name: "Benito Juárez", country: "Mexico", tz: "America/Mexico_City", lat: 19.44, lon: -99.07 },
  { code: "CUN", city: "Cancún", name: "Cancún International", country: "Mexico", tz: "America/Cancun", lat: 21.04, lon: -86.88 },
  { code: "BOG", city: "Bogotá", name: "El Dorado", country: "Colombia", tz: "America/Bogota", lat: 4.70, lon: -74.15 },
  { code: "LIM", city: "Lima", name: "Jorge Chávez", country: "Peru", tz: "America/Lima", lat: -12.02, lon: -77.11 },
  { code: "GRU", city: "São Paulo", name: "Guarulhos", country: "Brazil", tz: "America/Sao_Paulo", lat: -23.43, lon: -46.47 },
  { code: "GIG", city: "Rio de Janeiro", name: "Galeão", country: "Brazil", tz: "America/Sao_Paulo", lat: -22.81, lon: -43.25 },
  { code: "EZE", city: "Buenos Aires", name: "Ezeiza", country: "Argentina", tz: "America/Argentina/Buenos_Aires", lat: -34.82, lon: -58.54 },
  { code: "SCL", city: "Santiago", name: "Arturo Merino Benítez", country: "Chile", tz: "America/Santiago", lat: -33.39, lon: -70.79 },
  { code: "PTY", city: "Panama City", name: "Tocumen", country: "Panama", tz: "America/Panama", lat: 9.07, lon: -79.38 },
  { code: "GVA", city: "Geneva", name: "Geneva", country: "Switzerland", tz: "Europe/Zurich", lat: 46.24, lon: 6.11 },
  { code: "NCE", city: "Nice", name: "Côte d'Azur", country: "France", tz: "Europe/Paris", lat: 43.66, lon: 7.22 },
  { code: "MAN", city: "Manchester", name: "Manchester", country: "United Kingdom", tz: "Europe/London", lat: 53.36, lon: -2.27 },
  { code: "OTP", city: "Bucharest", name: "Henri Coandă", country: "Romania", tz: "Europe/Bucharest", lat: 44.57, lon: 26.10 },
  { code: "MCT", city: "Muscat", name: "Muscat International", country: "Oman", tz: "Asia/Muscat", lat: 23.59, lon: 58.28 },
  { code: "HKT", city: "Phuket", name: "Phuket International", country: "Thailand", tz: "Asia/Bangkok", lat: 8.11, lon: 98.31 },
  { code: "ALA", city: "Almaty", name: "Almaty", country: "Kazakhstan", tz: "Asia/Almaty", lat: 43.35, lon: 77.04 },
  { code: "TAS", city: "Tashkent", name: "Islam Karimov", country: "Uzbekistan", tz: "Asia/Tashkent", lat: 41.26, lon: 69.28 },
  { code: "SVQ", city: "Seville", name: "Seville", country: "Spain", tz: "Europe/Madrid", lat: 37.42, lon: -5.90 },
  { code: "VCE", city: "Venice", name: "Marco Polo", country: "Italy", tz: "Europe/Rome", lat: 45.51, lon: 12.35 },
  { code: "HAM", city: "Hamburg", name: "Hamburg", country: "Germany", tz: "Europe/Berlin", lat: 53.63, lon: 9.99 },
  { code: "LYS", city: "Lyon", name: "Saint-Exupéry", country: "France", tz: "Europe/Paris", lat: 45.73, lon: 5.08 },
  { code: "SPU", city: "Split", name: "Split", country: "Croatia", tz: "Europe/Zagreb", lat: 43.54, lon: 16.30 },
  { code: "BEG", city: "Belgrade", name: "Nikola Tesla", country: "Serbia", tz: "Europe/Belgrade", lat: 44.82, lon: 20.31 },
  { code: "TBS", city: "Tbilisi", name: "Shota Rustaveli", country: "Georgia", tz: "Asia/Tbilisi", lat: 41.67, lon: 44.95 },
  { code: "CHC", city: "Christchurch", name: "Christchurch", country: "New Zealand", tz: "Pacific/Auckland", lat: -43.49, lon: 172.53 },
  { code: "SJO", city: "San José", name: "Juan Santamaría", country: "Costa Rica", tz: "America/Costa_Rica", lat: 9.99, lon: -84.20 },
  { code: "MBJ", city: "Montego Bay", name: "Sangster", country: "Jamaica", tz: "America/Jamaica", lat: 18.50, lon: -77.91 },
  { code: "AUS", city: "Austin", name: "Austin-Bergstrom", country: "United States", tz: "America/Chicago", lat: 30.19, lon: -97.67 },
  { code: "SLC", city: "Salt Lake City", name: "Salt Lake City International", country: "United States", tz: "America/Denver", lat: 40.79, lon: -111.98 },
  { code: "PDX", city: "Portland", name: "Portland International", country: "United States", tz: "America/Los_Angeles", lat: 45.59, lon: -122.60 },
  { code: "BNA", city: "Nashville", name: "Nashville International", country: "United States", tz: "America/Chicago", lat: 36.12, lon: -86.68 },
];

export const AIRPORT = Object.fromEntries(AIRPORTS.map((a) => [a.code, a])) as Record<AirportCode, Airport>;

/** Other names travelers use for a served airport's city. */
export const AIRPORT_ALIASES: Record<string, AirportCode> = {
  nyc: "JFK",
  "new york city": "JFK",
  "kennedy": "JFK",
  "la": "LAX",
  "l.a.": "LAX",
  tokyo: "HND",
  heathrow: "LHR",
  schiphol: "AMS",
  changi: "SIN",
  "washington dc": "IAD",
  "washington d.c.": "IAD",
  dc: "IAD",
  "denpasar": "DPS",
  "saigon": "SGN",
  "bangalore": "BLR",
  "bombay": "BOM",
  "new delhi": "DEL",
  "peking": "PEK",
  "rio": "GIG",
  "frisco": "SFO",
  "vegas": "LAS",
};

const fold = (s: string) =>
  s
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9. ]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

// Names are matched in English, so one in another script (Дубай, ドバイ) says nothing about where Soniox Air flies.
export { latinScript } from "../shared/traveler-rules.ts";

/** A served airport from what a traveler or the assistant said: code, city, airport name or alias. Null if not served. */
export function resolveAirport(input: string): AirportCode | null {
  const q = fold(input);
  const byCode = AIRPORTS.find((a) => a.code.toLowerCase() === q);
  if (byCode) {
    return byCode.code;
  }
  const exact = AIRPORTS.find((a) => fold(a.city) === q || fold(a.name) === q || fold(`${a.city} ${a.name}`) === q);
  if (exact) {
    return exact.code;
  }
  // Exact names only: "London Gatwick" must not become Heathrow.
  return AIRPORT_ALIASES[q] ?? null;
}
