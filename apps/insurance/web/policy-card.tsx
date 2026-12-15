import markUrl from "./assets/insuriox-mark-white.svg";

/**
 * An Insuriox policy as a card, in the brand's blues. Decoration only: on the
 * verify screen it fills in as the details come in, on the start screen it
 * shows a sample policy tilted in 3D beside the claim.
 */
export function PolicyCard({
  number,
  name,
  born,
  checking = false,
  className = "",
}: {
  number: string;
  name: string;
  /** A date as YYYY-MM-DD, or empty. */
  born: string;
  checking?: boolean;
  className?: string;
}) {
  const dob = born
    ? new Date(`${born}T12:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })
    : "";
  return (
    <div className={["policy-card", checking ? "is-checking" : "", className].filter(Boolean).join(" ")} aria-hidden>
      <div className="policy-card-top">
        <img src={markUrl} alt="" />
        <span>Car insurance</span>
      </div>
      <strong className="policy-card-number">{number.trim().toUpperCase() || "SI ••• ••••"}</strong>
      <div className="policy-card-bottom">
        <span>
          <small>Policyholder</small>
          {name.trim() || "Your name"}
        </span>
        <span>
          <small>Born</small>
          {dob || "Date of birth"}
        </span>
      </div>
    </div>
  );
}
