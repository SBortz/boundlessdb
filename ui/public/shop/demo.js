// Built from the example shop: github.com/SBortz/understanding-eventsourcing-dotnet, 04-boundless-typescript

// shop-demo.web.ts
import { createEventStore, InMemoryStorage } from "/boundless.browser.js";

// src/events.ts
var cart = { name: "cart", path: "data.cartId" };
var product = { name: "product", path: "data.productId" };
var consistency = {
  eventTypes: {
    CartCreated: { keys: [cart] },
    ItemAdded: { keys: [cart, product] },
    ItemRemoved: { keys: [cart] },
    ItemArchived: { keys: [cart] },
    CartSubmitted: { keys: [cart] },
    CartCleared: { keys: [cart] },
    CartPublished: { keys: [cart] },
    CartPublicationFailed: { keys: [cart] },
    InventoryChanged: { keys: [product] },
    PriceChanged: { keys: [product] }
  }
};
var Refused = class extends Error {
};

// src/slices/add-item.ts
var MAX_ITEMS = 3;
var addItem = ({ cartId, ...item }) => ({
  query: (q) => q.matchKeys({ cart: cartId }),
  init: () => ({ exists: false, submitted: false, items: [] }),
  evolve: (state, { type, data }) => {
    switch (type) {
      case "CartCreated":
        return { ...state, exists: true };
      case "ItemAdded":
        return { ...state, items: [...state.items, data.itemId] };
      case "ItemRemoved":
      case "ItemArchived":
        return { ...state, items: state.items.filter((id) => id !== data.itemId) };
      case "CartCleared":
        return { ...state, items: [] };
      case "CartSubmitted":
        return { ...state, submitted: true };
      default:
        return state;
    }
  },
  decide: ({ exists, submitted, items }) => {
    if (items.includes(item.itemId)) return [];
    if (submitted) throw new Refused("This cart has been ordered already");
    if (items.length >= MAX_ITEMS) throw new Refused(`A cart holds at most ${MAX_ITEMS} items`);
    return [
      ...exists ? [] : [{ type: "CartCreated", data: { cartId } }],
      { type: "ItemAdded", data: { cartId, ...item } }
    ];
  }
});

// src/slices/submit-cart.ts
var submitCart = ({ cartId, orderedProducts }) => ({
  query: (q) => orderedProducts.reduce(
    (query, { productId }) => query.matchTypeAndKeys("InventoryChanged", { product: productId }),
    q.matchKeys({ cart: cartId })
  ),
  init: () => ({ items: {}, submitted: false, inventory: {} }),
  evolve: (state, { type, data }) => {
    switch (type) {
      case "ItemAdded":
        return { ...state, items: { ...state.items, [data.itemId]: data.productId } };
      case "ItemRemoved":
      case "ItemArchived": {
        const { [data.itemId]: _, ...items } = state.items;
        return { ...state, items };
      }
      case "CartCleared":
        return { ...state, items: {} };
      case "CartSubmitted":
        return { ...state, submitted: true };
      case "InventoryChanged":
        return { ...state, inventory: { ...state.inventory, [data.productId]: data.inventory } };
      default:
        return state;
    }
  },
  decide: ({ items, submitted, inventory }) => {
    if (submitted) throw new Refused("This cart has been ordered already");
    const inCart = Object.values(items).sort();
    if (inCart.length === 0) throw new Refused("The cart is empty");
    const ordered = orderedProducts.map((p) => p.productId).sort();
    if (ordered.join() !== inCart.join()) throw new Refused("The cart has changed. Please look at it again");
    const left = { ...inventory };
    for (const productId of inCart) {
      left[productId] = (left[productId] ?? 0) - 1;
      if (left[productId] < 0) throw new Refused(`Not enough in stock: ${productId}`);
    }
    return [
      { type: "CartSubmitted", data: { cartId, orderedProducts } },
      ...[...new Set(inCart)].map((productId) => ({
        type: "InventoryChanged",
        data: { productId, inventory: left[productId] }
      }))
    ];
  }
});

