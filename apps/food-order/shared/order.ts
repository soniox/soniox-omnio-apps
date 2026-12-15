// The menu and the order: a list of items (mains, fries, sauces, drinks) in
// the order the customer said them, a question on screen when Sunny asks one
// ("Want fries?", "Which sauces?"), prices, and the checks the agent's tools go
// through. Pure functions, shared by the page and the tests.
import menuJson from "../data/menu.json";
import { InteractionToolError } from "@soniox/client";

export interface Main {
  /** Its number on the menu: regulars order by it ("two number 4s"). */
  number: number;
  id: string;
  name: string;
  description: string;
  price: number;
  /** What's on it (the customer can leave things off). */
  ingredients: string[];
  image: string;
  /** Shown on the card ("Most loved"); customers may order by it. */
  badge?: string;
  badge_tone?: "blue" | "red" | "green";
  /** For the agent only: something to know about this main that the card doesn't say. */
  agent_note?: string;
}
interface Priced {
  id: string;
  name: string;
  price: number;
}
export interface Side extends Priced {
  description?: string;
  image: string;
}
export interface Drink {
  id: string;
  name: string;
  description: string;
  image: string;
  /** What customers call it instead of its name ("a cola"). */
  also_called?: string[];
}
export type DrinkSize = "normal" | "large";
export interface Menu {
  mains_per_page: number;
  mains: Main[];
  /** Any ingredient from another main can go on a main, at this price each. */
  extra_ingredient_price: number;
  fries: Side;
  /** Free. */
  dips: Side[];
  drinks: Drink[];
  drink_sizes: { id: DrinkSize; name: string; volume_l: number; price: number }[];
}

export const MENU = menuJson as Menu;

export type Kind = "main" | "fries" | "dip" | "drink";

/** One line of the order. Lines stay in the order they were first said. */
export interface Item {
  lineId: number;
  kind: Kind;
  id: string;
  quantity: number;
  /** Drinks only. */
  size: DrinkSize | null;
  /** Mains only: ingredients from other mains added (+$1.50 each), and ingredients left off. */
  add: string[];
  remove: string[];
}

/**
 * The add-ons panel on screen: one or more of fries, sauces and drinks, with
 * their options as photos. The ticks are `selected`.
 */
export type ChoiceKind = "fries" | "sauces" | "drinks";
export const CHOICE_KINDS: ChoiceKind[] = ["fries", "sauces", "drinks"];
export interface Choice {
  kinds: ChoiceKind[];
  selected: string[];
  size: DrinkSize;
}

/** idle: no car. ordering: talking. paying: the card reader is shown. paid: thank you. */
export type Stage = "idle" | "ordering" | "paying" | "paid";

export interface OrderState {
  stage: Stage;
  items: Item[];
  choice: Choice | null;
  /** The add-ons question has been asked (and answered) for every main ordered so far. */
  addOnsAsked: boolean;
  /** The page of mains on screen, from 0. */
  page: number;
  nextLineId: number;
  orderNumber: number | null;
  paidAt: string | null;
  declines: number;
}

export const EMPTY: OrderState = {
  stage: "idle",
  items: [],
  choice: null,
  addOnsAsked: false,
  page: 0,
  nextLineId: 1,
  orderNumber: null,
  paidAt: null,
  declines: 0,
};

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
/** "the most loved one" → "most loved". */
const bare = (s: string) =>
  norm(s)
    .replace(/^(the|our|a|an|some) /, "")
    .replace(/ (one|burger)$/, "")
    .replace(/s$/, "");

/** By number ("4", "number 4", "#4"), id, name, or what its badge says ("the original", "most loved"). */
export function findMain(idOrName: string | number): Main | undefined {
  const key = bare(String(idOrName));
  const num = key.match(/^(?:number |no |num )?(\d+)$/);
  if (num) return MENU.mains.find((m) => m.number === Number(num[1]));
  return (
    MENU.mains.find((m) => bare(m.id) === key || bare(m.name) === key) ??
    MENU.mains.find((m) => m.badge && bare(m.badge) === key)
  );
}

