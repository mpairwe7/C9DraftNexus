from __future__ import annotations

import asyncio
import cProfile
import io
import os
import pstats
import statistics
import time

import httpx

from c9_draftnexus.api.app import create_app
from c9_draftnexus.api.routes import build_instant_demo_state
from c9_draftnexus.config import settings
from c9_draftnexus.draft_engine import get_available_champions, state_from_dict


def _pct(values: list[float], p: float) -> float:
    ordered = sorted(values)
    idx = min(len(ordered) - 1, max(0, int(round((p / 100.0) * (len(ordered) - 1)))))
    return ordered[idx]


async def run_benchmark() -> None:
    app = create_app(settings.aggregates_dir)
    async with app.router.lifespan_context(app):
        pool = app.state.store.get_champion_pool()
        demo_state = build_instant_demo_state(pool)
        engine_state = state_from_dict(demo_state.model_dump())
        legal_set = set(get_available_champions(engine_state))

        profiler = cProfile.Profile()
        profiler.enable()
        for _ in range(40):
            app.state.recommender.recommend(engine_state, "CLOUD9", "14.22-14.24", top_k=6)
        profiler.disable()
        buf = io.StringIO()
        pstats.Stats(profiler, stream=buf).sort_stats("tottime").print_stats(6)

        transport = httpx.ASGITransport(app=app)
        direct_times: list[float] = []
        http_times: list[float] = []
        header_times: list[float] = []
        errors = 0
        work_items_verified = 0

        async with httpx.AsyncClient(transport=transport, base_url="http://testserver") as client:
            app.state.store.clear_cache()
            t_cold0 = time.perf_counter()
            cold_r = await client.post(
                "/api/draft/recommend",
                json={"state": demo_state.model_dump(), "targetTeamId": "CLOUD9", "patchWindow": "14.22-14.24", "topK": 6},
            )
            cold_ms = (time.perf_counter() - t_cold0) * 1000.0
            assert cold_r.status_code == 200
            assert "X-Process-Time-Ms" in cold_r.headers

            app.state.recommender.recommend(engine_state, "CLOUD9", "14.22-14.24", top_k=6)

            payload = {"state": demo_state.model_dump(), "targetTeamId": "CLOUD9", "patchWindow": "14.22-14.24", "topK": 6}
            runs = 9
            for _ in range(runs):
                t0 = time.perf_counter()
                out = app.state.recommender.recommend(engine_state, "CLOUD9", "14.22-14.24", top_k=6)
                direct_ms = (time.perf_counter() - t0) * 1000.0
                if len(out.recommendations) != 6 or any(r.championId not in legal_set for r in out.recommendations):
                    errors += 1
                else:
                    work_items_verified += len(out.recommendations)
                direct_times.append(direct_ms)

                t1 = time.perf_counter()
                resp = await client.post("/api/draft/recommend", json=payload)
                http_ms = (time.perf_counter() - t1) * 1000.0
                if resp.status_code != 200:
                    errors += 1
                else:
                    body = resp.json()
                    recs = body["recommendations"]
                    if len(recs) != 6 or any(r["championId"] not in legal_set or not r["evidence"] for r in recs):
                        errors += 1
                    else:
                        work_items_verified += len(recs)
                http_times.append(http_ms)
                if "X-Process-Time-Ms" not in resp.headers:
                    errors += 1
                else:
                    header_times.append(float(resp.headers["X-Process-Time-Ms"]))

        d_med = statistics.median(direct_times)
        h_med = statistics.median(http_times)
        hdr_med = statistics.median(header_times)
        verdict = "PASS (<100 ms)" if h_med < 100.0 and errors == 0 else "FAIL"

        print(f"VERDICT: {verdict}")
        print(f"ENV: cores={os.cpu_count()} | loadavg={os.getloadavg()} | runs_per_side={len(direct_times)}")
        print(
            f"DIRECT_RECOMMENDER: median={d_med:.2f} ms | p95={_pct(direct_times, 95):.2f} ms | "
            f"range={min(direct_times):.2f}-{max(direct_times):.2f} ms"
        )
        print(
            f"FASTAPI_COLD_MISS:  single={cold_ms:.2f} ms (DuckDB query path, uncached)"
        )
        print(
            f"FASTAPI_ASGI_E2E:   median={h_med:.2f} ms | p95={_pct(http_times, 95):.2f} ms | "
            f"range={min(http_times):.2f}-{max(http_times):.2f} ms"
        )
        print(
            f"X_PROCESS_TIME_MS:  median={hdr_med:.2f} ms | "
            f"range={min(header_times):.2f}-{max(header_times):.2f} ms"
        )
        print(f"ERRORS: {errors} | VERIFIED_RECS: {work_items_verified}")
        print("PROFILE_TOP_HOTSPOTS:")
        print(buf.getvalue().strip())
        if verdict == "FAIL":
            raise SystemExit(1)


if __name__ == "__main__":
    asyncio.run(run_benchmark())