// shop-demo.web.ts
var PRICE = 59.99;
var WEBCAM = "webcam-hd";
var PEOPLE = ["ana", "ben"];
var root = document.querySelector(".race");
var $ = (s, from = root) => from.querySelector(s);
var win = (p) => $(`[data-person=${p}]`);
var store = createEventStore({ storage: new InMemoryStorage(), consistency });
var busy = false;
function watched(command, tries) {
  let read = 0;
  return {
    ...command,
    evolve: (state, event) => {
      read++;
      return command.evolve(state, event);
    },
    decide: (...args) => {
      const t = { read, says: "yes" };
      tries.push(t);
      read = 0;
      try {
        return command.decide(...args);
      } catch (error) {
        t.says = "no";
        throw error;
      }
    }
  };
}
async function start() {
  store = createEventStore({ storage: new InMemoryStorage(), consistency });
  await store.append([{ type: "InventoryChanged", data: { productId: WEBCAM, inventory: 1 } }], null);
  for (const p of PEOPLE) await store.execute(addItem({ cartId: p, itemId: `${p}-1`, productId: WEBCAM, price: PRICE }));
  for (const p of PEOPLE) {
    win(p).dataset.state = "open";
    $(".says", win(p)).textContent = "";
    $(".tries", win(p)).innerHTML = "";
    $("button", win(p)).disabled = false;
  }
  $(".together").hidden = false;
  $(".once-more").hidden = true;
  await draw();
}
async function draw() {
  const { events } = await store.all().read();
  const stock = events.filter((e) => e.type === "InventoryChanged").at(-1).data;
  for (const e of root.querySelectorAll(".stock")) e.textContent = stock.inventory ? `${stock.inventory} left` : "Sold out";
  $(".race-log ol").innerHTML = events.map(({ type, data }, i) => {
    const d = data, cart2 = d.cartId, product2 = d.productId;
    const readBy = PEOPLE.filter((p) => cart2 === p || type === "InventoryChanged" && product2 === WEBCAM);
    return `<li data-read="${readBy.join(" ")}" class="${i >= 5 ? "new" : ""}"><span class="ev">${type}</span><span>${type === "InventoryChanged" ? `${d.inventory} in stock` : ""}</span><span class="keys">${cart2 ? `<i>cart ${cart2}</i>` : ""}${product2 ? `<i>product ${product2}</i>` : ""}</span></li>`;
  }).join("");
}
function tell(p, tries, refused) {
  const w = win(p);
  w.dataset.state = refused ? "refused" : "ordered";
  $(".says", w).textContent = refused ? "Sorry, somebody else was faster." : "Ordered. It is on its way.";
  $(".tries", w).innerHTML = tries.map((t, i) => {
    const last = i === tries.length - 1;
    return `<li>${i ? `Read ${t.read} new ${t.read === 1 ? "event" : "events"}` : `Read ${t.read} events`}, decided <b>${t.says}</b>${last ? refused ? "" : ", stored" : ', <span class="er">conflict</span>: the stock has changed'}</li>`;
  }).join("");
  $("button", w).disabled = true;
}
async function order(...people) {
  if (busy) return;
  busy = true;
  await Promise.all(people.map(async (p) => {
    const tries = [];
    try {
      await store.execute(watched(submitCart({ cartId: p, orderedProducts: [{ productId: WEBCAM, totalPrice: PRICE }] }), tries));
      tell(p, tries);
    } catch (error) {
      if (!(error instanceof Refused)) throw error;
      tell(p, tries, error.message);
    }
  }));
  await draw();
  if (PEOPLE.some((p) => win(p).dataset.state !== "open")) {
    $(".together").hidden = true;
    $(".once-more").hidden = false;
  }
  busy = false;
}
for (const p of PEOPLE) {
  $("button", win(p)).addEventListener("click", () => order(p));
  const look = (on) => () => {
    $(".race-log").dataset.look = on ? p : "";
  };
  for (const e of ["pointerenter", "focusin"]) win(p).addEventListener(e, look(true));
  for (const e of ["pointerleave", "focusout"]) win(p).addEventListener(e, look(false));
}
$(".together").addEventListener("click", () => order(...Math.random() < 0.5 ? PEOPLE : [...PEOPLE].reverse()));
$(".once-more").addEventListener("click", start);
start();
