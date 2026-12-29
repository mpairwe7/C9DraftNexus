from __future__ import annotations

import json
import random
from pathlib import Path

from c9_draftnexus.draft_engine import (
    DRAFT_SCHEDULE,
    apply_draft_action,
    assert_series_invariants,
    create_series,
    get_available_champions,
    get_current_game,
    get_fearless_locked_set,
    record_game_result_and_advance,
    set_first_pick_side,
    state_from_dict,
    state_to_dict,
    swap_current_game_sides,
    undo_last_action,
)

FIXTURE_PATH = Path(__file__).resolve().parents[2] / "shared" / "fixtures" / "fearless-bo5-vectors.json"


def _load_fixture() -> dict:
    return json.loads(FIXTURE_PATH.read_text(encoding="utf-8"))


def test_shared_vectors_python() -> None:
    fixture = _load_fixture()
    schedule = [
        {"index": s.index, "side": s.side, "action": s.action, "phase": s.phase, "slot": s.slot}
        for s in DRAFT_SCHEDULE
    ]
    assert schedule == fixture["expectedSchedule"]

    for scenario in fixture["scenarios"]:
        created = create_series(
            series_id=scenario["seriesId"],
            team_a_id=scenario["teamAId"],
            team_b_id=scenario["teamBId"],
            champion_pool=fixture["championPool"],
            blue_team_id=scenario["blueTeamId"],
        )
        assert created.ok and created.value is not None
        state = created.value

        for step in scenario["steps"]:
            snapshot = state_to_dict(state)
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

            assert state_to_dict(state) == snapshot
            assert out.ok == step["expectOk"]
            if step["expectOk"]:
                assert out.value is not None
                state = out.value
                assert assert_series_invariants(state) == []
                if "expectSide" in step:
                    assert get_current_game(state).actions[-1].side == step["expectSide"]
            else:
                assert out.error is not None
                if "expectError" in step:
                    assert out.error.code == step["expectError"]
                if "expectLockedInGame" in step:
                    assert out.error.locked_in_game == step["expectLockedInGame"]

        roundtripped = state_from_dict(state_to_dict(state))
        assert state_to_dict(roundtripped) == state_to_dict(state)

        game = get_current_game(state)
        exp = scenario["expectFinal"]
        assert state.team_a_wins == exp["teamAWins"]
        assert state.team_b_wins == exp["teamBWins"]
        assert game.game_number == exp["currentGameNumber"]
        assert game.blue_team_id == exp["blueTeamId"]
        assert game.red_team_id == exp["redTeamId"]
        assert len(state.fearless_lockouts) == exp["fearlessLockoutCount"]
        assert state.completed == exp["completed"]
        assert state.winner_team_id == exp["winnerTeamId"]
        assert len(get_available_champions(state)) == exp["availableCount"]


def test_fuzz_50_bo5_series() -> None:
    fixture = _load_fixture()
    rng = random.Random(2026)
    for seed in range(50):
        created = create_series(
            series_id=f"py-fuzz-{seed}",
            team_a_id="CLOUD9",
            team_b_id="TL",
            champion_pool=fixture["championPool"],
            blue_team_id=rng.choice(["CLOUD9", "TL"]),
        )
        assert created.ok and created.value is not None
        state = created.value
        while not state.completed:
            locked = get_fearless_locked_set(state)
            if locked:
                sample_locked = sorted(locked)[0]
                rej = apply_draft_action(state, sample_locked)
                assert not rej.ok and rej.error is not None
                assert rej.error.code == "CHAMPION_FEARLESS_LOCKED"
            for _ in range(20):
                avail = get_available_champions(state)
                assert avail
                nxt = apply_draft_action(state, rng.choice(avail))
                assert nxt.ok and nxt.value is not None
                state = nxt.value
                assert assert_series_invariants(state) == []
            adv = record_game_result_and_advance(
                state,
                rng.choice(["CLOUD9", "TL"]),
                rng.choice(["CLOUD9", "TL"]),
            )
            assert adv.ok and adv.value is not None
            state = adv.value
            assert assert_series_invariants(state) == []


def test_invariants_catch_summary_divergence_and_lockout_metadata() -> None:
    fixture = _load_fixture()
    created = create_series("py-corrupt", "CLOUD9", "TL", fixture["championPool"], blue_team_id="CLOUD9")
    assert created.ok and created.value is not None
    state = created.value

    raw = state_to_dict(state)
    raw["games"][0]["gameNumber"] = 4
    raw["games"][0]["bluePicks"] = ["Azir"]
    raw["games"][0]["winnerTeamId"] = "CLOUD9"
    violations = assert_series_invariants(state_from_dict(raw))
    assert any("non-sequential game_number" in v for v in violations)
    assert any("diverge from actions" in v for v in violations)
    assert any("winner_team_id=None" in v for v in violations)

    for i in range(20):
        nxt = apply_draft_action(state, fixture["championPool"][i])
        assert nxt.ok and nxt.value is not None
        state = nxt.value
    adv = record_game_result_and_advance(state, "CLOUD9")
    assert adv.ok and adv.value is not None
    raw_adv = state_to_dict(adv.value)
    raw_adv["fearlessLockouts"][0]["pickedByTeamId"] = "TL"
    assert any("metadata mismatch" in v for v in assert_series_invariants(state_from_dict(raw_adv)))
