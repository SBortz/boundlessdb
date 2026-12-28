# Example: A Kitchen

A restaurant where everybody works on the same things, but sees only what they need. It shows a whole flow, from the command over the event to the screen, and a decision that no stream could make alone.

```bash
git clone https://github.com/SBortz/boundlessdb.git && cd boundlessdb
npm install && npm run build
npx tsx examples/kitchen/run.ts                  # a short evening
npx vitest run examples/kitchen                  # the scenarios
```

| | |
|---|---|
| [`events.ts`](events.ts) | What can happen, and what connects it |
| [`commands.ts`](commands.ts) | What people can do: what each decision looks at, and how it is made |
| [`boards.ts`](boards.ts) | The screens at the grill, at the assembly and for the guests |
| [`kitchen.test.ts`](kitchen.test.ts) | Given, when, then |
| [`kitchen.giraflow.json`](kitchen.giraflow.json) | The same as an event model. Look at it with [Giraflow](https://giraflow.dev): `giraflow examples/kitchen/kitchen.giraflow.json` |
| [`model.test.ts`](model.test.ts) | Checks that the model and the code say the same |
| [`run.ts`](run.ts) | Two people reach for the last patty |

## The Flow

Somebody looks at a screen, does something, and that becomes an event. The events change the screens of the others.

| | Who | Looks at | Does | Event | Changes |
|---|---|---|---|---|---|
| 1 | Guest | Menu | `placeOrder` | `OrderPlaced` | All three boards |
| 2 | Ali, grill | Grill board: 2 burgers are waiting | `grillPatties` | `PattiesGrilled` | Grill board |
| 3 | Kim, assembly | Assembly board: A/1 is open | `startAssembly` | `AssemblyStarted` | Grill board, assembly board |
| 4 | Kim, assembly | The burger in hand | `finishBurger` | `BurgerFinished` | Order board |
| 5 | Sam, counter | Order board: A is complete | `handOver` | `OrderHandedOver` | Order board |

If it takes too long: `cancelOrder` and `OrderCancelled`, as long as nobody has started. And `discardPatties` and `PattiesDiscarded` for what has been lying around for too long.

## Why There Are No Streams

Patties are not grilled for an order. They are all the same, and only when somebody takes one it becomes part of a burger. So **starting a burger** depends on three things that otherwise have nothing to do with each other:

| It needs | Reads |
|---|---|
| The burger is still open, not started and not cancelled | `matchKeys({ burger })` |
| There is a patty left in the batch | `matchKeys({ batch })` |
| The person works at the assembly and has free hands | `matchKeys({ person })` |

With a stream per order, two people could take the last patty for two different orders. With a stream for the whole kitchen, everybody would be in everybody's way. Here the command names what it looks at, and gets a conflict only if exactly this has changed:

```typescript
query: q => q.matchKeys({ burger }).matchKeys({ batch }).matchKeys({ person })
```

The event it stores, `AssemblyStarted`, belongs to all of them, and to the order. That is what the keys in [`events.ts`](events.ts) say.

## Things to Try

- Add an event `BurgerDropped`. The burger has to appear on the assembly board again. A new type of event needs no reindex.
- Write the scenario first.
- Let `run.ts` use `new SqliteStorage('./kitchen.sqlite')` and start it twice.
- See what becomes of it: [Scalable Kitchen](../scalable-kitchen/README.md) is the same idea as a whole restaurant.
