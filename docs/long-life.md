# A Log That Lives for Years

Older forms of events, and forgetting persons.

## Older Events

Events stay as they were written, but your application goes on. Two things help:

**`upcast`** brings the data of older events into the current form when they are read. Everything downstream only knows the current form:

```typescript
const store = createEventStore({
  storage,
  consistency,
  upcast: {
    PersonRegistered: data =>
      'name' in data ? { personId: data.personId, last: data.name } : data
  }
});
```

**Several paths for a key**, if older events have it elsewhere. The first one with a value counts:

```typescript
{ name: 'customer', path: ['data.customer.id', 'data.customerId'] }
```

Keys come from what is stored, not from what `upcast` returns. So this belongs in the config, and needs a reindex.

## Personal Data

A log that never changes, and a person who wants to be forgotten: both are possible, if personal data is encrypted with a key per person.

```typescript
const store = createEventStore({
  storage,
  consistency,
  personalData: {
    // Whose data it is, and what to encrypt. With "?" if a field may be missing
    PersonRegistered: { subject: 'data.personId', fields: ['data.name', 'data.address', 'data.phone?'] }
  }
});

await store.append([{ type: 'PersonRegistered', data: { personId: 'p1', name: 'Alice', address: '...' } }], null);
// In the database: { personId: 'p1', name: { $encrypted: '...', key: '...', subject: 'p1' }, ... }
// Through the store: as you wrote it

await store.forget('p1');
// From now on: { personId: 'p1', name: null, address: null }
```

What happened stays, counts and sums still fit, only nobody can read whose it was.

**The keys** take care of themselves. With the first event of a person the store creates a random key and keeps it in the table `boundless_subject_keys` of the same database, one per person. Reading loads it from there, `forget()` deletes it. Whoever comes back gets a new key, and the old data stays unreadable. To keep the keys elsewhere, for example so that they are not in the backups of the events, give the store `subjectKeys`:

```typescript
createEventStore({
  storage,
  consistency,
  personalData,
  subjectKeys: {
    load: subjects => vault.getMany(subjects),                 // Map of subject → { id, key }
    create: (subject, key) => vault.putIfAbsent(subject, key), // returns the key that counts
    remove: subject => vault.delete(subject)
  }
});
```

**Changing the rules.** They only decide what is encrypted when an event is written. Reading does not need them: an encrypted value says itself whose it is. So you can change them at any time, and nothing becomes unreadable. But events that are already stored stay as they are:

```typescript
const { unencrypted } = await store.forget('p1');
// Not 0? Then that many events of p1 are still readable, from before there was a rule for a field.

await store.encryptPersonalData();   // encrypts them, for everybody
await store.forget('p1');
```

`encryptPersonalData()` is the only thing that changes stored events, so it only happens when you call it, or `npx boundlessdb encrypt --config ./personal-data.ts --db ./events.sqlite`. The application can keep running. Start all processes with the new rules first. The readable data can stay in unused parts of the database files until you run `VACUUM` (SQLite) or `VACUUM FULL events` (PostgreSQL), and in old backups.

What else you should know:

- **The subject stays readable.** Use a meaningless id, not an email address. Fields that are keys of the consistency config cannot be encrypted, the store refuses that.
- **Projections and snapshots** that contain personal data have to be built again after `forget()`, see `version`. The same goes for your own tables.
- **Backups** contain the keys as well, unless you keep them elsewhere. Forgetting is complete when the last backup with the key is gone.
- **How long `forget()` takes:** if the subject is also a key in the consistency config, it looks only at the events of this person. Otherwise it goes through all events of the types with rules.

AES-256-GCM, with what Node.js and browsers have built in. This is a tool for data protection, not legal advice.
