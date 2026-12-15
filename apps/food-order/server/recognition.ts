// What Omnio should expect to hear, built from data/menu.json so it
// follows the menu: the product names as terms (so "McSoniox", "Soda Funk" or
// "Bacon Blanket" aren't heard as something else), and the ingredients as
// background text. Nothing is listed twice.
import type { RecognitionContext } from "../../../shared/protocol.ts";
import { EXTRAS, MENU } from "../shared/order.ts";

const unique = (words: string[]) => [...new Set(words)];

export function recognitionContext(): RecognitionContext {
  // "The Slow Jam" is also ordered as "a Slow Jam".
  const mains = MENU.mains.flatMap((m) => [m.name, ...(m.name.startsWith("The ") ? [m.name.slice(4)] : [])]);

  return {
    general: [
      { key: "domain", value: "fast food drive-thru" },
      { key: "topic", value: "ordering burgers, fries and drinks" },
      { key: "business", value: "McSoniox" },
      { key: "agent", value: "Sunny" },
    ],
    text: [
      'A customer in their car orders at the drive-thru screen: burgers by number ("two number 4s") or by name, fries, free sauces, and drinks in normal or large. Then they pay by card.',
      "## Ingredients",
      ...EXTRAS.map((ingredient) => `- ${ingredient}`),
    ].join("\n"),
    terms: unique(["McSoniox", "Sunny", ...mains, MENU.fries.name, ...MENU.dips.map((d) => d.name), ...MENU.drinks.map((d) => d.name)]),
  };
}