const byName = <T extends { id: string; name: string }>(list: T[], s: string) => {
  const key = bare(s);
  return list.find((x) => bare(x.id) === key || bare(x.name) === key || bare(x.name).includes(key) || key.includes(bare(x.name)));
};
export const findDip = (s: string) => byName(MENU.dips, s);
export const findDrink = (s: string) =>
  MENU.drinks.find((d) => d.also_called?.some((alias) => bare(alias) === bare(s))) ?? byName(MENU.drinks, s);

/** Every ingredient on the menu: any of them can be added to a main that doesn't have it. */
export const EXTRAS: string[] = [...new Set(MENU.mains.flatMap((m) => m.ingredients))];

/** "Two beef patties" and "beef patty", "crispy bacon" and "bacon" are the same thing; "fake beef patty" isn't. */
const MODIFIERS = new Set(["a", "an", "the", "some", "more", "double", "two", "extra", "crispy", "smashed", "grilled", "thick", "cut"]);
function core(s: string): string {
  const words = norm(s).split(" ").filter(Boolean);
  while (words.length > 1 && MODIFIERS.has(words[0])) words.shift();
  const last = words.pop() ?? "";
  const single = last.endsWith("ies") ? `${last.slice(0, -3)}y` : last.endsWith("s") && !last.endsWith("ss") ? last.slice(0, -1) : last;
  return [...words, single].join(" ");
}

/** An ingredient from the menu, by what the customer called it ("bacon" → "crispy bacon"). */
export function findExtra(s: string): string | undefined {
  const key = core(s);
  return EXTRAS.find((e) => norm(e) === norm(s)) ?? EXTRAS.find((e) => core(e) === key) ?? EXTRAS.find((e) => core(e).includes(key));
}

const onMain = (main: Main, ingredient: string) => main.ingredients.some((i) => core(i) === core(ingredient));
export const drinkSize = (id: DrinkSize) => MENU.drink_sizes.find((s) => s.id === id)!;
const isFries = (s: string) => {
  const key = norm(s).replace(/^(the|some|a|an) /, "").replace(/^(an? )?(order|portion) of /, "");
  return ["fries", "fry", "golden fries", "french fries", "chips", norm(MENU.fries.id)].includes(key);
};

/** Anything on the menu, by number, id or name. */
export function findAny(s: string): { kind: Kind; id: string; name: string } | undefined {
  const main = findMain(s);
  if (main) return { kind: "main", id: main.id, name: main.name };
  if (isFries(s)) return { kind: "fries", id: MENU.fries.id, name: MENU.fries.name };
  const dip = findDip(s);
  if (dip) return { kind: "dip", id: dip.id, name: dip.name };
  const drink = findDrink(s);
  if (drink) return { kind: "drink", id: drink.id, name: drink.name };
  return undefined;
}

export const money = (n: number) => `$${n.toFixed(2)}`;
const cents = (n: number) => Math.round(n * 100) / 100;

export const pageCount = () => Math.max(1, Math.ceil(MENU.mains.length / MENU.mains_per_page));
export const mainsOnPage = (page: number) => MENU.mains.slice(page * MENU.mains_per_page, (page + 1) * MENU.mains_per_page);
export const pageOf = (mainId: string) => Math.floor(MENU.mains.findIndex((m) => m.id === mainId) / MENU.mains_per_page);

export function itemName(item: Pick<Item, "kind" | "id">): string {
  if (item.kind === "main") return findMain(item.id)?.name ?? item.id;
  if (item.kind === "fries") return MENU.fries.name;
  if (item.kind === "dip") return findDip(item.id)?.name ?? item.id;
  return findDrink(item.id)?.name ?? item.id;
}

export function unitPrice(item: Item): number {
  if (item.kind === "main") {
    const main = findMain(item.id);
    return cents((main?.price ?? 0) + item.add.length * MENU.extra_ingredient_price);
  }
  if (item.kind === "fries") return MENU.fries.price;
  if (item.kind === "dip") return findDip(item.id)?.price ?? 0;
  return drinkSize(item.size ?? "normal").price;
}

