# Example: Scalable Kitchen

A whole restaurant in the browser: guests order, buns are toasted, patties grilled, burgers made and handed over. Everybody works on the same things, but sees only their own screen. **[Play it](https://boundlessdb.dev/kitchen)**, or start it here:

```bash
git clone https://github.com/SBortz/boundlessdb.git && cd boundlessdb/examples/scalable-kitchen
npm install
npm run dev
```

It is an event store with 25 types of events, 24 commands and 10 boards, and a small world around it that keeps it busy. If you want something you can read in ten minutes, start with [the kitchen](../kitchen/README.md). It has the same idea in one screen of code.

| | |
|---|---|
| [`src/domain`](src/domain) | The part that matters: no clock, no browser, no language |
| &nbsp;&nbsp;[`events.ts`](src/domain/events.ts) | What can happen, and what connects it |
| &nbsp;&nbsp;[`commands.ts`](src/domain/commands.ts) | What each decision reads, and how it is made |
| &nbsp;&nbsp;[`boards.ts`](src/domain/boards.ts) | The read models: one for each screen |
| &nbsp;&nbsp;[`automation.ts`](src/domain/automation.ts) | Reads a board and the clock, and suggests the next command |
| &nbsp;&nbsp;[`kitchen.ts`](src/domain/kitchen.ts) | One store, all boards, and `send()` with its retry after a conflict |
| [`src/simulation`](src/simulation) | Guests and workers. They only see their board, and send the same commands as you |
| [`src/ui`](src/ui) | The screens as HTML |
| [`src/scene`](src/scene) | The restaurant in 3D, drawn from the ledger. That is why you can rewind it |
| [`src/i18n`](src/i18n) | English and German |
| [`scalable-kitchen.giraflow.json`](scalable-kitchen.giraflow.json) | The event model: the whole story in chapters, with 200 scenarios. Look at it with [Giraflow](https://giraflow.dev): `npx giraflow scalable-kitchen.giraflow.json` |

## Two Hands, One Patty

Patties are not grilled for an order. They are all the same, and lie on the grill in batches. Only when somebody makes a burger, a bun, a patty and an order come together. So this one decision reads four things that otherwise have nothing to do with each other:

```typescript
StartAssembly: {
  query: (q, d) => q
    .matchKeys({ person: d.by })        // works at the assembly, and has free hands?
    .matchKeys({ burger: d.burger })    // still open?
    .matchKeys({ buns: d.buns })        // a toasted bun left in this batch?
    .matchKeys({ patties: d.patties }), // a warm patty left in this batch?
```

If two people reach for the last patty at the same moment, both decisions were right when they were made. The store accepts the first, and reports a conflict for the second. `send()` reads again, decides again, and now the answer is no. Two people who take from different batches never notice each other.

In a hall with 600 tables the same few lines still hold. There is no lock, no reservation and no saga.

## The Kitchen Speaks No Language

Events and rejections are data. When the kitchen says no, it says `{ key: 'alreadyTaken', id: 'O-001-1', person: 'Kim' }`, and an event keeps its reason in the same way. [`messages.ts`](src/domain/messages.ts) lists everything it can say, [`en.ts`](src/i18n/en.ts) and [`de.ts`](src/i18n/de.ts) turn it into sentences when it is shown. So the ledger is the same in every language, and a missing translation does not compile.

For another language, copy `de.ts` and `ui.de.ts`, translate them, and add them to [`index.ts`](src/i18n/index.ts). The fixed text in `index.html` has its German next to it in `data-de`.

## What Is Decided Where

- **The ledger has what somebody taps or a device reports.** Nobody in a restaurant taps «the guest has got up». So that is not in there, and no screen knows it. Guests take a stand with a number from the terminal, the food is carried to that number, and the last thing in the ledger is the tap at the counter. Takeaway is the same tap.
- **What is only there to be seen has its own place.** Walking to a table, eating and leaving are stage directions in [`staging.ts`](src/simulation/staging.ts). The 3D view reads them, the kitchen does not.
- **A complaint is an event of its own.** Whoever has waited too long comes to the counter, and the person there writes it down. The order is only cancelled if the guest wants that.
- **A page for every day.** In the evening the shift lead counts what is left and writes the last line, `DayClosed`. The first line of the next morning, `DayStarted`, has everything that still matters: stock, limits, automation. So no decision and no screen reads further back than today. The old pages stay as they are.
- **Screens may forget everything.** Press «All screens off»: the boards are thrown away, and afterwards each one reads today's page again from the top.
- **Getting too old is not an event.** It is time passing. Only throwing the patties away is an event.
- **Boards need no clock.** They say since when something waits. How bad that is gets worked out when it is shown.
- **What a device knows, the device reports.** The toaster says when the buns are done. The grill cannot know whether somebody took the patties off, so that takes a tap.
- **The automation has no back door.** It reads a board like everybody else, sends ordinary commands, and leaves its reason in the ledger.

## Tests

```bash
npm test                                  # model, whole evenings in time lapse, random commands
SEEDS=200 npx vitest run test/random.test.ts
npm run build && npm run test:browser     # needs Playwright with Chromium, installed globally
```

- [`model.test.ts`](test/model.test.ts) runs every scenario and the whole timeline of the event model against the code. If one of them changes alone, it fails.
- [`random.test.ts`](test/random.test.ts) throws a hail of simultaneous and partly nonsensical commands at the kitchen. After that `summary()` in [`helpers.ts`](test/helpers.ts) goes through the ledger like an accountant: every bun, every patty and every burger has to add up exactly once.

## Things to Try

- Open «Behind the scenes», tap an event and see which screens it changed.
- Send three buses, and watch the automation call for help.
- Take over a station yourself.
- Call last orders, close the day, and look at the old page on the second one.
- Add an event `BurgerDropped`. The burger has to appear on the assembly board again. Write the scenario first.
