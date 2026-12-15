import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { recognitionContext } from "../server/recognition.ts";
import { TOOLS } from "../server/tools.ts";
import { INSTRUCTIONS_AND_TOOLS_LIMIT, toolDefinitionChars } from "../../../shared/server/index.ts";
import {
  addItems,
  askChoice,
  EMPTY,
  EXTRAS,
  findAny,
  findExtra,
  finishChoice,
  itemName,
  itemOptions,
  mainsOnPage,
  MAX_OF_ONE,
  MENU,
  menuForAgent,
  orderState,
  orderTotal,
  pageCount,
  readback,
  removeItem,
  setChoice,
  summary,
  updateItem,
} from "../shared/order.ts";

const names = (s: { items: { kind: string; id: string; quantity: number }[] }) =>
  s.items.map((i) => `${i.quantity}× ${itemName(i as never)}`);

test("every photo is there", () => {
  const images = [...MENU.mains, MENU.fries, ...MENU.dips, ...MENU.drinks].map((x) => x.image);
  for (const image of images) assert.ok(existsSync(new URL(`../images/${image}`, import.meta.url)), image);
});

test("six numbered beef mains on one page; sauces are free; drink sizes in litres", () => {
  assert.deepEqual(
    MENU.mains.map((m) => [m.number, m.name]),
    [
      [1, "McSoniox Classic"],
      [2, "Beef Smash"],
      [3, "Double McSoniox Royale"],
      [4, "The Slow Jam"],
      [5, "Bacon Blanket"],
      [6, "The Herbivore"],
    ],
  );
  assert.ok(!MENU.mains.some((m) => /chicken/i.test(m.name + m.ingredients.join())));
  assert.ok(MENU.mains.find((m) => m.name === "The Herbivore")?.ingredients.includes("fake beef patty"));
  assert.equal(pageCount(), 1);
  assert.equal(mainsOnPage(0).length, 6);
  assert.ok(MENU.dips.every((d) => d.price === 0));
  assert.deepEqual(
    MENU.drink_sizes.map((s) => s.volume_l),
    [0.5, 1],
  );
});

test("anything is found by number, name, badge or plain words", () => {
  assert.equal(findAny("4")?.id, "slow-jam");
  assert.equal(findAny("beef smash")?.id, "beef-smash");
  assert.equal(findAny("number 4s")?.id, "slow-jam");
  assert.equal(findAny("slow jam")?.id, "slow-jam");
  assert.equal(findAny("the original")?.id, "classic");
  assert.equal(findAny("most loved")?.id, "double-decibel");
  assert.equal(findAny("fries")?.kind, "fries");
  assert.equal(findAny("BBQ sauce")?.id, "bbq");
  assert.equal(findAny("cola buzz")?.id, "cola-buzz");
  assert.equal(findAny("pizza"), undefined);
});

test("a regular's order goes in as items, in the order said", () => {
  // "Two number 4s, one with fries, one without, all sauces, with large Cola Buzz"
  const { state } = addItems(EMPTY, [
    { item: "4", quantity: 2 },
    { item: "fries" },
    { item: "ketchup", quantity: 2 },
    { item: "mayo", quantity: 2 },
    { item: "bbq", quantity: 2 },
    { item: "cola buzz", quantity: 2, size: "large" },
  ]);
  assert.deepEqual(names(state), ["2× The Slow Jam", "1× Golden Fries", "2× Ketchup", "2× Mayo", "2× BBQ sauce", "2× Cola Buzz"]);
  assert.deepEqual(itemOptions(state.items[5]), ["Large"]);
  // 2 × 8.79 + 2.79 + sauces free + 2 × 2.79
  assert.equal(orderTotal(state.items), 25.95);
});

test("just two Cola Buzz", () => {
  const { state } = addItems(EMPTY, [{ item: "Cola Buzz", quantity: 2 }]);
  assert.deepEqual(names(state), ["2× Cola Buzz"]);
  assert.deepEqual(itemOptions(state.items[0]), ["Normal"]);
  assert.equal(summary(state).total, "$3.98");
});

