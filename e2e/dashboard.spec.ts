import { expect, test } from "@playwright/test";

test("shows a failed-attempt timeline and successful fallback", async ({ page }) => {
  await page.goto("/");
  const run = page.getByRole("link", { name: /invoice-demo/ }).first();
  await expect(run).toBeVisible();
  await run.click();
  await expect(page.getByRole("heading", { name: "invoice-demo" })).toBeVisible();
  await expect(page.getByText("schema validation", { exact: false })).toBeVisible();
  await expect(page.getByText("Attempt 3", { exact: false })).toBeVisible();
  await expect(page.getByText("demo-gpt", { exact: true })).toBeVisible();
});

test("approves a review-required run", async ({ page }) => {
  await page.goto("/review");
  await expect(page.getByRole("heading", { name: "classification-review-demo" })).toBeVisible();
  await page.getByRole("button", { name: "Approve output" }).click();
  await expect(page.getByText("Succeeded", { exact: true })).toBeVisible();
  await expect(page.getByText("approved", { exact: true })).toBeVisible();
});