export const lineTotal = (item: Item) => cents(unitPrice(item) * item.quantity);
export const orderTotal = (items: Item[]) => cents(items.reduce((s, i) => s + lineTotal(i), 0));
export const itemCount = (items: Item[]) => items.reduce((s, i) => s + i.quantity, 0);

/** "Large", "no tomato", "+ Crispy bacon": what the order list shows under a line. */
export function itemOptions(item: Item): string[] {
  return [
    ...(item.size ? [drinkSize(item.size).name] : []),
    ...item.remove.map((r) => `no ${r}`),
    ...item.add.map((name) => `+ ${name[0].toUpperCase()}${name.slice(1)}`),
  ];
}

export interface ItemArgs {
  item?: unknown;
  quantity?: unknown;
  size?: unknown;
  add_ingredients?: unknown;
  /** Older name for add_ingredients. */
  add_toppings?: unknown;
  remove_ingredients?: unknown;
}

const list = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string" && x.trim() !== "") : []);
const same = (a: string[], b: string[]) => a.length === b.length && a.every((x) => b.includes(x));

/** Options for one item, checked; throws a sentence Omnio can act on. */
function options(kind: Kind, id: string, args: ItemArgs, current?: Item) {
  let size = current?.size ?? null;
  if (kind === "drink") {
    if (typeof args.size === "string" && args.size) {
      const s = norm(args.size) === "regular" || norm(args.size) === "medium" ? "normal" : (norm(args.size) as DrinkSize);
      if (!MENU.drink_sizes.some((x) => x.id === s)) throw new InteractionToolError("Drinks come in normal or large.");
      size = s;
    }
    size ??= "normal";
  }
  let add = current?.add ?? [];
  let remove = current?.remove ?? [];
  const main = kind === "main" ? findMain(id) : undefined;
  const adding = args.add_ingredients ?? args.add_toppings;
  if (!main && (list(adding).length || list(args.remove_ingredients).length)) {
    throw new InteractionToolError("Adding or leaving off ingredients is for mains only.");
  }
  if (main && adding !== undefined) {
    add = [
      ...new Set(
        list(adding).map((t) => {
          const extra = findExtra(t);
          if (!extra) throw new InteractionToolError(`There's no "${t}" on any of our burgers. Extras come from the other burgers: ${EXTRAS.join(", ")}.`);
          if (onMain(main, extra)) throw new InteractionToolError(`${main.name} already has ${extra}. Only ingredients it doesn't have can be added.`);
          return extra;
        }),
      ),
    ];
  }
  if (main && args.remove_ingredients !== undefined) {
    remove = [
      ...new Set(
        list(args.remove_ingredients).map((r) => {
          const match = main.ingredients.find((i) => norm(i) === norm(r) || norm(i).includes(norm(r)) || norm(r).includes(norm(i)));
          if (!match) throw new InteractionToolError(`${main.name} has no "${r}". It has: ${main.ingredients.join(", ")}.`);
          return match;
        }),
      ),
    ];
  }
  return { size, add, remove };
}

/** The most of any one item an order holds, over all its lines (two batches of 20 ketchup are still 40). */
export const MAX_OF_ONE = 20;

function quantityOf(v: unknown, fallback = 1) {
  const q = v === undefined || v === null ? fallback : Number(v);
  if (!Number.isInteger(q) || q < 1 || q > MAX_OF_ONE) {
    throw new InteractionToolError(`Quantity must be a whole number from 1 to ${MAX_OF_ONE}: an order holds at most ${MAX_OF_ONE} of any one item.`);
  }
  return q;
}

/** How many of an item the order holds, over all its lines (sizes and options included). */
const countOf = (items: Item[], id: string, except?: number) =>
  items.reduce((n, i) => (i.id === id && i.lineId !== except ? n + i.quantity : n), 0);