test("the list stays in the order things were said", () => {
  let { state } = addItems(EMPTY, [{ item: "4", quantity: 2 }, { item: "fries" }, { item: "ketchup" }]);
  ({ state } = addItems(state, [{ item: "1" }, { item: "fries" }, { item: "ketchup" }]));
  assert.deepEqual(names(state), ["2× The Slow Jam", "1× Golden Fries", "1× Ketchup", "1× McSoniox Classic", "1× Golden Fries", "1× Ketchup"]);
});

test("the same item right after itself joins its line; different options don't", () => {
  let { state } = addItems(EMPTY, [{ item: "cola buzz" }]);
  ({ state } = addItems(state, [{ item: "Cola Buzz" }, { item: "cola buzz", size: "large" }]));
  assert.deepEqual(names(state), ["2× Cola Buzz", "1× Cola Buzz"]);
  ({ state } = addItems(state, [{ item: "1", remove_ingredients: ["tomato"] }]));
  assert.deepEqual(itemOptions(state.items[2]), ["no tomato"]);
});

test("change and remove lines", () => {
  let { state } = addItems(EMPTY, [{ item: "soda funk" }]);
  state = updateItem(state, 1, { size: "large", quantity: 3 });
  assert.equal(orderTotal(state.items), 8.37);
  assert.equal(updateItem(state, 1, { quantity: 0 }).items.length, 0);
  assert.equal(removeItem(state, 1).items.length, 0);
});

test("the hesitant customer: want fries? then which sauces, ticked as they're named", () => {
  let { state } = addItems(EMPTY, [{ item: "McSoniox Classic" }]);
  state = askChoice(state, "fries");
  ({ state } = finishChoice(state, { selected: ["fries"] }));
  assert.equal(state.choice, null);
  state = askChoice(state, "sauces");
  state = setChoice(state, { selected: ["ketchup"] });
  state = setChoice(state, { selected: ["ketchup", "mayo"] });
  assert.deepEqual(state.choice?.selected, ["ketchup", "mayo"]);
  ({ state } = finishChoice(state));
  assert.deepEqual(names(state), ["1× McSoniox Classic", "1× Golden Fries", "1× Ketchup", "1× Mayo"]);
});

test("no fries: the question closes without adding anything", () => {
  let state = askChoice(addItems(EMPTY, [{ item: "2" }]).state, "fries");
  ({ state } = finishChoice(state, { add: false }));
  assert.deepEqual(names(state), ["1× Beef Smash"]);
});

test("a drinks question adds the drink in the size picked", () => {
  let state = setChoice(askChoice(EMPTY, "drinks"), { selected: ["soda funk"], size: "large" });
  ({ state } = finishChoice(state));
  assert.deepEqual(itemOptions(state.items[0]), ["Large"]);
});

