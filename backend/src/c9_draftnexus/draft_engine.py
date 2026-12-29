from __future__ import annotations

from collections.abc import Sequence
from dataclasses import dataclass, replace
from typing import Any, Literal

Side = Literal["BLUE", "RED"]
ActionType = Literal["BAN", "PICK"]
DraftPhase = Literal["BAN_1", "PICK_1", "BAN_2", "PICK_2"]


@dataclass(frozen=True)
class DraftStepSpec:
    index: int
    side: Side
    action: ActionType
    phase: DraftPhase
    slot: int


@dataclass(frozen=True)
class DraftActionRecord:
    step_index: int
    side: Side
    team_id: str
    action: ActionType
    champion_id: str


@dataclass(frozen=True)
class DraftGameState:
    game_number: int
    blue_team_id: str
    red_team_id: str
    actions: tuple[DraftActionRecord, ...]
    blue_bans: tuple[str, ...]
    red_bans: tuple[str, ...]
    blue_picks: tuple[str, ...]
    red_picks: tuple[str, ...]
    winner_team_id: str | None
    completed: bool
    first_pick_side: Side = "BLUE"


@dataclass(frozen=True)
class FearlessLockoutEntry:
    champion_id: str
    game_number: int
    picked_by_team_id: str
    side: Side


@dataclass(frozen=True)
class DraftSeriesState:
    series_id: str
    format: Literal["BO5"]
    team_a_id: str
    team_b_id: str
    team_a_wins: int
    team_b_wins: int
    games: tuple[DraftGameState, ...]
    current_game_index: int
    fearless_lockouts: tuple[FearlessLockoutEntry, ...]
    champion_pool: tuple[str, ...]
    completed: bool
    winner_team_id: str | None


@dataclass(frozen=True)
class DraftError:
    code: str
    message: str
    champion_id: str | None = None
    locked_in_game: int | None = None


@dataclass(frozen=True)
class DraftResult:
    ok: bool
    value: DraftSeriesState | None = None
    error: DraftError | None = None


DRAFT_SCHEDULE: tuple[DraftStepSpec, ...] = (
    DraftStepSpec(0, "BLUE", "BAN", "BAN_1", 1),
    DraftStepSpec(1, "RED", "BAN", "BAN_1", 1),
    DraftStepSpec(2, "BLUE", "BAN", "BAN_1", 2),
    DraftStepSpec(3, "RED", "BAN", "BAN_1", 2),
    DraftStepSpec(4, "BLUE", "BAN", "BAN_1", 3),
    DraftStepSpec(5, "RED", "BAN", "BAN_1", 3),
    DraftStepSpec(6, "BLUE", "PICK", "PICK_1", 1),
    DraftStepSpec(7, "RED", "PICK", "PICK_1", 1),
    DraftStepSpec(8, "RED", "PICK", "PICK_1", 2),
    DraftStepSpec(9, "BLUE", "PICK", "PICK_1", 2),
    DraftStepSpec(10, "BLUE", "PICK", "PICK_1", 3),
    DraftStepSpec(11, "RED", "PICK", "PICK_1", 3),
    DraftStepSpec(12, "RED", "BAN", "BAN_2", 4),
    DraftStepSpec(13, "BLUE", "BAN", "BAN_2", 4),
    DraftStepSpec(14, "RED", "BAN", "BAN_2", 5),
    DraftStepSpec(15, "BLUE", "BAN", "BAN_2", 5),
    DraftStepSpec(16, "RED", "PICK", "PICK_2", 4),
    DraftStepSpec(17, "BLUE", "PICK", "PICK_2", 4),
    DraftStepSpec(18, "BLUE", "PICK", "PICK_2", 5),
    DraftStepSpec(19, "RED", "PICK", "PICK_2", 5),
)


RED_FIRST_SCHEDULE: tuple[DraftStepSpec, ...] = tuple(
    replace(step, side="RED" if step.side == "BLUE" else "BLUE") for step in DRAFT_SCHEDULE
)