/** The sentence for an item that would go over `MAX_OF_ONE`: what's there, and what Sunny can offer. */
function tooMany(name: string, have: number) {
  const room = MAX_OF_ONE - have;
  return (
    `They already have ${have}× ${name}, and an order holds at most ${MAX_OF_ONE} of any one item. ` +
    (room > 0 ? `Tell them; you can add up to ${room} more.` : "Tell them that's the most they can have.")
  );
}

/**
 * Add items in the order they were said, each at the end of the list. The same
 * item with the same options right after itself joins that line (2× …), so
 * the list always reads in the order things were ordered. If one entry is
 * wrong, nothing is added.
 */
export function addItems(state: OrderState, entries: unknown): { state: OrderState; added: Item[] } {
  if (!Array.isArray(entries) || entries.length === 0) throw new InteractionToolError("Give at least one item.");
  let items = [...state.items];
  let nextLineId = state.nextLineId;
  const added: Item[] = [];
  for (const raw of entries as ItemArgs[]) {
    if (Number(raw.quantity) === 0) continue; // "no sauces" sent as quantity 0: none of it
    const found = findAny(String(raw.item ?? ""));
    if (!found) throw new InteractionToolError(`There's no "${String(raw.item)}" on the menu. Nothing was added.`);
    let q: number;
    let opts: ReturnType<typeof options>;
    try {
      q = quantityOf(raw.quantity);
      opts = options(found.kind, found.id, raw);
    } catch (e) {
      throw new InteractionToolError(`${(e as Error).message} Nothing was added.`);
    }
    const have = countOf(items, found.id);
    if (have + q > MAX_OF_ONE) throw new InteractionToolError(`${tooMany(found.name, have)} Nothing was added.`);
    const last = items.at(-1);
    const match =
      last && last.kind === found.kind && last.id === found.id && last.size === opts.size && same(last.add, opts.add) && same(last.remove, opts.remove)
        ? last
        : undefined;
    if (match) {
      const merged = { ...match, quantity: match.quantity + q };
      items = items.map((i) => (i.lineId === match.lineId ? merged : i));
      added.push(merged);
    } else {
      const item: Item = { lineId: nextLineId++, kind: found.kind, id: found.id, quantity: q, ...opts };
      items.push(item);
      added.push(item);
    }
  }
  const newMain = added.some((i) => i.kind === "main");
  return { state: { ...state, items, nextLineId, addOnsAsked: newMain ? false : state.addOnsAsked }, added };
}

/** Change a line: quantity (0 takes it out), size, toppings or what's left off (full lists). */
export function updateItem(state: OrderState, lineId: number, args: ItemArgs): OrderState {
  const current = state.items.find((i) => i.lineId === lineId);
  if (!current) throw new InteractionToolError(`There's no line ${lineId} in the order.`);
  if (Number(args.quantity) === 0) return removeItem(state, lineId);
  const item: Item = { ...current, quantity: quantityOf(args.quantity, current.quantity), ...options(current.kind, current.id, args, current) };
  const others = countOf(state.items, current.id, lineId);
  if (others + item.quantity > MAX_OF_ONE) {
    throw new InteractionToolError(`${tooMany(itemName(current), others + current.quantity)} Nothing was changed.`);
  }
  return { ...state, items: state.items.map((i) => (i.lineId === lineId ? item : i)) };
}

export function removeItem(state: OrderState, lineId: number): OrderState {
  if (!state.items.some((i) => i.lineId === lineId)) throw new InteractionToolError(`There's no line ${lineId} in the order.`);
  return { ...state, items: state.items.filter((i) => i.lineId !== lineId) };
}

/** The options one part of the panel offers. */
export function choiceOptions(kind: ChoiceKind): { id: string; name: string; image: string; price: number | null }[] {
  if (kind === "fries") return [{ id: MENU.fries.id, name: MENU.fries.name, image: MENU.fries.image, price: MENU.fries.price }];
  if (kind === "sauces") return MENU.dips.map((d) => ({ id: d.id, name: d.name, image: d.image, price: d.price }));
  return MENU.drinks.map((d) => ({ id: d.id, name: d.name, image: d.image, price: null }));
}

