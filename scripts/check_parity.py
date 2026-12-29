from __future__ import annotations

import json
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "backend" / "src"))

from c9_draftnexus.draft_engine import (  # noqa: E402
    DRAFT_SCHEDULE,
    apply_draft_action,
    assert_series_invariants,
    create_series,
    get_available_champions,
    get_current_game,
    record_game_result_and_advance,
    set_first_pick_side,
    state_to_dict,
    swap_current_game_sides,
    undo_last_action,
)


def run_python_vectors(fixture: dict) -> list[dict]:
    schedule = [
        {"index": s.index, "side": s.side, "action": s.action, "phase": s.phase, "slot": s.slot}
        for s in DRAFT_SCHEDULE
    ]
    assert schedule == fixture["expectedSchedule"], "Python DRAFT_SCHEDULE mismatch"

    results = []
    for scenario in fixture["scenarios"]:
        res = create_series(
            series_id=scenario["seriesId"],
            team_a_id=scenario["teamAId"],
            team_b_id=scenario["teamBId"],
            champion_pool=fixture["championPool"],
            blue_team_id=scenario["blueTeamId"],
        )
        assert res.ok and res.value is not None
        state = res.value
        trace = []
        for step in scenario["steps"]:
            op = step["op"]
            if op == "action":
                out = apply_draft_action(state, step["championId"])
            elif op == "undo":
                out = undo_last_action(state)
            elif op == "swap_sides":
                out = swap_current_game_sides(state)
            elif op == "first_pick":
                out = set_first_pick_side(state, step["side"])
            else:
                out = record_game_result_and_advance(
                    state, step["winnerTeamId"], step.get("nextBlueTeamId")
                )
            assert out.ok == step["expectOk"], f"Python step failed in {scenario['name']}: {step} -> {out}"
            if out.ok and out.value is not None:
                state = out.value
                violations = assert_series_invariants(state)
                assert not violations, f"Invariants violated in {scenario['name']}: {violations}"
                trace.append({"op": op, "ok": True, "error": None, "lockedInGame": None})
            else:
                assert out.error is not None
                if "expectError" in step:
                    assert out.error.code == step["expectError"]
                if "expectLockedInGame" in step:
                    assert out.error.locked_in_game == step["expectLockedInGame"]
                trace.append(
                    {
                        "op": op,
                        "ok": False,
                        "error": out.error.code,
                        "lockedInGame": out.error.locked_in_game,
                    }
                )
        game = get_current_game(state)
        final = {
            "teamAWins": state.team_a_wins,
            "teamBWins": state.team_b_wins,
            "currentGameNumber": game.game_number,
            "blueTeamId": game.blue_team_id,
            "redTeamId": game.red_team_id,
            "fearlessLockoutCount": len(state.fearless_lockouts),
            "completed": state.completed,
            "winnerTeamId": state.winner_team_id,
            "availableCount": len(get_available_champions(state)),
        }
        assert final == scenario["expectFinal"], f"Python final mismatch in {scenario['name']}: {final}"
        results.append(
            {"name": scenario["name"], "trace": trace, "final": final, "state": state_to_dict(state)}
        )
    return results


def run_ts_vectors() -> list[dict]:
    script = r"""
import fs from 'node:fs';
import {
  DRAFT_SCHEDULE, createSeries, applyDraftAction, undoLastAction,
  swapCurrentGameSides, setFirstPickSide, recordGameResultAndAdvance, getCurrentGame,
  getAvailableChampions, assertSeriesInvariants
} from './packages/draft-engine/src/index.ts';

const fixture = JSON.parse(fs.readFileSync('./shared/fixtures/fearless-bo5-vectors.json', 'utf8'));
if (JSON.stringify(DRAFT_SCHEDULE) !== JSON.stringify(fixture.expectedSchedule)) {
  throw new Error('TS DRAFT_SCHEDULE mismatch');
}
const results = [];
for (const scenario of fixture.scenarios) {
  const init = createSeries({
    seriesId: scenario.seriesId,
    teamAId: scenario.teamAId,
    teamBId: scenario.teamBId,
    blueTeamId: scenario.blueTeamId,
    championPool: fixture.championPool,
  });
  if (!init.ok) throw new Error('init failed');
  let state = init.value;
  const trace = [];
  for (const step of scenario.steps) {
    let out;
    if (step.op === 'action') out = applyDraftAction(state, step.championId);
    else if (step.op === 'undo') out = undoLastAction(state);
    else if (step.op === 'swap_sides') out = swapCurrentGameSides(state);
    else if (step.op === 'first_pick') out = setFirstPickSide(state, step.side);
    else out = recordGameResultAndAdvance(state, step.winnerTeamId, step.nextBlueTeamId);
    if (out.ok !== step.expectOk) throw new Error(`TS step mismatch in ${scenario.name}`);
    if (out.ok) {
      state = out.value;
      const v = assertSeriesInvariants(state);
      if (v.length) throw new Error(`TS invariant failed: ${v.join('; ')}`);
      trace.push({ op: step.op, ok: true, error: null, lockedInGame: null });
    } else {
      trace.push({
        op: step.op,
        ok: false,
        error: out.error.code,
        lockedInGame: out.error.lockedInGame ?? null,
      });
    }
  }
  const game = getCurrentGame(state);
  results.push({
    name: scenario.name,
    trace,
    state,
    final: {
      teamAWins: state.teamAWins,
      teamBWins: state.teamBWins,
      currentGameNumber: game.gameNumber,
      blueTeamId: game.blueTeamId,
      redTeamId: game.redTeamId,
      fearlessLockoutCount: state.fearlessLockouts.length,
      completed: state.completed,
      winnerTeamId: state.winnerTeamId,
      availableCount: getAvailableChampions(state).length,
    },
  });
}
console.log(JSON.stringify(results));
"""
    proc = subprocess.run(
        ["node", "--input-type=module", "-e", script],
        cwd=str(ROOT),
        capture_output=True,
        text=True,
        check=True,
    )
    return json.loads(proc.stdout)


def main() -> None:
    fixture = json.loads((ROOT / "shared" / "fixtures" / "fearless-bo5-vectors.json").read_text())
    py_out = run_python_vectors(fixture)
    ts_out = run_ts_vectors()
    if py_out != ts_out:
        print("PARITY MISMATCH")
        print("PYTHON:", json.dumps(py_out, indent=2))
        print("TYPESCRIPT:", json.dumps(ts_out, indent=2))
        sys.exit(1)
    print(f"PASS: TS and Python draft engines match identically across {len(py_out)} vector scenarios.")


if __name__ == "__main__":
    main()