def _ok(state: DraftSeriesState) -> DraftResult:
    return DraftResult(ok=True, value=state)


def _err(
    code: str,
    message: str,
    champion_id: str | None = None,
    locked_in_game: int | None = None,
) -> DraftResult:
    return DraftResult(
        ok=False,
        error=DraftError(
            code=code,
            message=message,
            champion_id=champion_id,
            locked_in_game=locked_in_game,
        ),
    )


def _make_empty_game(game_number: int, blue_team_id: str, red_team_id: str) -> DraftGameState:
    return DraftGameState(
        game_number=game_number,
        blue_team_id=blue_team_id,
        red_team_id=red_team_id,
        actions=(),
        blue_bans=(),
        red_bans=(),
        blue_picks=(),
        red_picks=(),
        winner_team_id=None,
        completed=False,
    )


def _resolve_sides(team_a_id: str, team_b_id: str, blue_team_id: str | None) -> tuple[str, str] | None:
    chosen = blue_team_id if blue_team_id is not None else team_a_id
    if chosen == team_a_id:
        return team_a_id, team_b_id
    if chosen == team_b_id:
        return team_b_id, team_a_id
    return None


def get_step_spec(step_index: int, first_pick_side: Side = "BLUE") -> DraftStepSpec | None:
    schedule = RED_FIRST_SCHEDULE if first_pick_side == "RED" else DRAFT_SCHEDULE
    if 0 <= step_index < len(schedule):
        return schedule[step_index]
    return None


def create_series(
    series_id: str,
    team_a_id: str,
    team_b_id: str,
    champion_pool: Sequence[str],
    blue_team_id: str | None = None,
) -> DraftResult:
    if not team_a_id or not team_b_id or team_a_id == team_b_id:
        return _err(
            "INVALID_SIDE_ASSIGNMENT",
            "Series requires two distinct non-empty team identifiers.",
        )
    sides = _resolve_sides(team_a_id, team_b_id, blue_team_id)
    if sides is None:
        return _err(
            "INVALID_SIDE_ASSIGNMENT",
            f"Blue side team '{blue_team_id}' is not part of series ({team_a_id} vs {team_b_id}).",
        )
    deduped = tuple(dict.fromkeys(champion_pool))
    game1 = _make_empty_game(1, sides[0], sides[1])
    return _ok(
        DraftSeriesState(
            series_id=series_id,
            format="BO5",
            team_a_id=team_a_id,
            team_b_id=team_b_id,
            team_a_wins=0,
            team_b_wins=0,
            games=(game1,),
            current_game_index=0,
            fearless_lockouts=(),
            champion_pool=deduped,
            completed=False,
            winner_team_id=None,
        )
    )


def get_current_game(state: DraftSeriesState) -> DraftGameState:
    return state.games[state.current_game_index]


def get_next_step(state: DraftSeriesState) -> tuple[DraftStepSpec, str] | None:
    if state.completed:
        return None
    game = get_current_game(state)
    if game.completed:
        return None
    spec = get_step_spec(len(game.actions), game.first_pick_side)
    if spec is None:
        return None
    team_id = game.blue_team_id if spec.side == "BLUE" else game.red_team_id
    return spec, team_id


def get_fearless_locked_set(state: DraftSeriesState) -> frozenset[str]:
    return frozenset(entry.champion_id for entry in state.fearless_lockouts)


def get_available_champions(state: DraftSeriesState) -> tuple[str, ...]:
    if state.completed:
        return ()
    game = get_current_game(state)
    if game.completed or len(game.actions) >= len(DRAFT_SCHEDULE):
        return ()
    blocked = set(get_fearless_locked_set(state))
    for action in game.actions:
        blocked.add(action.champion_id)
    return tuple(champ for champ in state.champion_pool if champ not in blocked)


