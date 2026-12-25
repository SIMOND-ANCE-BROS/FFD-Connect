import {
  type AppliedMigrationRow,
  isSchemaUpToDate,
  readShippedMigrations,
} from "./schema-state.util";

const DONE = new Date("2026-01-01T00:00:00Z");

function row(
  name: string,
  overrides: Partial<AppliedMigrationRow> = {},
): AppliedMigrationRow {
  return {
    migration_name: name,
    finished_at: DONE,
    rolled_back_at: null,
    ...overrides,
  };
}

describe("isSchemaUpToDate", () => {
  it("is true when every shipped migration is finished", () => {
    expect(isSchemaUpToDate(["a", "b"], [row("a"), row("b")])).toBe(true);
  });

  it("is true for an older image after a rollback", () => {
    expect(isSchemaUpToDate(["a"], [row("a"), row("b")])).toBe(true);
  });

  it("is false when a shipped migration is missing", () => {
    expect(isSchemaUpToDate(["a", "b"], [row("a")])).toBe(false);
  });

  it("is false when any migration is left in a failed state", () => {
    expect(
      isSchemaUpToDate(["a"], [row("a"), row("b", { finished_at: null })]),
    ).toBe(false);
  });

  it("is false when a shipped migration was only rolled back", () => {
    expect(
      isSchemaUpToDate(
        ["a"],
        [row("a", { finished_at: null, rolled_back_at: DONE })],
      ),
    ).toBe(false);
  });

  it("ignores a rolled-back attempt once the migration was re-applied", () => {
    expect(
      isSchemaUpToDate(
        ["a"],
        [row("a", { finished_at: null, rolled_back_at: DONE }), row("a")],
      ),
    ).toBe(true);
  });

  it("is false when the image ships no migration (unexpected layout)", () => {
    expect(isSchemaUpToDate([], [row("a")])).toBe(false);
  });
});

describe("readShippedMigrations", () => {
  it("lists the migration folders, not the lock file next to them", () => {
    const names = readShippedMigrations();
    expect(names.length).toBeGreaterThan(0);
    expect(names.every((name) => /^\d{14}_\w+$/.test(name))).toBe(true);
  });
});