test("mistakes come back as errors the agent can act on", () => {
  assert.throws(() => addItems(EMPTY, [{ item: "1" }, { item: "pizza" }]), /Nothing was added/);
  assert.throws(() => addItems(EMPTY, [{ item: "cola buzz", size: "huge" }]), /normal or large/);
  assert.throws(() => addItems(EMPTY, [{ item: "fries", remove_ingredients: ["salt"] }]), /mains only/);
  assert.throws(() => addItems(EMPTY, [{ item: "fries", add_ingredients: ["crispy bacon"] }]), /mains only/);
  assert.throws(() => addItems(EMPTY, [{ item: "1", remove_ingredients: ["mushrooms"] }]), /has no "mushrooms"/);
  assert.throws(() => setChoice(EMPTY, { selected: ["ketchup"] }), /isn't on screen/);
  assert.throws(() => setChoice(askChoice(EMPTY, "sauces"), { selected: ["cola buzz"] }), /isn't on the panel/);
  assert.throws(() => askChoice(EMPTY, ["dessert"]), /one or more of/);
});

test("the readback counts identical items together, in the order first said", () => {
  let { state } = addItems(EMPTY, [{ item: "1" }, { item: "fries" }, { item: "ketchup" }, { item: "cola buzz", size: "large" }]);
  ({ state } = addItems(state, [{ item: "4", quantity: 2 }, { item: "fries" }, { item: "ketchup", quantity: 2 }, { item: "cola buzz", quantity: 2, size: "large" }]));
  assert.deepEqual(readback(state.items), [
    "1× McSoniox Classic",
    "2× Golden Fries",
    "3× Ketchup",
    "3× Cola Buzz (Large)",
    "2× The Slow Jam",
  ]);
});

test("the panel shows what's still open, and adds what's picked in menu order", () => {
  // "A number 1 with fries": sauces and drinks are still open.
  let { state } = addItems(EMPTY, [{ item: "1" }, { item: "fries" }]);
  state = askChoice(state, ["drinks", "sauces"]);
  assert.deepEqual(state.choice?.kinds, ["sauces", "drinks"]);
  assert.deepEqual(summary(state).panel_on_screen?.showing, ["sauces", "drinks"]);
  ({ state } = finishChoice(state, { selected: ["cola buzz", "ketchup"], size: "large" }));
  assert.deepEqual(names(state), ["1× McSoniox Classic", "1× Golden Fries", "1× Ketchup", "1× Cola Buzz"]);
  assert.deepEqual(itemOptions(state.items[3]), ["Large"]);
});

test("closing the panel with exact items: fries with all of them, drinks in two sizes", () => {
  let { state } = addItems(EMPTY, [{ item: "1", quantity: 2 }, { item: "3" }]);
  state = askChoice(state, ["fries", "sauces", "drinks"]);
  const r = finishChoice(state, {
    items: [{ item: "fries", quantity: 3 }, { item: "ketchup" }, { item: "cola buzz", quantity: 2, size: "large" }, { item: "soda funk" }],
  });
  assert.equal(r.state.choice, null);
  assert.deepEqual(r.ticked, ["fries", "ketchup", "cola-buzz", "soda-funk"]);
  assert.deepEqual(names(r.state), ["2× McSoniox Classic", "1× Double McSoniox Royale", "3× Golden Fries", "1× Ketchup", "2× Cola Buzz", "1× Soda Funk"]);
  // A wrong item adds nothing and leaves the panel up.
  assert.throws(() => finishChoice(state, { items: [{ item: "fries" }, { item: "pizza" }] }), /Nothing was added/);
});

test("the add-ons question is asked once per main: the status says where things stand", () => {
  let state = EMPTY;
  assert.match(summary(state).add_ons, /No mains/);
  ({ state } = addItems(state, [{ item: "cola buzz" }]));
  assert.match(summary(state).add_ons, /No mains/);
  ({ state } = addItems(state, [{ item: "1" }]));
  assert.match(summary(state).add_ons, /not asked yet/i);
  state = askChoice(state, ["fries", "sauces", "drinks"]);
  assert.match(summary(state).add_ons, /panel is up/);
  ({ state } = finishChoice(state, { add: false }));
  assert.match(summary(state).add_ons, /Settled/);
  ({ state } = addItems(state, [{ item: "fries" }]));
  assert.match(summary(state).add_ons, /Settled/, "more fries don't reopen it");
  ({ state } = addItems(state, [{ item: "2" }]));
  assert.match(summary(state).add_ons, /not asked yet/i, "another main does");
});

test("a bare main opens all three; fries can't be ticked on a sauces-only panel", () => {
  const state = askChoice(addItems(EMPTY, [{ item: "2" }]).state, ["fries", "sauces", "drinks"]);
  assert.deepEqual(setChoice(state, { selected: ["fries", "mayo", "soda funk"] }).choice?.selected, ["fries", "mayo", "soda-funk"]);
  assert.throws(() => setChoice(askChoice(EMPTY, "sauces"), { selected: ["fries"] }), /isn't on the panel/);
});

test("the instructions fit the API's limit, and hold no menu: Sunny reads it as the menu state", () => {
  const text = readFileSync(new URL("../server/instructions.md", import.meta.url), "utf8");
  assert.ok(text.length + toolDefinitionChars(TOOLS) <= INSTRUCTIONS_AND_TOOLS_LIMIT, `${text.length} characters and the tools`);
  assert.ok(!text.includes("{{"), "no placeholders: nothing is filled in");
  for (const main of MENU.mains) assert.ok(!text.includes(main.name), `${main.name} belongs in the menu, not the instructions`);
  // The menu and the order are the app's state: no tool reads them back.
  const names = TOOLS.map((t) => "name" in t && t.name);
  assert.ok(!names.includes("get_menu") && !names.includes("get_order"), names.join(", "));
  assert.ok(new TextEncoder().encode(JSON.stringify(menuForAgent())).length <= 4000, "the menu fits a state");
});

test("the menu state: everything sold, with prices, what customers call the drinks, and how the mains are shown", () => {
  const menu = menuForAgent();
  assert.equal(menu.mains.length, MENU.mains.length);
  assert.deepEqual({ number: menu.mains[0].number, id: menu.mains[0].id, price: menu.mains[0].price }, { number: 1, id: "classic", price: "$6.49" });
  assert.equal(menu.mains[0].badge_on_screen, "The original");
  assert.match(menu.mains.find((m) => m.id === "herbivore")?.note ?? "", /vegetarians/);
  assert.match(menu.extras, /\$1\.50 each/);
  assert.deepEqual(menu.drinks.items[1], { id: "soda-funk", name: "Soda Funk", also_called: ["soda", "lemon soda"] });
  assert.deepEqual(menu.drinks.sizes[1], { id: "large", litres: 1, price: "$2.79" });
  assert.equal(menu.sauces.price, "free");
});

test("drinks are found by what customers call them", () => {
  assert.equal(findAny("a cola")?.id, "cola-buzz");
  assert.equal(findAny("lemon soda")?.id, "soda-funk");
  assert.equal(findAny("Soda Funk")?.id, "soda-funk");
});

test("the order state is the summary, and stays within a state's 4,000 bytes however long the order is", () => {
  const short = addItems(EMPTY, [{ item: "1" }, { item: "fries" }]).state;
  assert.deepEqual(orderState(short, { card_reader: "ready" }), { ...summary(short), card_reader: "ready" });

  let state = EMPTY;
  // 80 lines, and no more than 20 of any one item: 20 Cola Buzz, then 20 Soda Funk.
  for (let i = 0; i < 40; i++) {
    ({ state } = addItems(state, [{ item: String((i % 6) + 1) }, { item: i < 20 ? "cola buzz" : "soda funk", size: i % 2 ? "large" : "normal" }]));
  }
  assert.equal(state.items.length, 80);
  const long = orderState(state);
  const bytes = new TextEncoder().encode(JSON.stringify(long)).length;
  assert.ok(bytes <= 4000, `${bytes} bytes`);
  // Every line keeps its id, for update_item and remove_item.
  assert.equal(long.items.length, 80);
  assert.match(String(long.items[1]), /^line 2: 1× Cola Buzz \(\w+\), \$\d+\.\d\d$/);
  assert.equal(long.total, summary(state).total);
});

test("quantity 0 means none of it, not an error", () => {
  const { state } = addItems(EMPTY, [{ item: "1" }, { item: "ketchup", quantity: 0 }, { item: "fries" }]);
  assert.deepEqual(names(state), ["1× McSoniox Classic", "1× Golden Fries"]);
});

test("the recognition context holds the brand and every product name", () => {
  const { terms = [], text = "" } = recognitionContext();
  for (const t of ["McSoniox", "Bacon Blanket", "Double McSoniox Royale", "Herbivore", "Golden Fries", "Cola Buzz", "Soda Funk", "BBQ sauce"]) {
    assert.ok(terms.includes(t), t);
  }
  assert.equal(new Set(terms).size, terms.length, "no duplicates");
  // Ingredients are background text, not terms: nothing is listed twice.
  assert.match(text, /- grilled halloumi/);
  assert.ok(!terms.includes("grilled halloumi"));
  assert.ok(JSON.stringify(recognitionContext()).length < 10_000, "under the API's 10,000 characters");
});

test("extras: any ingredient from another burger, $1.50 each", () => {
  // Bacon and an onion ring from the Bacon Blanket, avocado from the Herbivore, on a Classic.
  const { state } = addItems(EMPTY, [{ item: "1", add_ingredients: ["bacon", "onion ring", "avocado"] }]);
  const classic = state.items[0];
  assert.deepEqual(classic.add, ["crispy bacon", "beer-battered onion ring", "avocado"]);
  assert.deepEqual(itemOptions(classic), ["+ Crispy bacon", "+ Beer-battered onion ring", "+ Avocado"]);
  assert.equal(orderTotal(state.items), 6.49 + 3 * 1.5);
  // Extras and leaving things off together; leaving off is free.
  const both = addItems(EMPTY, [{ item: "1", add_ingredients: ["coleslaw"], remove_ingredients: ["tomato"] }]).state;
  assert.deepEqual(itemOptions(both.items[0]), ["no tomato", "+ Coleslaw"]);
  assert.equal(orderTotal(both.items), 7.99);
});

test("extras: what a burger already has can't be added; things on no burger can't either", () => {
  assert.throws(() => addItems(EMPTY, [{ item: "1", add_ingredients: ["cheddar"] }]), /already has cheddar/);
  assert.throws(() => addItems(EMPTY, [{ item: "5", add_ingredients: ["bacon"] }]), /already has crispy bacon/);
  assert.throws(() => addItems(EMPTY, [{ item: "3", add_ingredients: ["extra patty"] }]), /already has/);
  assert.throws(() => addItems(EMPTY, [{ item: "1", add_ingredients: ["jalapeños"] }]), /on any of our burgers/);
  // Fake beef isn't beef: a beef patty can go on the Herbivore.
  assert.deepEqual(addItems(EMPTY, [{ item: "6", add_ingredients: ["beef patty"] }]).state.items[0].add, ["beef patty"]);
});

test("extras are found by what customers call them", () => {
  assert.equal(findExtra("bacon"), "crispy bacon");
  assert.equal(findExtra("an onion ring"), "beer-battered onion ring");
  assert.equal(findExtra("halloumi"), "grilled halloumi");
  assert.equal(findExtra("slaw"), "coleslaw");
  assert.ok(EXTRAS.length >= 20);
});

test("update_item changes extras, and the price follows", () => {
  let { state } = addItems(EMPTY, [{ item: "2" }]);
  state = updateItem(state, 1, { add_ingredients: ["avocado", "crispy bacon"] });
  assert.equal(orderTotal(state.items), 7.49 + 3);
  state = updateItem(state, 1, { add_ingredients: [] });
  assert.equal(orderTotal(state.items), 7.49);
});

test("with one page of mains, Sunny hears nothing about pages and has no tool to turn them", () => {
  assert.equal(pageCount(), 1);
  assert.match(menuForAgent().screen, /on one screen/);
  assert.ok(!TOOLS.some((t) => "name" in t && t.name === "show_menu_page"));
});

test("an order holds at most 20 of one item, over all its lines, and says so", () => {
  // Batches of 20 used to be clamped silently: Sunny counted 60 ketchup, the tray showed 20.
  let { state } = addItems(EMPTY, [{ item: "1" }, { item: "ketchup", quantity: 20 }]);
  assert.throws(() => addItems(state, [{ item: "ketchup", quantity: 20 }]), /already have 20× Ketchup.*at most 20.*the most they can have.*Nothing was added/);
  ({ state } = addItems(EMPTY, [{ item: "ketchup", quantity: 12 }]));
  assert.throws(() => addItems(state, [{ item: "ketchup", quantity: 9 }]), /already have 12× Ketchup.*up to 8 more/);
  // Split across lines (another item in between) still counts as one item.
  ({ state } = addItems(state, [{ item: "mayo" }, { item: "ketchup", quantity: 8 }]));
  assert.deepEqual(names(state), ["12× Ketchup", "1× Mayo", "8× Ketchup"]);
  assert.throws(() => addItems(state, [{ item: "ketchup" }]), /already have 20× Ketchup/);
  // One call can't get past it either, and a refused call adds nothing at all.
  assert.throws(() => addItems(EMPTY, [{ item: "cola buzz", quantity: 15 }, { item: "fries" }, { item: "cola buzz", quantity: 6, size: "large" }]), /already have 15× Cola Buzz/);
  // Changing a line counts the item's other lines.
  assert.throws(() => updateItem(state, 1, { quantity: 13 }), /already have 20× Ketchup.*Nothing was changed/);
  assert.equal(itemCountOf(updateItem(state, 1, { quantity: 2 }), "ketchup"), 10);
  // The add-ons panel goes through the same rule.
  let panel = askChoice(addItems(EMPTY, [{ item: "1" }, { item: "fries", quantity: MAX_OF_ONE }]).state, ["fries", "sauces"]);
  assert.throws(() => finishChoice(panel, { items: [{ item: "fries" }] }), /already have 20× .*Fries/);
});

const itemCountOf = (s: { items: { id: string; quantity: number }[] }, id: string) => s.items.reduce((n, i) => (i.id === id ? n + i.quantity : n), 0);