def apply_draft_action(state: DraftSeriesState, champion_id: str) -> DraftResult:
    if state.completed:
        return _err(
            "SERIES_ALREADY_COMPLETE",
            "Cannot apply draft actions after the Bo5 series has completed.",
            champion_id=champion_id,
        )
    game = get_current_game(state)
    if game.completed or len(game.actions) >= len(DRAFT_SCHEDULE):
        return _err(
            "GAME_ALREADY_COMPLETE",
            f"Game {game.game_number} draft already has all {len(DRAFT_SCHEDULE)} actions.",
            champion_id=champion_id,
        )
    if champion_id not in state.champion_pool:
        return _err(
            "UNKNOWN_CHAMPION",
            f"Champion '{champion_id}' is not in the configured champion pool.",
            champion_id=champion_id,
        )
    for entry in state.fearless_lockouts:
        if entry.champion_id == champion_id:
            return _err(
                "CHAMPION_FEARLESS_LOCKED",
                f"Champion '{champion_id}' is Fearless-locked (picked in Game {entry.game_number}).",
                champion_id=champion_id,
                locked_in_game=entry.game_number,
            )
    if champion_id in game.blue_bans or champion_id in game.red_bans:
        return _err(
            "CHAMPION_ALREADY_BANNED",
            f"Champion '{champion_id}' has already been banned in Game {game.game_number}.",
            champion_id=champion_id,
        )
    if champion_id in game.blue_picks or champion_id in game.red_picks:
        return _err(
            "CHAMPION_ALREADY_PICKED",
            f"Champion '{champion_id}' has already been picked in Game {game.game_number}.",
            champion_id=champion_id,
        )

    spec = get_step_spec(len(game.actions), game.first_pick_side)
    if spec is None:
        return _err(
            "GAME_ALREADY_COMPLETE",
            f"Game {game.game_number} draft has no remaining steps.",
            champion_id=champion_id,
        )

    team_id = game.blue_team_id if spec.side == "BLUE" else game.red_team_id
    record = DraftActionRecord(spec.index, spec.side, team_id, spec.action, champion_id)
    next_game = DraftGameState(
        game_number=game.game_number,
        blue_team_id=game.blue_team_id,
        red_team_id=game.red_team_id,
        actions=game.actions + (record,),
        blue_bans=game.blue_bans + ((champion_id,) if spec.side == "BLUE" and spec.action == "BAN" else ()),
        red_bans=game.red_bans + ((champion_id,) if spec.side == "RED" and spec.action == "BAN" else ()),
        blue_picks=game.blue_picks + ((champion_id,) if spec.side == "BLUE" and spec.action == "PICK" else ()),
        red_picks=game.red_picks + ((champion_id,) if spec.side == "RED" and spec.action == "PICK" else ()),
        winner_team_id=game.winner_team_id,
        completed=game.completed,
        first_pick_side=game.first_pick_side,
    )
    games = list(state.games)
    games[state.current_game_index] = next_game
    return _ok(
        DraftSeriesState(
            series_id=state.series_id,
            format=state.format,
            team_a_id=state.team_a_id,
            team_b_id=state.team_b_id,
            team_a_wins=state.team_a_wins,
            team_b_wins=state.team_b_wins,
            games=tuple(games),
            current_game_index=state.current_game_index,
            fearless_lockouts=state.fearless_lockouts,
            champion_pool=state.champion_pool,
            completed=state.completed,
            winner_team_id=state.winner_team_id,
        )
    )


