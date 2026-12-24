from __future__ import annotations

from dataclasses import dataclass
from typing import Any

import httpx

ALL_SERIES_QUERY = """
query AllSeries($titleId: ID!, $first: Int!) {
  allSeries(filter: { titleId: $titleId }, first: $first) {
    edges {
      node {
        id
        startTimeScheduled
        format { nameShortened }
        teams { baseInfo { id name } }
      }
    }
  }
}
"""

SERIES_STATE_QUERY = """
query SeriesState($seriesId: ID!) {
  seriesState(id: $seriesId) {
    id
    started
    finished
    teams { id name score }
    games {
      id
      sequenceNumber
      finished
      teams {
        id
        name
        won
        side
      }
    }
  }
}
"""


@dataclass(frozen=True)
class GridFetchResult:
    ok: bool
    mode: str
    data: dict[str, Any] | None = None
    reason: str | None = None


class GridGraphQLClient:
    def __init__(
        self,
        api_key: str | None,
        central_url: str,
        series_state_url: str,
        timeout_seconds: float = 6.0,
    ) -> None:
        self._api_key = api_key
        self._central_url = central_url
        self._series_state_url = series_state_url
        self._timeout = timeout_seconds

    @property
    def is_configured(self) -> bool:
        return bool(self._api_key and self._api_key.strip())

    async def _post(self, url: str, query: str, variables: dict[str, Any]) -> GridFetchResult:
        if not self.is_configured:
            return GridFetchResult(
                ok=False,
                mode="demo_aggregates",
                reason="C9_GRID_API_KEY not configured; serving precomputed GRID-schema demo aggregates.",
            )
        headers = {"x-api-key": self._api_key or "", "content-type": "application/json"}
        try:
            async with httpx.AsyncClient(timeout=self._timeout) as client:
                response = await client.post(url, json={"query": query, "variables": variables}, headers=headers)
                response.raise_for_status()
                body = response.json()
                errors = body.get("errors") if isinstance(body, dict) else None
                if isinstance(errors, list) and errors:
                    first = errors[0]
                    msg = first.get("message", "unknown") if isinstance(first, dict) else str(first)
                    return GridFetchResult(
                        ok=False,
                        mode="demo_aggregates",
                        reason=f"GRID GraphQL returned errors: {msg}",
                    )
                return GridFetchResult(
                    ok=True,
                    mode="grid_live",
                    data=body.get("data") if isinstance(body, dict) else None,
                )
        except (httpx.HTTPError, ValueError) as exc:
            return GridFetchResult(
                ok=False,
                mode="demo_aggregates",
                reason=f"GRID API unavailable ({type(exc).__name__}); using precomputed aggregates.",
            )

    async def fetch_recent_series(self, title_id: str, first: int = 20) -> GridFetchResult:
        return await self._post(self._central_url, ALL_SERIES_QUERY, {"titleId": title_id, "first": first})

    async def fetch_series_state(self, series_id: str) -> GridFetchResult:
        return await self._post(self._series_state_url, SERIES_STATE_QUERY, {"seriesId": series_id})
