from __future__ import annotations

import math
import random
import time

import numpy as np
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import brier_score_loss
from sklearn.model_selection import StratifiedGroupKFold

from c9_draftnexus.analytics.store import AnalyticsStore, ChampionAgg, confidence_tier
from c9_draftnexus.catalog import CHAMPION_BY_ID, Role
from c9_draftnexus.draft_engine import (
    DraftSeriesState,
    get_available_champions,
    get_current_game,
    get_next_step,
)
from c9_draftnexus.models import (
    EvidenceRecord,
    RecommendationItem,
    RecommendResponse,
    RoleStressScore,
    SimulateResponse,
    WinProbEstimate,
)

ROLES: tuple[Role, ...] = ("TOP", "JNG", "MID", "BOT", "SUP")
PRIOR_N = 6.0
PRIOR_P = 0.5

SYNERGY_PAIRS: dict[str, set[str]] = {
    "engage": {"teamfight", "dive", "follow-up", "pick"},
    "poke": {"siege", "disengage", "safe", "prio"},
    "protect": {"hypercarry", "peel", "scaling", "enchanter"},
    "pick": {"global", "mobility", "burst", "early"},
}

COUNTER_EDGES: dict[str, set[str]] = {
    "anti-dash": {"dive", "mobility", "assassin"},
    "anti-dive": {"dive", "engage", "bruiser"},
    "anti-ap": {"ap", "control", "burst"},
    "anti-poke": {"poke", "siege"},
    "lane": {"scaling", "hypercarry"},
}


def _champion_role(champion_id: str) -> Role:
    meta = CHAMPION_BY_ID.get(champion_id)
    return meta["role"] if meta is not None else "MID"


def _champion_tags(champion_id: str) -> set[str]:
    meta = CHAMPION_BY_ID.get(champion_id)
    return set(meta["tags"]) if meta is not None else set()


def _champion_display(champion_id: str) -> str:
    meta = CHAMPION_BY_ID.get(champion_id)
    return meta["displayName"] if meta is not None else champion_id


def _shrunk_win_rate(wins: int, games: int, prior_p: float = PRIOR_P, prior_n: float = PRIOR_N) -> float:
    return (wins + prior_p * prior_n) / (games + prior_n)


def _tag_delta(candidate_id: str, ally_picks: list[str], enemy_picks: list[str]) -> tuple[float, float]:
    c_tags = _champion_tags(candidate_id)
    ally_tags: set[str] = set()
    for a in ally_picks:
        ally_tags.update(_champion_tags(a))
    enemy_tags: set[str] = set()
    for e in enemy_picks:
        enemy_tags.update(_champion_tags(e))

    syn_hits = sum(
        1
        for src, targets in SYNERGY_PAIRS.items()
        if (src in c_tags and ally_tags & targets) or (src in ally_tags and c_tags & targets)
    )
    cnt_hits = sum(
        1 for src, targets in COUNTER_EDGES.items() if src in c_tags and enemy_tags & targets
    )
    return round(min(0.06, syn_hits * 0.014), 4), round(min(0.06, cnt_hits * 0.016), 4)


def _build_fold_features(
    games: list[dict[str, object]],
    indices: list[int],
    picks_map: dict[str, int],
    wins_map: dict[str, int],
    leave_one_out: bool,
) -> tuple[np.ndarray, np.ndarray]:
    x_rows: list[list[float]] = []
    y_rows: list[int] = []
    for idx in indices:
        g = games[idx]
        blue_picks = g["blue_picks"]
        red_picks = g["red_picks"]
        game_num = int(g["game_number"])
        assert isinstance(blue_picks, list) and isinstance(red_picks, list)
        blue_won = 1 if g["winner_team_id"] == g["blue_team_id"] else 0
        sub_b = blue_won if leave_one_out else 0
        sub_r = (1 - blue_won) if leave_one_out else 0
        sub_n = 1 if leave_one_out else 0
        b_wr = (
            float(
                np.mean(
                    [
                        _shrunk_win_rate(wins_map.get(c, 0) - sub_b, max(0, picks_map.get(c, 0) - sub_n))
                        for c in blue_picks
                    ]
                )
            )
            if blue_picks
            else 0.5
        )
        r_wr = (
            float(
                np.mean(
                    [
                        _shrunk_win_rate(wins_map.get(c, 0) - sub_r, max(0, picks_map.get(c, 0) - sub_n))
                        for c in red_picks
                    ]
                )
            )
            if red_picks
            else 0.5
        )
        x_rows.append([b_wr - r_wr, (game_num - 1) / 4.0])
        y_rows.append(blue_won)
    return np.array(x_rows, dtype=np.float64), np.array(y_rows, dtype=np.int64)