def undo_last_action(state: DraftSeriesState) -> DraftResult:
    if state.completed:
        return _err("SERIES_ALREADY_COMPLETE", "Cannot undo actions after the Bo5 series has completed.")
    game = get_current_game(state)
    if game.completed:
        return _err("GAME_ALREADY_COMPLETE", f"Cannot undo actions after Game {game.game_number} has completed.")
    if not game.actions:
        return _err("CANNOT_UNDO_EMPTY", f"Game {game.game_number} has no draft actions to undo.")

    last = game.actions[-1]
    next_game = DraftGameState(
        game_number=game.game_number,
        blue_team_id=game.blue_team_id,
        red_team_id=game.red_team_id,
        actions=game.actions[:-1],
        blue_bans=game.blue_bans[:-1] if last.side == "BLUE" and last.action == "BAN" else game.blue_bans,
        red_bans=game.red_bans[:-1] if last.side == "RED" and last.action == "BAN" else game.red_bans,
        blue_picks=game.blue_picks[:-1] if last.side == "BLUE" and last.action == "PICK" else game.blue_picks,
        red_picks=game.red_picks[:-1] if last.side == "RED" and last.action == "PICK" else game.red_picks,
        winner_team_id=game.winner_team_id,
        completed=game.completed,
        first_pick_side=game.first_pick_side,
    )
    games = list(state.games)
    games[state.current_game_index] = next_game
    return _ok(
        DraftSeriesState(
            series_id=state.series_id,
            format=state.format,
            team_a_id=state.team_a_id,
            team_b_id=state.team_b_id,
            team_a_wins=state.team_a_wins,
            team_b_wins=state.team_b_wins,
            games=tuple(games),
            current_game_index=state.current_game_index,
            fearless_lockouts=state.fearless_lockouts,
            champion_pool=state.champion_pool,
            completed=state.completed,
            winner_team_id=state.winner_team_id,
        )
    )


def swap_current_game_sides(state: DraftSeriesState) -> DraftResult:
    if state.completed:
        return _err("SERIES_ALREADY_COMPLETE", "Cannot swap sides after the Bo5 series has completed.")
    game = get_current_game(state)
    if game.completed:
        return _err("GAME_ALREADY_COMPLETE", f"Cannot swap sides after Game {game.game_number} has completed.")
    if game.actions:
        return _err(
            "CANNOT_SWAP_IN_PROGRESS",
            f"Cannot swap sides once Game {game.game_number} draft has started.",
        )

    swapped = DraftGameState(
        game_number=game.game_number,
        blue_team_id=game.red_team_id,
        red_team_id=game.blue_team_id,
        actions=game.actions,
        blue_bans=game.blue_bans,
        red_bans=game.red_bans,
        blue_picks=game.blue_picks,
        red_picks=game.red_picks,
        winner_team_id=game.winner_team_id,
        completed=game.completed,
        first_pick_side=game.first_pick_side,
    )
    games = list(state.games)
    games[state.current_game_index] = swapped
    return _ok(
        DraftSeriesState(
            series_id=state.series_id,
            format=state.format,
            team_a_id=state.team_a_id,
            team_b_id=state.team_b_id,
            team_a_wins=state.team_a_wins,
            team_b_wins=state.team_b_wins,
            games=tuple(games),
            current_game_index=state.current_game_index,
            fearless_lockouts=state.fearless_lockouts,
            champion_pool=state.champion_pool,
            completed=state.completed,
            winner_team_id=state.winner_team_id,
        )
    )


def set_first_pick_side(state: DraftSeriesState, side: Side) -> DraftResult:
    if state.completed:
        return _err("SERIES_ALREADY_COMPLETE", "Cannot change pick order after the Bo5 series has completed.")
    game = get_current_game(state)
    if game.completed:
        return _err(
            "GAME_ALREADY_COMPLETE",
            f"Cannot change pick order after Game {game.game_number} has completed.",
        )
    if game.actions:
        return _err(
            "CANNOT_SWAP_IN_PROGRESS",
            f"Cannot change pick order once Game {game.game_number} draft has started.",
        )
    games = list(state.games)
    games[state.current_game_index] = replace(game, first_pick_side=side)
    return _ok(replace(state, games=tuple(games)))


