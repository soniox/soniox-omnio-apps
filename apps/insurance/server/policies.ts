// The insurer's policy system, faked: three policies, each with its holder and
// car on file. A caller is verified by policy number, name and date of birth; what's
// on file then fills in the claim form. The check takes a moment on purpose, to
// show that Omnio keeps talking while a tool runs.
export interface Policy {
  holder: string;
  date_of_birth: string;
  address: string;
  email: string;
  phone: string;
  car: { make: string; model: string; year: string; plate: string; vin: string };
}

export const POLICIES: Record<string, Policy> = {
  SI5520417: {
    holder: "John Doe",
    date_of_birth: "1985-04-03",
    address: "1520 Oak Street, Pasadena, CA 91101",
    email: "john.doe@example.com",
    phone: "+1 626 555 0148",
    car: { make: "Honda", model: "Civic", year: "2020", plate: "8MZK214", vin: "2HGFC2F54LH512345" },
  },
  SI4827193: {
    holder: "Megan Holloway",
    date_of_birth: "1988-06-14",
    address: "88 Juniper Lane, Glendale, CA 91205",
    email: "megan.holloway@example.com",
    phone: "+1 818 555 0193",
    car: { make: "Toyota", model: "Camry", year: "2019", plate: "8KDL482", vin: "4T1B11HK5KU712345" },
  },
  SI3305518: {
    holder: "James Whitaker",
    date_of_birth: "1971-11-02",
    address: "410 Mission Road, South Pasadena, CA 91030",
    email: "james.whitaker@example.com",
    phone: "+1 323 555 0127",
    car: { make: "Volvo", model: "XC60", year: "2021", plate: "9PLM204", vin: "YV4A22RK5M1712345" },
  },
};

const CHECK_MS = 1_200;

export const policyKey = (number: string) => number.toUpperCase().replace(/[\s.-]/g, "");

export type Verification =
  | { verified: true; policy_number: string; policy: Policy }
  | { verified: false; reason: string };

const sameName = (a: string, b: string) => a.toLowerCase().replace(/\s+/g, " ").trim() === b.toLowerCase().replace(/\s+/g, " ").trim();

/**
 * Who's calling: the policy number, the holder's name and date of birth must
 * all match. A failure doesn't say which was wrong.
 */
export async function verifyPolicyholder(number: string, name: string, dateOfBirth: string): Promise<Verification> {
  await new Promise((resolve) => setTimeout(resolve, CHECK_MS));
  const key = policyKey(number);
  if (!/^[A-Z]{2}\d{7}$/.test(key)) {
    return { verified: false, reason: "A policy number is two letters and seven digits." };
  }
  const policy = POLICIES[key];
  if (!policy || !sameName(policy.holder, name) || policy.date_of_birth !== dateOfBirth.trim()) {
    return { verified: false, reason: "That policy number, name and date of birth don't match a policy on file." };
  }

  return { verified: true, policy_number: key, policy };
}
