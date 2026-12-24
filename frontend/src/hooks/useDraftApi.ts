import type { DraftSeriesState } from "@c9/draft-engine";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useEffect } from "react";
import {
  fetchLolScouting,
  fetchRecommendations,
  fetchSimulation,
  fetchValorantScouting,
} from "../api/client.ts";
import { useDraftStore } from "../store/draftStore.ts";

export function useRecommendationsQuery(series: DraftSeriesState, patchWindow: string) {
  const setTelemetry = useDraftStore((s) => s.setTelemetry);
  const query = useQuery({
    queryKey: [
      "recommendations",
      series.seriesId,
      series.currentGameIndex,
      series.games[series.currentGameIndex]?.blueTeamId,
      series.games[series.currentGameIndex]?.actions.length ?? 0,
      series.fearlessLockouts.length,
      patchWindow,
    ],
    queryFn: () => fetchRecommendations(series, "CLOUD9", patchWindow, 6),
    placeholderData: keepPreviousData,
    staleTime: 10_000,
  });

  useEffect(() => {
    if (query.data) {
      setTelemetry(query.data.source, query.data.latencyMs);
    }
  }, [query.data, setTelemetry]);

  return query;
}

export function useLolScoutingQuery(
  opponentId: string,
  side: "BLUE" | "RED" | "ALL",
  gameNumber: number | null,
  patchWindow: string,
) {
  return useQuery({
    queryKey: ["scouting", "lol", opponentId, side, gameNumber, patchWindow],
    queryFn: () => fetchLolScouting("CLOUD9", opponentId, side, gameNumber, patchWindow),
    placeholderData: keepPreviousData,
    staleTime: 30_000,
  });
}

export function useValorantScoutingQuery(opponentId: string, mapName: string) {
  return useQuery({
    queryKey: ["scouting", "valorant", opponentId, mapName],
    queryFn: () => fetchValorantScouting("CLOUD9", opponentId, mapName),
    placeholderData: keepPreviousData,
    staleTime: 30_000,
  });
}

export function useSimulationQuery(series: DraftSeriesState, patchWindow: string, seed: number) {
  return useQuery({
    queryKey: [
      "simulation",
      series.seriesId,
      series.teamAWins,
      series.teamBWins,
      series.currentGameIndex,
      series.games[series.currentGameIndex]?.actions.length ?? 0,
      patchWindow,
      seed,
    ],
    queryFn: () => fetchSimulation(series, patchWindow, 400, seed),
    placeholderData: keepPreviousData,
    staleTime: 15_000,
  });
}