def record_game_result_and_advance(
    state: DraftSeriesState,
    winner_team_id: str,
    next_blue_team_id: str | None = None,
) -> DraftResult:
    if state.completed:
        return _err(
            "SERIES_ALREADY_COMPLETE",
            "Cannot record game result after the Bo5 series has completed.",
        )
    game = get_current_game(state)
    if game.completed:
        return _err("GAME_ALREADY_COMPLETE", f"Game {game.game_number} result has already been recorded.")
    if len(game.actions) < len(DRAFT_SCHEDULE):
        return _err(
            "GAME_NOT_COMPLETE",
            f"Game {game.game_number} requires all {len(DRAFT_SCHEDULE)} draft actions before recording a winner.",
        )
    if winner_team_id not in (state.team_a_id, state.team_b_id):
        return _err(
            "INVALID_WINNER",
            f"Winner '{winner_team_id}' is not part of series ({state.team_a_id} vs {state.team_b_id}).",
        )

    new_lockouts = tuple(
        FearlessLockoutEntry(a.champion_id, game.game_number, a.team_id, a.side)
        for a in game.actions
        if a.action == "PICK"
    )
    completed_game = DraftGameState(
        game_number=game.game_number,
        blue_team_id=game.blue_team_id,
        red_team_id=game.red_team_id,
        actions=game.actions,
        blue_bans=game.blue_bans,
        red_bans=game.red_bans,
        blue_picks=game.blue_picks,
        red_picks=game.red_picks,
        winner_team_id=winner_team_id,
        completed=True,
        first_pick_side=game.first_pick_side,
    )
    team_a_wins = state.team_a_wins + (1 if winner_team_id == state.team_a_id else 0)
    team_b_wins = state.team_b_wins + (1 if winner_team_id == state.team_b_id else 0)
    games = list(state.games)
    games[state.current_game_index] = completed_game
    all_lockouts = state.fearless_lockouts + new_lockouts

    if team_a_wins >= 3 or team_b_wins >= 3:
        return _ok(
            DraftSeriesState(
                series_id=state.series_id,
                format=state.format,
                team_a_id=state.team_a_id,
                team_b_id=state.team_b_id,
                team_a_wins=team_a_wins,
                team_b_wins=team_b_wins,
                games=tuple(games),
                current_game_index=state.current_game_index,
                fearless_lockouts=all_lockouts,
                champion_pool=state.champion_pool,
                completed=True,
                winner_team_id=winner_team_id,
            )
        )

    sides = _resolve_sides(
        state.team_a_id,
        state.team_b_id,
        next_blue_team_id if next_blue_team_id is not None else game.red_team_id,
    )
    if sides is None:
        return _err(
            "INVALID_SIDE_ASSIGNMENT",
            f"Blue side team '{next_blue_team_id}' is not part of series ({state.team_a_id} vs {state.team_b_id}).",
        )
    games.append(_make_empty_game(game.game_number + 1, sides[0], sides[1]))
    return _ok(
        DraftSeriesState(
            series_id=state.series_id,
            format=state.format,
            team_a_id=state.team_a_id,
            team_b_id=state.team_b_id,
            team_a_wins=team_a_wins,
            team_b_wins=team_b_wins,
            games=tuple(games),
            current_game_index=state.current_game_index + 1,
            fearless_lockouts=all_lockouts,
            champion_pool=state.champion_pool,
            completed=False,
            winner_team_id=None,
        )
    )


