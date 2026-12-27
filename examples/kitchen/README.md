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
| [`run.ts`](run.ts) | Two people reach for the last patty |

## The Flow

Blue is a command, orange an event, green a screen.

```mermaid
flowchart LR
  subgraph Guest
    c1[Place order]:::command
    v3[Order board]:::view
  end
  subgraph Grill
    v1[Grill board]:::view --> c2[Grill patties]:::command
  end
  subgraph Assembly
    v2[Assembly board]:::view --> c3[Start assembly]:::command
    c4[Finish burger]:::command
  end
  subgraph Counter
    c5[Hand over]:::command
  end
  subgraph Events[What happened]
    e1[OrderPlaced]:::event --> e2[PattiesGrilled]:::event --> e3[AssemblyStarted]:::event --> e4[BurgerFinished]:::event --> e5[OrderHandedOver]:::event
  end
  c1 --> e1 --> v1
  e1 --> v2
  c2 --> e2 --> v1
  c3 --> e3 --> v2
  c4 --> e4 --> v3
  c5 --> e5 --> v3
  classDef command fill:#a7c7f9,stroke:#4a7fd6,color:#111
  classDef event fill:#ffc58a,stroke:#e08a2c,color:#111
  classDef view fill:#b9e6a8,stroke:#5fa84a,color:#111
```

## Why There Are No Streams

Patties are not grilled for an order. They are all the same, and only when somebody takes one it becomes part of a burger. So **starting a burger** depends on three things that otherwise have nothing to do with each other:

| It needs | Looks at |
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
