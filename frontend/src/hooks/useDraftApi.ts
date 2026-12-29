import { getFirstPickSide, type DraftSeriesState } from "@c9/draft-engine";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useEffect } from "react";
import {
  fetchLolScouting,
  fetchRecommendations,
  fetchSimulation,
  fetchValorantScouting,
} from "../api/client.ts";
import { useDraftStore } from "../store/draftStore.ts";

export function useRecommendationsQuery(series: DraftSeriesState, patchWindow: string, enabled = true) {
  const setTelemetry = useDraftStore((s) => s.setTelemetry);
  const currentGame = series.games[series.currentGameIndex];
  const actionKey = currentGame?.actions.map((a) => a.championId).join(",") ?? "";
  const lockoutKey = series.fearlessLockouts
    .map((e) => `${e.championId}:${e.pickedByTeamId}`)
    .sort()
    .join(",");
  const query = useQuery({
    queryKey: [
      "recommendations",
      series.seriesId,
      series.currentGameIndex,
      currentGame?.blueTeamId,
      currentGame && getFirstPickSide(currentGame),
      actionKey,
      lockoutKey,
      patchWindow,
    ],
    queryFn: ({ signal }) => fetchRecommendations(series, "CLOUD9", patchWindow, 6, signal),
    placeholderData: keepPreviousData,
    staleTime: 10_000,
    enabled,
  });

  useEffect(() => {
    if (enabled && query.data) {
      setTelemetry(query.data.source, query.data.latencyMs);
    }
  }, [enabled, query.data, setTelemetry]);

  return query;
}

export function useLolScoutingQuery(
  opponentId: string,
  side: "BLUE" | "RED" | "ALL",
  gameNumber: number | null,
  patchWindow: string,
  enabled = true,
) {
  return useQuery({
    queryKey: ["scouting", "lol", opponentId, side, gameNumber, patchWindow],
    queryFn: ({ signal }) =>
      fetchLolScouting("CLOUD9", opponentId, side, gameNumber, patchWindow, signal),
    placeholderData: keepPreviousData,
    staleTime: 30_000,
    enabled,
  });
}

export function useValorantScoutingQuery(opponentId: string, mapName: string, enabled = true) {
  const setTelemetry = useDraftStore((s) => s.setTelemetry);
  const query = useQuery({
    queryKey: ["scouting", "valorant", opponentId, mapName],
    queryFn: ({ signal }) => fetchValorantScouting("CLOUD9", opponentId, mapName, signal),
    placeholderData: keepPreviousData,
    staleTime: 30_000,
    enabled,
  });

  useEffect(() => {
    if (enabled && query.data) {
      setTelemetry(query.data.source, query.data.latencyMs);
    }
  }, [enabled, query.data, setTelemetry]);

  return query;
}

export function useSimulationQuery(series: DraftSeriesState, patchWindow: string, seed: number, enabled = true) {
  const currentGame = series.games[series.currentGameIndex];
  const actionKey = currentGame?.actions.map((a) => a.championId).join(",") ?? "";
  return useQuery({
    queryKey: [
      "simulation",
      series.seriesId,
      series.teamAWins,
      series.teamBWins,
      series.currentGameIndex,
      currentGame?.blueTeamId,
      currentGame && getFirstPickSide(currentGame),
      actionKey,
      patchWindow,
      seed,
    ],
    queryFn: ({ signal }) => fetchSimulation(series, patchWindow, 400, seed, signal),
    placeholderData: keepPreviousData,
    staleTime: 15_000,
    enabled,
  });
}