def assert_series_invariants(state: DraftSeriesState) -> list[str]:
    violations: list[str] = []
    pool = set(state.champion_pool)

    if not state.team_a_id.strip() or not state.team_b_id.strip():
        violations.append("Series team IDs must be non-empty.")
    if state.team_a_id == state.team_b_id:
        violations.append("Series team_a_id and team_b_id must be distinct.")
    if not (1 <= len(state.games) <= 5):
        violations.append(f"Expected 1..5 games in Bo5, got {len(state.games)}.")
    if not (0 <= state.current_game_index < len(state.games)):
        violations.append(f"Invalid current_game_index {state.current_game_index}.")

    prior_picked: set[str] = set()
    counted_a = 0
    counted_b = 0
    completed_games = 0

    expected_lockouts_meta: dict[str, tuple[int, str, str]] = {}
    for g_idx, game in enumerate(state.games):
        if game.game_number != g_idx + 1:
            violations.append(f"Game index {g_idx} has non-sequential game_number {game.game_number}.")
        if game.blue_team_id == game.red_team_id:
            violations.append(f"Game {game.game_number} assigns same team to both sides.")
        if {game.blue_team_id, game.red_team_id} != {state.team_a_id, state.team_b_id}:
            violations.append(f"Game {game.game_number} sides do not match series teams.")

        seen_in_game: set[str] = set()
        picked_in_game: list[str] = []
        for idx, action in enumerate(game.actions):
            spec = get_step_spec(idx, game.first_pick_side)
            if spec is None:
                violations.append(f"Game {game.game_number} exceeded 20 actions at index {idx}.")
                continue
            if (action.step_index, action.side, action.action) != (spec.index, spec.side, spec.action):
                violations.append(f"Game {game.game_number} step {idx} violates canonical draft schedule.")
            expected_team = game.blue_team_id if spec.side == "BLUE" else game.red_team_id
            if action.team_id != expected_team:
                violations.append(f"Game {game.game_number} step {idx} team_id mismatch.")
            if action.champion_id not in pool:
                violations.append(f"Game {game.game_number} references unknown champion '{action.champion_id}'.")
            if action.champion_id in seen_in_game:
                violations.append(f"Game {game.game_number} duplicates champion '{action.champion_id}'.")
            if action.champion_id in prior_picked:
                violations.append(f"Game {game.game_number} violates Fearless lockout for '{action.champion_id}'.")
            seen_in_game.add(action.champion_id)
            if action.action == "PICK":
                picked_in_game.append(action.champion_id)

        exp_bb = tuple(a.champion_id for a in game.actions if a.side == "BLUE" and a.action == "BAN")
        exp_rb = tuple(a.champion_id for a in game.actions if a.side == "RED" and a.action == "BAN")
        exp_bp = tuple(a.champion_id for a in game.actions if a.side == "BLUE" and a.action == "PICK")
        exp_rp = tuple(a.champion_id for a in game.actions if a.side == "RED" and a.action == "PICK")
        if (game.blue_bans, game.red_bans, game.blue_picks, game.red_picks) != (exp_bb, exp_rb, exp_bp, exp_rp):
            violations.append(f"Game {game.game_number} pick/ban summary arrays diverge from actions.")

        if game.completed:
            completed_games += 1
            if len(game.actions) != len(DRAFT_SCHEDULE):
                violations.append(f"Completed Game {game.game_number} has {len(game.actions)} actions instead of 20.")
            if game.winner_team_id == state.team_a_id:
                counted_a += 1
            elif game.winner_team_id == state.team_b_id:
                counted_b += 1
            else:
                violations.append(f"Completed Game {game.game_number} has invalid winner '{game.winner_team_id}'.")
            prior_picked.update(picked_in_game)
            for action in game.actions:
                if action.action == "PICK":
                    expected_lockouts_meta[action.champion_id] = (game.game_number, action.team_id, action.side)
        elif game.winner_team_id is not None:
            violations.append(f"Incomplete Game {game.game_number} must have winner_team_id=None.")
        if game.completed and g_idx != completed_games - 1:
            violations.append(f"Completed Game {game.game_number} cannot appear after an incomplete game.")

    expected_complete = max(state.team_a_wins, state.team_b_wins) == 3
    expected_game_count = completed_games if expected_complete else completed_games + 1
    if len(state.games) != expected_game_count:
        violations.append(
            f"Expected {expected_game_count} games for {completed_games} completed games, got {len(state.games)}."
        )
    expected_index = completed_games - 1 if expected_complete else completed_games
    if state.current_game_index != expected_index:
        violations.append(
            f"Expected current_game_index {expected_index}, got {state.current_game_index}."
        )

    if (state.team_a_wins, state.team_b_wins) != (counted_a, counted_b):
        violations.append(
            f"Series score ({state.team_a_wins}-{state.team_b_wins}) disagrees with game winners ({counted_a}-{counted_b})."
        )
    if len(state.fearless_lockouts) != completed_games * 10:
        violations.append(
            f"Expected {completed_games * 10} Fearless lockouts, got {len(state.fearless_lockouts)}."
        )
    locked_set = {entry.champion_id for entry in state.fearless_lockouts}
    if len(locked_set) != len(state.fearless_lockouts) or locked_set != prior_picked:
        violations.append("fearless_lockouts set does not match completed game picks.")
    else:
        for entry in state.fearless_lockouts:
            if expected_lockouts_meta.get(entry.champion_id) != (
                entry.game_number,
                entry.picked_by_team_id,
                entry.side,
            ):
                violations.append(f"Fearless lockout metadata mismatch for '{entry.champion_id}'.")

    if state.completed != expected_complete:
        violations.append(f"Series completed={state.completed} disagrees with score.")
    if state.completed:
        expected_winner = state.team_a_id if state.team_a_wins == 3 else state.team_b_id
        if state.winner_team_id != expected_winner:
            violations.append(f"Series winner mismatch: got {state.winner_team_id}, expected {expected_winner}.")
    elif state.winner_team_id is not None:
        violations.append("Incomplete series must have winner_team_id=None.")

    return violations


