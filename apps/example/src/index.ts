import { createPostgresStore } from "@relay-ai/postgres";
import { RelayClient } from "@relay-ai/runtime";
import { classifyTicket, extractInvoice, summarizeDocument } from "./tasks.js";

const [name = "invoice", ...parts] = process.argv.slice(2);
const text = parts.join(" ") || "Invoice from Acme Inc. Total: USD 1,234.50";
const store = createPostgresStore(
  process.env.DATABASE_URL ?? "postgres://relay:relay@localhost:5432/relay",
);
const relay = new RelayClient(store);

try {
  const handle =
    name === "classification"
      ? await relay.run(classifyTicket, { text })
      : name === "summary"
        ? await relay.run(summarizeDocument, { title: "Example", text })
        : await relay.run(extractInvoice, { text }, { idempotencyKey: `example:${Date.now()}` });
  process.stdout.write(
    `Queued ${handle.id}. Inspect it at http://localhost:3000/runs/${handle.id}\n`,
  );
} finally {
  await store.close();
}
