import { Check, Copy } from "lucide-react";
import { useState } from "react";

/** Made-up details that pass the form's checks, for trying the demo. Along the bottom, outside the app. */
const HINTS = [
  { label: "Name", value: "John Doe", note: "The holder of SI5520417; verifies the policy with the date of birth", plain: true },
  { label: "Date of birth", value: "April 3, 1985", note: "Verifies SI5520417 together with the policy number and name", plain: true },
  { label: "Policy number", value: "SI5520417", note: "John Doe's policy, with his address and 2020 Honda Civic on file" },
  { label: "Other plate", value: "7XRT519", note: "The other car" },
  { label: "Police report", value: "SA364", note: "Any report number works; it's optional" },
];

export function TestHints() {
  const [copied, setCopied] = useState<string | null>(null);

  return (
    <aside className="ins-hints" aria-label="Test details">
      <span className="ins-hints-title">Try it with</span>
      {HINTS.map((h) => (
        <button
          key={h.label}
          type="button"
          className="ins-hint"
          title={`${h.note}. Click to copy.`}
          onClick={() => {
            void navigator.clipboard?.writeText(h.value);
            setCopied(h.label);
            setTimeout(() => setCopied((c) => (c === h.label ? null : c)), 1500);
          }}
        >
          <span>{h.label}</span>
          {"plain" in h ? <strong>{h.value}</strong> : <code>{h.value}</code>}
          {copied === h.label ? <Check aria-label="Copied" /> : <Copy aria-hidden />}
        </button>
      ))}
    </aside>
  );
}