def state_to_dict(state: DraftSeriesState) -> dict[str, Any]:
    return {
        "seriesId": state.series_id,
        "format": state.format,
        "teamAId": state.team_a_id,
        "teamBId": state.team_b_id,
        "teamAWins": state.team_a_wins,
        "teamBWins": state.team_b_wins,
        "games": [
            {
                "gameNumber": g.game_number,
                "blueTeamId": g.blue_team_id,
                "redTeamId": g.red_team_id,
                **({"firstPickSide": "RED"} if g.first_pick_side == "RED" else {}),
                "actions": [
                    {
                        "stepIndex": a.step_index,
                        "side": a.side,
                        "teamId": a.team_id,
                        "action": a.action,
                        "championId": a.champion_id,
                    }
                    for a in g.actions
                ],
                "blueBans": list(g.blue_bans),
                "redBans": list(g.red_bans),
                "bluePicks": list(g.blue_picks),
                "redPicks": list(g.red_picks),
                "winnerTeamId": g.winner_team_id,
                "completed": g.completed,
            }
            for g in state.games
        ],
        "currentGameIndex": state.current_game_index,
        "fearlessLockouts": [
            {
                "championId": e.champion_id,
                "gameNumber": e.game_number,
                "pickedByTeamId": e.picked_by_team_id,
                "side": e.side,
            }
            for e in state.fearless_lockouts
        ],
        "championPool": list(state.champion_pool),
        "completed": state.completed,
        "winnerTeamId": state.winner_team_id,
    }


def state_from_dict(data: dict[str, Any]) -> DraftSeriesState:
    return DraftSeriesState(
        series_id=data["seriesId"],
        format=data["format"],
        team_a_id=data["teamAId"],
        team_b_id=data["teamBId"],
        team_a_wins=int(data["teamAWins"]),
        team_b_wins=int(data["teamBWins"]),
        games=tuple(
            DraftGameState(
                game_number=int(g["gameNumber"]),
                blue_team_id=g["blueTeamId"],
                red_team_id=g["redTeamId"],
                actions=tuple(
                    DraftActionRecord(
                        step_index=int(a["stepIndex"]),
                        side=a["side"],
                        team_id=a["teamId"],
                        action=a["action"],
                        champion_id=a["championId"],
                    )
                    for a in g["actions"]
                ),
                blue_bans=tuple(g["blueBans"]),
                red_bans=tuple(g["redBans"]),
                blue_picks=tuple(g["bluePicks"]),
                red_picks=tuple(g["redPicks"]),
                winner_team_id=g.get("winnerTeamId"),
                completed=bool(g.get("completed", False)),
                first_pick_side=g.get("firstPickSide", "BLUE"),
            )
            for g in data["games"]
        ),
        current_game_index=int(data["currentGameIndex"]),
        fearless_lockouts=tuple(
            FearlessLockoutEntry(
                champion_id=e["championId"],
                game_number=int(e["gameNumber"]),
                picked_by_team_id=e["pickedByTeamId"],
                side=e["side"],
            )
            for e in data["fearlessLockouts"]
        ),
        champion_pool=tuple(data["championPool"]),
        completed=bool(data.get("completed", False)),
        winner_team_id=data.get("winnerTeamId"),
    )
