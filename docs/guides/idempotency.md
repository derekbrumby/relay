# Idempotency and side-effect boundaries

```ts
await relay.run(task, input, { idempotencyKey: `invoice:${invoiceId}` });
```

The key is scoped to a task version. Submitting it again returns the existing run, whether that run is active or terminal. This prevents common duplicate submissions but is not an exactly-once guarantee for code inside a task.

Relay workers use leases and at-least-once execution. A provider may complete a call immediately before a worker crashes, leaving Relay unable to persist the response. Recovery executes another attempt. Provider-side idempotency controls should be used when available.

Do not put unrelated business side effects inside a task:

```ts
const run = await relay.run(extractInvoice, input, { idempotencyKey });
const invoice = await run.result();
await payments.charge({ idempotencyKey: `charge:${run.id}`, invoice });
```

The payment system needs its own idempotency key. Relay cannot make a remote system transactional with its PostgreSQL state.
