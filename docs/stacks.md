# Stacks

BoundlessDB is a library, not a server. So the same commands and views run on a Node server, as serverless functions, or in the browser. Only the few lines that open the store are different.

| | For | Pages | Backend | Events |
|---|---|---|---|---|
| [One server](#one-server) | A small application, a company of its own, your own computer | Any | Node | SQLite file |
| [Serverless](#serverless-with-vercel-and-supabase) | Public, without looking after a server | Vercel | Functions at Vercel | PostgreSQL at Supabase |
| [Only the browser](#only-the-browser) | A demo, a prototype, a game | Any web space | None | In the browser |

[The shopping cart](https://github.com/SBortz/understanding-eventsourcing-dotnet/tree/main/04-boundless-typescript) runs in all three, with one code. See it [decide between two customers](https://boundlessdb.dev/shop). [Try it](https://understanding-eventsourcing-dotnet.vercel.app). The code on this page is from there, shortened.

## What Stays the Same

Keep everything that knows the business away from everything that knows where it runs:

```
events.ts      what can happen, and the keys that connect it
slices/        one file for each command and each view
shop.ts        puts them together. It gets a store, and does not ask where it comes from
storage.ts     opens the store
server.ts      or api/, or nothing at all: takes requests
```

`events.ts` says for each type which fields connect it with others. These are the [keys](keys.md) that commands ask for. A type without any gets an empty list, and is found by its type:

```typescript
export const consistency: ConsistencyConfig = {
  eventTypes: {
    CartCreated: { keys: [{ name: 'cart', path: 'data.cartId' }] },
    ItemAdded: { keys: [{ name: 'cart', path: 'data.cartId' }, { name: 'product', path: 'data.productId' }] },
    ShopOpened: { keys: [] } // q.matchType('ShopOpened')
  }
};
```

A file in `slices/` has a function that gets the data of the command, and returns what [`execute()`](decisions.md) takes. To refuse, it throws an error:

```typescript
export const removeItem = ({ cartId, itemId }: { cartId: string; itemId: string }): Command<ShopEvent, string[]> => ({
  query: q => q.matchKeys({ cart: cartId }),
  init: () => [],
  evolve: (items, { type, data }) =>
    type === 'ItemAdded' ? [...items, data.itemId]
    : type === 'ItemRemoved' ? items.filter(id => id !== data.itemId)
    : items,
  decide: items => {
    if (!items.includes(itemId)) throw new Refused('This item is not in the cart');
    return [{ type: 'ItemRemoved', data: { cartId, itemId } }];
  }
});
```

`shop.ts` is a function that gets a store:

```typescript
export function createShop(store: EventStore) {
  return {
    execute: (name, data) => store.execute(commands[name](data)),
    cart: async (cartId: string) => {
      const { events } = await store.query<ShopEvent>().matchKeys({ cart: cartId }).read();
      return events.reduce(cart.evolve, cart.init());
    }
  };
}
```

A command that is refused is not a failure. Give the refusal a class of its own (`class Refused extends Error {}`), and answer it with status 409 and its message. Everything else is a 500.

## One Server

The simplest one that keeps everything. One process, one file, nothing to install besides:

```typescript
import { createEventStore, SqliteStorage } from 'boundlessdb';

const store = createEventStore({ storage: new SqliteStorage('./shop.db'), consistency });
const shop = createShop(store);
```

Because the process keeps running, [projections](live.md#projections) can stay up to date by themselves, and pages can be told when something changes.

If one server is not enough, exchange the storage for [`PostgresStorage`](storages.md). Nothing else changes: `execute()` also decides correctly [between several servers](storages.md#multi-node-safety).

## Serverless With Vercel and Supabase

[Vercel](https://vercel.com) serves the pages and runs the functions, [Supabase](https://supabase.com) has the PostgreSQL database. There is no server to look after.

The store is opened with the first request and kept for the next ones, because an instance of a function answers many:

```typescript
import { createEventStore, PostgresStorage } from 'boundlessdb';

let opened: Promise<Shop> | undefined;

export function openShop(): Promise<Shop> {
  opened ??= open();
  opened.catch(() => (opened = undefined)); // the next request tries again
  return opened;
}

async function open() {
  const storage = new PostgresStorage({
    connectionString: process.env.POSTGRES_URL,
    max: 4,
    idleTimeoutMillis: 10_000
  });
  await storage.init(); // creates the tables if they are not there
  return createShop(createEventStore({ storage, consistency }));
}
```

One file for all commands is enough. `api/commands/[name].ts` answers `/api/commands/AddItem`:

```typescript
export default async function handler(req: VercelRequest, res: VercelResponse) {
  const { status, body } = await postCommand(openShop(), String(req.query.name), req.body);
  res.status(status).json(body);
}
```

What to know:

- **A small pool.** Every instance has its own, and the database has only so many connections for all of them.
- **The session pooler.** Of the addresses that Supabase offers, take the one of the session pooler.
- **Nothing keeps running** between two requests. So make views from the events when somebody asks, as above, which is fast for one cart or one order. For views over a long log, start a [projection](live.md#projections) somewhere that keeps running.
- **What the application does by itself**, like handing over an order, happens at the end of the request that leads to it. Take it from a view with things to do, not from the request: then what has failed is still on the list, and is tried again with the next one.
- **A free project at Supabase is paused** when nobody uses it for a while. For a demo, let the pages [go on in the browser](#only-the-browser) then.

## Only the Browser

Everything runs where the person is. There is nothing to host but files, and nobody else sees the data:

```typescript
import { createEventStore, InMemoryStorage } from 'boundlessdb/browser';

const store = createEventStore({ storage: new InMemoryStorage(), consistency });
await store.append(JSON.parse(localStorage.getItem('events') ?? '[]'), null);
const shop = createShop(store);
```

After each command, write the events back to `localStorage`. For more of them, or to look into the tables, there is [`SqlJsStorage`](storages.md#browser-usage), a SQLite database in the browser.

This is also a good beginning if you do not know yet where it will run. The commands and views move to a server later as they are.

## With a Model First

[Giraflow](https://giraflow.dev) describes the application before there is code, and its [scenarios become tests](from-model-to-code.md). The shopping cart has its model next to the code, and [a test](https://github.com/SBortz/understanding-eventsourcing-dotnet/blob/main/04-boundless-typescript/test/model.test.ts) that plays all of it through.