const ITEM_KIND = { fries: "fries", sauces: "dip", drinks: "drink" } as const;

function choiceIds(kinds: ChoiceKind[], selected: unknown): string[] {
  const wanted: string[] = kinds.map((k) => ITEM_KIND[k]);
  return [
    ...new Set(
      list(selected).map((s) => {
        const found = findAny(s);
        if (!found || !wanted.includes(found.kind)) {
          const shown = kinds.flatMap((k) => choiceOptions(k).map((o) => o.name)).join(", ");
          throw new InteractionToolError(`"${s}" isn't on the panel. It shows: ${shown}. For anything else, use add_items.`);
        }
        return found.id;
      }),
    ),
  ];
}

/** Put the add-ons panel on screen with the given parts: one, two or all three of "fries", "sauces", "drinks". */
export function askChoice(state: OrderState, kinds: unknown): OrderState {
  const asked = (Array.isArray(kinds) ? kinds : [kinds]).map((k) => (k === "dips" ? "sauces" : k));
  const shown = CHOICE_KINDS.filter((k) => asked.includes(k));
  if (shown.length === 0) throw new InteractionToolError('kinds: one or more of "fries", "sauces", "drinks".');
  return { ...state, choice: { kinds: shown, selected: [], size: "normal" } };
}

export interface ChoiceArgs {
  /** Ticks, while they're still choosing. */
  selected?: unknown;
  size?: unknown;
  /** finish: exactly what goes into the order, as for addItems. */
  items?: unknown;
  add?: unknown;
}

/** Tick options on the panel as the customer names them (the full list). */
export function setChoice(state: OrderState, args: ChoiceArgs): OrderState {
  const choice = state.choice;
  if (!choice) throw new InteractionToolError("The panel isn't on screen. Use ask_choice first, or add_items.");
  const selected = args.selected === undefined ? choice.selected : choiceIds(choice.kinds, args.selected);
  let size = choice.size;
  if (typeof args.size === "string" && args.size) {
    if (!MENU.drink_sizes.some((s) => s.id === args.size)) throw new InteractionToolError("Drinks come in normal or large.");
    size = args.size as DrinkSize;
  }
  return { ...state, choice: { ...choice, selected, size } };
}

/**
 * Close the panel. With `items`, exactly those go into the order (quantities
 * and sizes as said); without, one of each ticked option; with add false,
 * nothing. Either way the add-ons question is now settled for the mains so far.
 */
export function finishChoice(state: OrderState, args: ChoiceArgs = {}): { state: OrderState; added: Item[]; ticked: string[] } {
  if (!state.choice) throw new InteractionToolError("The panel isn't on screen. Use add_items.");
  const shown = state.choice.kinds.flatMap((k) => choiceOptions(k).map((o) => o.id));
  const settle = (st: OrderState): OrderState => ({ ...st, choice: null, addOnsAsked: true });
  if (args.add === false) return { state: settle(state), added: [], ticked: [] };

  if (Array.isArray(args.items) && args.items.length > 0) {
    const r = addItems({ ...state, choice: null }, args.items);
    return { state: settle(r.state), added: r.added, ticked: shown.filter((id) => r.added.some((i) => i.id === id)) };
  }
  const choice = setChoice(state, args).choice!;
  const ids = shown.filter((id) => choice.selected.includes(id)); // menu order, whatever order they were ticked in
  if (ids.length === 0) return { state: settle(state), added: [], ticked: [] };
  const r = addItems(
    { ...state, choice: null },
    ids.map((id) => ({ item: id, ...(findAny(id)?.kind === "drink" ? { size: choice.size } : {}) })),
  );
  return { state: settle(r.state), added: r.added, ticked: ids };
}

/**
 * The order to read back: identical items counted together, in the order they
 * were first said ("2× Golden Fries", "3× Cola Buzz (Large)").
 */