def _sum_champ_outcomes(
    games: list[dict[str, object]],
    indices: list[int],
) -> tuple[dict[str, int], dict[str, int]]:
    picks_map: dict[str, int] = {}
    wins_map: dict[str, int] = {}
    for idx in indices:
        g = games[idx]
        blue_picks = g["blue_picks"]
        red_picks = g["red_picks"]
        assert isinstance(blue_picks, list) and isinstance(red_picks, list)
        blue_won = 1 if g["winner_team_id"] == g["blue_team_id"] else 0
        for cid in blue_picks:
            picks_map[cid] = picks_map.get(cid, 0) + 1
            wins_map[cid] = wins_map.get(cid, 0) + blue_won
        for cid in red_picks:
            picks_map[cid] = picks_map.get(cid, 0) + 1
            wins_map[cid] = wins_map.get(cid, 0) + (1 - blue_won)
    return picks_map, wins_map


class DraftRecommender:
    def __init__(self, store: AnalyticsStore) -> None:
        self._store = store
        self._model: LogisticRegression | None = None
        self.cv_brier_score: float | None = None
        self.baseline_brier_score: float | None = None
        self._fit_win_model()

    @property
    def win_model_params(self) -> dict[str, float] | None:
        if self._model is None:
            return None
        wr_diff_coef, game_number_coef = (float(c) for c in self._model.coef_[0])
        return {
            "intercept": float(self._model.intercept_[0]),
            "wrDiffCoef": wr_diff_coef,
            "gameNumberCoef": game_number_coef,
        }

    def _fit_win_model(self) -> None:
        games = self._store.get_training_games()
        if len(games) < 12:
            self._model = None
            self.cv_brier_score = None
            return

        y_all = np.array(
            [1 if g["winner_team_id"] == g["blue_team_id"] else 0 for g in games],
            dtype=np.int64,
        )
        groups = np.array([str(g["series_id"]) for g in games])
        if len(set(y_all.tolist())) < 2:
            self._model = None
            self.cv_brier_score = None
            return

        base_rate = float(np.mean(y_all))
        self.baseline_brier_score = round(base_rate * (1.0 - base_rate), 4)

        unique_groups = len(set(groups.tolist()))
        class_min = min(int(np.sum(y_all == 0)), int(np.sum(y_all == 1)))
        n_splits = min(5, unique_groups, class_min)
        if n_splits >= 2:
            sgkf = StratifiedGroupKFold(n_splits=n_splits)
            oof_preds = np.zeros(len(y_all), dtype=np.float64)
            dummy_x = np.zeros((len(y_all), 1), dtype=np.float64)
            for train_idx, test_idx in sgkf.split(dummy_x, y_all, groups):
                train_list = train_idx.tolist()
                test_list = test_idx.tolist()
                f_picks, f_wins = _sum_champ_outcomes(games, train_list)
                x_tr, y_tr = _build_fold_features(games, train_list, f_picks, f_wins, leave_one_out=True)
                x_te, _ = _build_fold_features(games, test_list, f_picks, f_wins, leave_one_out=False)
                if len(set(y_tr.tolist())) < 2:
                    oof_preds[test_idx] = float(np.mean(y_tr))
                    continue
                fold_model = LogisticRegression(alpha=1.0, max_iter=500, random_state=42)
                fold_model.fit(x_tr, y_tr)
                oof_preds[test_idx] = fold_model.predict_proba(x_te)[:, 1]
            self.cv_brier_score = round(float(brier_score_loss(y_all, oof_preds)), 4)
        else:
            self.cv_brier_score = None

        all_indices = list(range(len(games)))
        all_picks, all_wins = _sum_champ_outcomes(games, all_indices)
        x_full, y_full = _build_fold_features(games, all_indices, all_picks, all_wins, leave_one_out=True)
        model = LogisticRegression(alpha=1.0, max_iter=500, random_state=42)
        model.fit(x_full, y_full)
        self._model = model

    def _estimate_win_prob(
        self,
        blue_picks: tuple[str, ...],
        red_picks: tuple[str, ...],
        game_number: int,
        features: dict[str, ChampionAgg],
        sample_size: int,
    ) -> WinProbEstimate:
        b_vals = [
            _shrunk_win_rate(features[c].global_wins, features[c].global_picks)
            for c in blue_picks
            if c in features
        ]
        r_vals = [
            _shrunk_win_rate(features[c].global_wins, features[c].global_picks)
            for c in red_picks
            if c in features
        ]
        b_avg = sum(b_vals) / len(b_vals) if b_vals else 0.5
        r_avg = sum(r_vals) / len(r_vals) if r_vals else 0.5
        wr_diff = b_avg - r_avg

        if self._model is not None:
            feat = np.array([[wr_diff, (game_number - 1) / 4.0]])
            raw_blue = float(self._model.predict_proba(feat)[0, 1])
            model_source = "sklearn_logreg"
        else:
            logit = 0.14 + wr_diff * 5.2
            raw_blue = 1.0 / (1.0 + math.exp(-logit))
            model_source = "empirical_bayes_prior"

        blue_prob = round(max(0.05, min(0.95, raw_blue)), 4)
        return WinProbEstimate(
            blueWinProb=blue_prob,
            redWinProb=round(1.0 - blue_prob, 4),
            deltaFromNeutral=round(blue_prob - 0.5, 4),
            sampleSize=sample_size,
            modelSource=model_source,
            cvBrierScore=self.cv_brier_score,
            baselineBrierScore=self.baseline_brier_score,
        )

    def recommend(
        self,
        state: DraftSeriesState,
        target_team_id: str,
        patch_window: str = "14.22-14.24",
        top_k: int = 6,
    ) -> RecommendResponse:
        if target_team_id not in (state.team_a_id, state.team_b_id):
            raise ValueError(
                f"targetTeamId '{target_team_id}' is not part of series ({state.team_a_id} vs {state.team_b_id})."
            )
        t0 = time.perf_counter()
        game = get_current_game(state)
        step_info = get_next_step(state)
        active_side = step_info[0].side if step_info else "BLUE"
        opp_side = "RED" if active_side == "BLUE" else "BLUE"
        active_action = step_info[0].action if step_info else None
        active_team_id = step_info[1] if step_info else None
        acting_team_id = active_team_id or target_team_id
        acting_opponent_id = state.team_b_id if acting_team_id == state.team_a_id else state.team_a_id
        evidence_side = opp_side if active_action == "BAN" else active_side
        available = get_available_champions(state)

        total_games, slice_feats = self._store.get_champion_features(
            team_id=acting_team_id,
            opponent_id=acting_opponent_id,
            side=evidence_side,
            game_number=None,
            patch_window=patch_window,
        )

        win_prob = self._estimate_win_prob(
            game.blue_picks,
            game.red_picks,
            game.game_number,
            slice_feats,
            sample_size=total_games,
        )

        if step_info is None or not available:
            elapsed = round((time.perf_counter() - t0) * 1000.0, 2)
            return RecommendResponse(
                nextStepIndex=None,
                nextSide=None,
                nextAction=None,
                nextTeamId=None,
                winProb=win_prob,
                recommendations=[],
                availableCount=len(available),
                fearlessLockedCount=len(state.fearless_lockouts),
                filterSummary=f"{active_side} · G{game.game_number} · {patch_window}",
                computeMs=elapsed,
            )

        ally_picks = list(game.blue_picks if active_side == "BLUE" else game.red_picks)
        enemy_picks = list(game.red_picks if active_side == "BLUE" else game.blue_picks)
        ally_filled_roles = {_champion_role(c) for c in ally_picks}

        candidates: list[RecommendationItem] = []
        denom_games = max(1, total_games)

        for cid in available:
            agg = slice_feats[cid]
            role = _champion_role(cid)

            broad_n = agg.global_picks
            side_picks = agg.blue_picks if active_side == "BLUE" else agg.red_picks
            side_wins = agg.blue_wins if active_side == "BLUE" else agg.red_wins

            base_wr = _shrunk_win_rate(agg.global_wins, agg.global_picks)
            side_wr = _shrunk_win_rate(side_wins, side_picks, prior_p=base_wr, prior_n=PRIOR_N)
            opp_wr = _shrunk_win_rate(agg.opp_wins, agg.opp_picks, prior_p=base_wr, prior_n=PRIOR_N)
            team_wr = _shrunk_win_rate(agg.team_wins, agg.team_picks, prior_p=base_wr, prior_n=PRIOR_N)
            comfort_hit = min(1.0, (agg.team_comfort_games / 6.0) * 0.65 + agg.team_comfort_win_rate * 0.35)
            propensity = min(1.0, agg.opp_picks / max(3.0, denom_games * 0.16))
            if active_action == "BAN":
                _, cnt_bonus = _tag_delta(cid, enemy_picks, ally_picks)
                syn_bonus = 0.0
                win_delta = (opp_wr - 0.5) * 0.65 + (base_wr - 0.5) * 0.35
                opp_threat = propensity * 0.42 + max(0.0, opp_wr - 0.46) * 0.9
                score = (win_delta * 100.0 * 0.9) + (opp_threat * 24.0) + (cnt_bonus * 35.0)
                if agg.team_comfort_games >= 4:
                    score -= 2.2
                wins_cited = agg.opp_wins
                picks_cited = agg.opp_picks
                bans_cited = agg.opp_bans
                sample_cited = agg.opp_picks
                rationale = (
                    f"Denies {acting_opponent_id} {evidence_side} priority (propensity {propensity:.0%}, "
                    f"opp WR {opp_wr:.1%}, global n={broad_n})."
                )
                note = f"Opponent threat slice {acting_opponent_id} | {evidence_side} | All games | {patch_window}"
            else:
                syn_bonus, cnt_bonus = _tag_delta(cid, ally_picks, enemy_picks)
                role_fit = 0.0 if role not in ally_filled_roles else -0.14
                win_delta = (team_wr * 0.55 + side_wr * 0.45) - 0.5 + syn_bonus + cnt_bonus + (role_fit * 0.15)
                score = (
                    (win_delta * 100.0)
                    + (comfort_hit * 14.0)
                    + (propensity * 3.5)
                    + (role_fit * 45.0)
                )
                wins_cited = agg.team_wins
                picks_cited = agg.team_picks
                bans_cited = agg.team_bans
                sample_cited = agg.team_picks
                rationale = (
                    f"{role} fit for {acting_team_id}; comfort {comfort_hit:.0%}, "
                    f"side WR {side_wr:.1%}, syn +{syn_bonus:.1%}, cnt +{cnt_bonus:.1%}."
                )
                note = f"Team pick slice {acting_team_id} vs {acting_opponent_id} | {evidence_side} | All games | {patch_window}"

            conf = confidence_tier(sample_cited)
            if not math.isfinite(score) or not math.isfinite(win_delta):
                score = 0.0
                win_delta = 0.0

            candidates.append(
                RecommendationItem(
                    championId=cid,
                    displayName=_champion_display(cid),
                    role=role,
                    action=active_action or "PICK",
                    score=round(score, 2),
                    winDelta=round(win_delta, 4),
                    comfortHit=round(comfort_hit, 3),
                    propensity=round(propensity, 3),
                    synergyBonus=syn_bonus,
                    counterBonus=cnt_bonus,
                    sampleSize=max(0, sample_cited),
                    confidenceTier=conf,
                    rationale=rationale,
                    evidence=EvidenceRecord(
                        source="GRID-schema DuckDB",
                        teamId=acting_team_id,
                        opponentId=acting_opponent_id,
                        side=evidence_side,
                        gameNumber=None,
                        patchWindow=patch_window,
                        sampleSize=max(0, sample_cited),
                        wins=max(0, wins_cited),
                        picks=max(0, picks_cited),
                        bans=max(0, bans_cited),
                        note=note,
                    ),
                )
            )

        candidates.sort(key=lambda item: item.score, reverse=True)
        elapsed = round((time.perf_counter() - t0) * 1000.0, 2)
        return RecommendResponse(
            nextStepIndex=step_info[0].index,
            nextSide=active_side,
            nextAction=active_action,
            nextTeamId=active_team_id,
            winProb=win_prob,
            recommendations=candidates[:top_k],
            availableCount=len(available),
            fearlessLockedCount=len(state.fearless_lockouts),
            filterSummary=f"{active_side} · G{game.game_number} · {patch_window}",
            computeMs=elapsed,
        )

    def simulate_series(
        self,
        state: DraftSeriesState,
        patch_window: str = "14.22-14.24",
        iterations: int = 500,
        seed: int = 42,
    ) -> SimulateResponse:
        t0 = time.perf_counter()
        rng = random.Random(seed)
        game = get_current_game(state)
        _, feats = self._store.get_champion_features(state.team_a_id, state.team_b_id, "ALL", None, patch_window)
        _, opp_feats = self._store.get_champion_features(state.team_b_id, state.team_a_id, "ALL", None, patch_window)

        win_est = self._estimate_win_prob(
            game.blue_picks,
            game.red_picks,
            game.game_number,
            feats,
            sample_size=max((a.global_games for a in feats.values()), default=0),
        )
        team_a_is_blue = game.blue_team_id == state.team_a_id
        current_a_win_prob = win_est.blueWinProb if team_a_is_blue else win_est.redWinProb

        locked_set = {entry.champion_id for entry in state.fearless_lockouts}
        role_stress: list[RoleStressScore] = []
        pool_by_role: dict[Role, list[str]] = {r: [] for r in ROLES}
        for cid in state.champion_pool:
            pool_by_role[_champion_role(cid)].append(cid)

        a_comfort_remaining = 0
        b_comfort_remaining = 0
        for role in ROLES:
            total_in_role = max(1, len(pool_by_role[role]))
            a_locked = sum(
                1 for e in state.fearless_lockouts if e.picked_by_team_id == state.team_a_id and _champion_role(e.champion_id) == role
            )
            b_locked = sum(
                1 for e in state.fearless_lockouts if e.picked_by_team_id == state.team_b_id and _champion_role(e.champion_id) == role
            )
            rem = sum(1 for cid in pool_by_role[role] if cid not in locked_set)
            stress = round((1.0 - (rem / total_in_role)) * 100.0, 1)
            role_stress.append(
                RoleStressScore(
                    role=role,
                    teamALocked=a_locked,
                    teamBLocked=b_locked,
                    remainingViable=rem,
                    stressPct=stress,
                )
            )
            for cid in pool_by_role[role]:
                if cid in locked_set:
                    continue
                if feats[cid].team_comfort_games >= 2:
                    a_comfort_remaining += 1
                if opp_feats[cid].team_comfort_games >= 2:
                    b_comfort_remaining += 1

        pool_edge = max(-0.08, min(0.08, (a_comfort_remaining - b_comfort_remaining) * 0.008))
        counts: dict[str, int] = {"3-0": 0, "3-1": 0, "3-2": 0, "2-3": 0, "1-3": 0, "0-3": 0}
        a_series_wins = 0
        total_games = 0

        for _ in range(iterations):
            aw = state.team_a_wins
            bw = state.team_b_wins
            first_game = True
            blue_is_a = team_a_is_blue
            while aw < 3 and bw < 3:
                if first_game and not game.completed:
                    p_a = current_a_win_prob
                    first_game = False
                else:
                    side_bump = 0.03 if blue_is_a else -0.03
                    p_a = max(0.15, min(0.85, 0.5 + side_bump + pool_edge + rng.uniform(-0.06, 0.06)))
                if rng.random() < p_a:
                    aw += 1
                else:
                    bw += 1
                blue_is_a = not blue_is_a
            key = f"{aw}-{bw}"
            counts[key] = counts.get(key, 0) + 1
            if aw == 3:
                a_series_wins += 1
            total_games += aw + bw

        elapsed = round((time.perf_counter() - t0) * 1000.0, 2)
        return SimulateResponse(
            teamAId=state.team_a_id,
            teamBId=state.team_b_id,
            teamASeriesWinProb=round(a_series_wins / iterations, 4),
            teamBSeriesWinProb=round(1.0 - (a_series_wins / iterations), 4),
            expectedGames=round(total_games / iterations, 2),
            scoreDistribution={k: round(v / iterations, 4) for k, v in counts.items()},
            roleStress=role_stress,
            iterations=iterations,
            seed=seed,
            computeMs=elapsed,
        )
