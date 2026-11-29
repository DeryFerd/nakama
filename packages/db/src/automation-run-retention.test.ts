import { describe, expect, test } from "bun:test";
import { createInMemoryDatabaseAdapter } from "./index";

async function seedAutomation(
  db: ReturnType<typeof createInMemoryDatabaseAdapter>
) {
  const now = new Date().toISOString();

  await db.upsertProfile({
    createdAt: now,
    id: "profile_a",
    isSuper: false,
    model: null,
    name: "A",
    systemPrompt: "a",
    updatedAt: now,
  });
  await db.upsertAutomation({
    createdAt: now,
    definition: { trigger: { type: "manual" } },
    enabled: true,
    id: "auto_a",
    name: "Auto",
    profileId: "profile_a",
    updatedAt: now,
    version: 1,
  });
}

function runId(index: number): string {
  return `arun_${String(index).padStart(3, "0")}`;
}

describe("automation run retention", () => {
  test("keeps the newest 100 runs per automation and deletes older rows", async () => {
    const db = createInMemoryDatabaseAdapter();
    const base = Date.now();

    await seedAutomation(db);

    for (let index = 0; index < 100; index += 1) {
      const startedAt = new Date(base + index * 1000).toISOString();

      await db.insertAutomationRun({
        automationId: "auto_a",
        completedAt: startedAt,
        error: null,
        id: runId(index),
        output: null,
        startedAt,
        status: "completed",
      });

      if (index === 0) {
        await db.insertAutomationRunStep({
          args: "{}",
          completedAt: startedAt,
          position: 0,
          result: "ok",
          runId: runId(index),
          startedAt,
          status: "completed",
          toolCallId: "tc_000",
          toolGroupId: null,
          toolName: "echo",
        });
      }
    }

    const newestAt = new Date(base + 100 * 1000).toISOString();

    await db.insertAutomationRun({
      automationId: "auto_a",
      completedAt: newestAt,
      error: null,
      id: runId(100),
      output: null,
      startedAt: newestAt,
      status: "completed",
    });

    const runs = await db.listAutomationRuns("auto_a", 200);

    expect(runs).toHaveLength(100);
    expect(runs.some((run) => run.id === runId(100))).toBe(true);
    expect(runs.some((run) => run.id === runId(0))).toBe(false);

    // FK cascade is off, so the pruned run's steps must be gone too.
    expect(await db.listAutomationRunSteps(runId(0))).toHaveLength(0);
  });

  test("never prunes a run that is still running", async () => {
    const db = createInMemoryDatabaseAdapter();
    const base = Date.now();

    await seedAutomation(db);

    await db.insertAutomationRun({
      automationId: "auto_a",
      completedAt: null,
      error: null,
      id: "arun_running",
      output: null,
      startedAt: new Date(base).toISOString(),
      status: "running",
    });

    for (let index = 0; index <= 100; index += 1) {
      const startedAt = new Date(base + (index + 1) * 1000).toISOString();

      await db.insertAutomationRun({
        automationId: "auto_a",
        completedAt: startedAt,
        error: null,
        id: runId(index),
        output: null,
        startedAt,
        status: "completed",
      });
    }

    const runs = await db.listAutomationRuns("auto_a", 300);

    expect(runs.some((run) => run.id === "arun_running")).toBe(true);
    expect(runs.some((run) => run.id === runId(0))).toBe(false);
    expect(runs).toHaveLength(101);
  });
});
