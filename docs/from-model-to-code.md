# From Model to Code

[Giraflow](https://giraflow.dev) describes a system as a timeline of events, commands and state views, in a JSON file next to the code. Each of these has its place in BoundlessDB. The examples are from [the kitchen](../examples/kitchen/README.md).

| In the model | In the code | In the kitchen |
|---|---|---|
| ● Event | An event type, and its keys in the config | [`events.ts`](../examples/kitchen/events.ts) |
| ▶ Command | `store.execute()` | [`commands.ts`](../examples/kitchen/commands.ts) |
| ◆ State view | `store.projection()` | [`boards.ts`](../examples/kitchen/boards.ts) |
| Given, when, then | `scenarios()` from `boundlessdb/testing` | [`model.test.ts`](../examples/kitchen/model.test.ts) |

```bash
npm install -g giraflow
giraflow examples/kitchen/kitchen.giraflow.json
```

## Where the Keys Come From

A model says what happens. It does not say what has to be consistent. For each command ask: **what must not change while this is being decided?** For `StartAssembly` it is the burger, the batch of patties and the person. These are the keys of the query, and the events that change them need these keys in the config.

There is nothing to decide about streams or aggregates. If a command needs one more thing later, it gets one more key.

## Keep Both the Same

A model that nobody checks is out of date soon. [`model.test.ts`](../examples/kitchen/model.test.ts) reads the JSON file and plays it through: each command on the timeline has to give the events that follow it, each state view has to show the example in the model, and each scenario becomes a test. If one of the two changes, the test says so.