export function readback(items: Item[]): string[] {
  const groups = new Map<string, { label: string; quantity: number }>();
  for (const i of items) {
    const opts = itemOptions(i);
    const label = itemName(i) + (opts.length ? ` (${opts.join(", ")})` : "");
    const g = groups.get(label);
    if (g) g.quantity += i.quantity;
    else groups.set(label, { label, quantity: i.quantity });
  }
  return [...groups.values()].map((g) => `${g.quantity}× ${g.label}`);
}

/** Where the add-ons question stands, said to the agent with every result so it never asks twice. */
function addOnsStatus(state: OrderState): string {
  if (state.choice) return "The panel is up: waiting for their answer.";
  if (!state.items.some((i) => i.kind === "main")) return "No mains in the order: nothing to ask.";
  if (state.addOnsAsked) return "Settled for every main so far. Don't ask about add-ons again unless they order another main.";
  return "Not asked yet for the mains ordered since the last panel, and no panel is up: if anything is still open for them, ask_choice with the open kinds, then ask.";
}

/** The order as the agent reads it: the app's `order` state, sent on every change. */
export function summary(state: OrderState) {
  return {
    readback: readback(state.items),
    items: state.items.map((i) => ({
      line_id: i.lineId,
      quantity: i.quantity,
      item: itemName(i),
      options: itemOptions(i),
      ...(i.add.length ? { extras_charge: money(i.add.length * MENU.extra_ingredient_price * i.quantity) } : {}),
      price: money(lineTotal(i)),
    })),
    total: money(orderTotal(state.items)),
    panel_on_screen: state.choice
      ? { showing: state.choice.kinds, ticked: state.choice.selected.map((id) => findAny(id)?.name ?? id), drink_size: state.choice.size }
      : null,
    add_ons: addOnsStatus(state),
    stage: state.stage,
  };
}

/** A state's content may be at most 4,000 bytes of UTF-8; the order keeps a little room. */
const ORDER_STATE_MAX_BYTES = 3900;
const utf8Length = (text: string) => new TextEncoder().encode(text).length;

/**
 * The app's `order` state: the summary, and `extra` (the card reader while paying).
 * A very long order has its lines in a few words each ("line 3: 2× … (Large), $5.58"),
 * so it stays within a state's size.
 */
export function orderState(state: OrderState, extra: Record<string, unknown> = {}) {
  const full = { ...summary(state), ...extra };
  if (utf8Length(JSON.stringify(full)) <= ORDER_STATE_MAX_BYTES) return full;

  return {
    ...full,
    items: full.items.map(
      (i) =>
        `line ${i.line_id}: ${i.quantity}× ${i.item}${i.options.length ? ` (${i.options.join(", ")})` : ""}, ${i.price}${i.extras_charge ? `, extras ${i.extras_charge}` : ""}`,
    ),
  };
}

/** The menu as the agent reads it (the app's `menu` state): what's sold, at what price, and how the mains are shown. */
export function menuForAgent() {
  const pages = pageCount();
  return {
    mains: MENU.mains.map((m) => ({
      number: m.number,
      id: m.id,
      name: m.name,
      price: money(m.price),
      ingredients: m.ingredients,
      about: m.description,
      ...(m.badge ? { badge_on_screen: m.badge } : {}),
      ...(m.agent_note ? { note: m.agent_note } : {}),
    })),
    extras: `Any ingredient from another main can go on a main that doesn't have it, ${money(MENU.extra_ingredient_price)} each.`,
    fries: { id: MENU.fries.id, name: MENU.fries.name, price: money(MENU.fries.price) },
    sauces: { price: "free", items: MENU.dips.map((d) => ({ id: d.id, name: d.name })) },
    drinks: {
      items: MENU.drinks.map((d) => ({ id: d.id, name: d.name, ...(d.also_called ? { also_called: d.also_called } : {}) })),
      sizes: MENU.drink_sizes.map((s) => ({ id: s.id, litres: s.volume_l, price: money(s.price) })),
    },
    screen:
      pages === 1
        ? "All the mains are on one screen, as numbered cards. Nothing to scroll or page through."
        : `The mains are numbered cards on ${pages} pages, ${MENU.mains_per_page} to a page (show_menu_page turns them).`,
  };
}
