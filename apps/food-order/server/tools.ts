// Sunny's tools. All are function tools: the page runs them (web/index.tsx),
// because the menu and the order live in the browser. None reads them back:
// Sunny sees both as the app's state.
import type { Tool } from "../../../shared/server/index.ts";
import { pageCount } from "../shared/order.ts";

const fn = (name: string, description: string, properties: Record<string, unknown> = {}, required: string[] = []): Tool => ({
  type: "function",
  name,
  description,
  parameters: { type: "object", properties, required, additionalProperties: false },
});

const ADD_ON_KINDS = { type: "array", items: { type: "string", enum: ["fries", "sauces", "drinks"] } };

const itemOptions = {
  quantity: { type: "integer", description: "How many, default 1. An order holds at most 20 of any one item, over all its lines" },
  size: { type: "string", enum: ["normal", "large"], description: "Drinks only; default normal" },
  add_ingredients: {
    type: "array",
    items: { type: "string" },
    description: 'Mains only: ingredients from other mains to add, e.g. ["crispy bacon"], each at the extras price (the full list)',
  },
  remove_ingredients: { type: "array", items: { type: "string" }, description: 'Mains only: ingredients left off, e.g. ["tomato"]' },
};

const itemList = {
  type: "array",
  items: {
    type: "object",
    properties: { item: { type: "string", description: 'A main\'s number ("4") or any item id' }, ...itemOptions },
    required: ["item"],
    additionalProperties: false,
  },
};

export const TOOLS: Tool[] = [
  fn(
    "add_items",
    "Add items to the order, in the order the customer said them, as soon as they say them. Anything on the menu: mains, fries, sauces, drinks, with quantities. Returns where the add-ons question stands.",
    {
      items: itemList,
      ask_add_ons: {
        ...ADD_ON_KINDS,
        description:
          "The add-ons still open for the mains in this call (and any earlier main whose question was never answered): the panel opens with exactly these. [] when nothing is open, or no main was ordered.",
      },
    },
    ["items", "ask_add_ons"],
  ),
  fn(
    "update_item",
    "Change a line in the order: quantity (0 takes it out), size, ingredients added or left off (full lists).",
    { line_id: { type: "integer" }, ...itemOptions },
    ["line_id"],
  ),
  fn("remove_item", "Take a line out of the order.", { line_id: { type: "integer" } }, ["line_id"]),
  fn(
    "ask_choice",
    "Show the add-ons panel without adding anything: for a customer who asks what there is (\"which sauces do you have?\"). After ordering a main, use add_items' ask_add_ons instead.",
    { kinds: { ...ADD_ON_KINDS, description: "The add-ons still open: one, two or all three" } },
    ["kinds"],
  ),
  fn(
    "finish_choice",
    "Close the panel with the customer's answer, as soon as they give it. `items`: exactly what they want, with quantities and sizes; it goes into the order. add false: they want nothing. With neither, whatever the customer ticked by hand goes in. After this the add-ons are settled for the mains ordered so far.",
    { items: itemList, add: { type: "boolean", description: "False: close without adding anything" } },
  ),
  fn("show_main", "Highlight a main on screen while you talk about it.", { main_id: { type: "string" } }, ["main_id"]),
  // Only when the mains don't fit on one page: with one page, Sunny would offer to "browse the pages".
  ...(pageCount() > 1
    ? [
        fn(
          "show_menu_page",
          'Turn the page of mains, quietly. The screen says "Say “show more”": "show more", "next" or "scroll" is next (after the last page it goes back to the first), "go back" is previous.',
          { direction: { type: "string", enum: ["next", "previous", "first"] } },
          ["direction"],
        ),
      ]
    : []),
  fn(
    "go_to_payment",
    "Show the card reader, so the customer can pay. Only after you've read the whole order and the total back to them and they've said it's right. Returns the total.",
    {
      order_confirmed: {
        type: "boolean",
        description: "True only if you read the order back in this conversation and the customer then said it's right",
      },
    },
    ["order_confirmed"],
  ),
  fn("end_conversation", "Hang up: after the goodbye, once they've paid or are leaving."),
];
