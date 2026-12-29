import type { DraftGameState, DraftStepSpec, Side } from "./types.ts";

export const DRAFT_SCHEDULE: readonly DraftStepSpec[] = Object.freeze([
  Object.freeze({ index: 0, side: "BLUE", action: "BAN", phase: "BAN_1", slot: 1 }),
  Object.freeze({ index: 1, side: "RED", action: "BAN", phase: "BAN_1", slot: 1 }),
  Object.freeze({ index: 2, side: "BLUE", action: "BAN", phase: "BAN_1", slot: 2 }),
  Object.freeze({ index: 3, side: "RED", action: "BAN", phase: "BAN_1", slot: 2 }),
  Object.freeze({ index: 4, side: "BLUE", action: "BAN", phase: "BAN_1", slot: 3 }),
  Object.freeze({ index: 5, side: "RED", action: "BAN", phase: "BAN_1", slot: 3 }),
  Object.freeze({ index: 6, side: "BLUE", action: "PICK", phase: "PICK_1", slot: 1 }),
  Object.freeze({ index: 7, side: "RED", action: "PICK", phase: "PICK_1", slot: 1 }),
  Object.freeze({ index: 8, side: "RED", action: "PICK", phase: "PICK_1", slot: 2 }),
  Object.freeze({ index: 9, side: "BLUE", action: "PICK", phase: "PICK_1", slot: 2 }),
  Object.freeze({ index: 10, side: "BLUE", action: "PICK", phase: "PICK_1", slot: 3 }),
  Object.freeze({ index: 11, side: "RED", action: "PICK", phase: "PICK_1", slot: 3 }),
  Object.freeze({ index: 12, side: "RED", action: "BAN", phase: "BAN_2", slot: 4 }),
  Object.freeze({ index: 13, side: "BLUE", action: "BAN", phase: "BAN_2", slot: 4 }),
  Object.freeze({ index: 14, side: "RED", action: "BAN", phase: "BAN_2", slot: 5 }),
  Object.freeze({ index: 15, side: "BLUE", action: "BAN", phase: "BAN_2", slot: 5 }),
  Object.freeze({ index: 16, side: "RED", action: "PICK", phase: "PICK_2", slot: 4 }),
  Object.freeze({ index: 17, side: "BLUE", action: "PICK", phase: "PICK_2", slot: 4 }),
  Object.freeze({ index: 18, side: "BLUE", action: "PICK", phase: "PICK_2", slot: 5 }),
  Object.freeze({ index: 19, side: "RED", action: "PICK", phase: "PICK_2", slot: 5 }),
]);

const RED_FIRST_SCHEDULE: readonly DraftStepSpec[] = Object.freeze(
  DRAFT_SCHEDULE.map((step) =>
    Object.freeze({ ...step, side: step.side === "BLUE" ? ("RED" as const) : ("BLUE" as const) }),
  ),
);

export function getFirstPickSide(game: Pick<DraftGameState, "firstPickSide">): Side {
  return game.firstPickSide ?? "BLUE";
}

export function getStepSpec(stepIndex: number, firstPickSide: Side = "BLUE"): DraftStepSpec | null {
  const schedule = firstPickSide === "RED" ? RED_FIRST_SCHEDULE : DRAFT_SCHEDULE;
  return schedule[stepIndex] ?? null;
}
