const API_PROBE_PATHS = [
  "/api/sessions",
  "/api/sessions/health",
  "/api/draft/recommend",
  "/api/draft/simulate",
  "/api/scouting/lol",
  "/api/scouting/valorant",
  "/api/export/brief",
] as const;

export function resolveApiBase(raw: string | undefined): string {
  const trimmed = (raw ?? "").trim();
  if (!trimmed) return "";
  if (trimmed.startsWith("/")) {
    if (trimmed.startsWith("//")) {
      throw new Error("VITE_API_BASE_URL must not be a protocol-relative URL.");
    }
    if (trimmed.includes("\\")) {
      throw new Error("VITE_API_BASE_URL must not contain backslashes.");
    }
    if (trimmed.includes("?") || trimmed.includes("#")) {
      throw new Error("VITE_API_BASE_URL must not include query parameters or hash fragments.");
    }
    return trimmed.replace(/\/+$/, "");
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error(`Invalid VITE_API_BASE_URL "${trimmed}".`);
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error(`VITE_API_BASE_URL must use http: or https:, got "${parsed.protocol}".`);
  }
  if (parsed.username || parsed.password) {
    throw new Error("VITE_API_BASE_URL must not include embedded credentials.");
  }
  if (parsed.search || parsed.hash) {
    throw new Error("VITE_API_BASE_URL must not include query parameters or hash fragments.");
  }
  return `${parsed.origin}${parsed.pathname.replace(/\/+$/, "")}`;
}

function defaultPort(protocol: string): string {
  return protocol === "https:" ? "443" : "80";
}

function schemeMatches(sourceScheme: string, targetProtocol: string): boolean {
  const normalized = sourceScheme.endsWith(":")
    ? sourceScheme.toLowerCase()
    : `${sourceScheme.toLowerCase()}:`;
  return normalized === targetProtocol || (normalized === "http:" && targetProtocol === "https:");
}

function parseCspDirectives(policy: string): Map<string, string[]> {
  const map = new Map<string, string[]>();
  for (const part of policy.split(";")) {
    const tokens = part.trim().split(/\s+/).filter(Boolean);
    const name = tokens[0]?.toLowerCase();
    if (!name || map.has(name)) continue;
    map.set(name, tokens.slice(1));
  }
  return map;
}

const CSP_HOST_SOURCE_RE =
  /^(?:(https?):\/\/)?(\*|\*\.[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*|[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*)(?::(\d+|\*))?(\/[^?#]*)?$/i;

function matchesHostSource(target: URL, source: string): boolean {
  const match = CSP_HOST_SOURCE_RE.exec(source);
  if (!match) return false;
  const [, rawScheme, rawHost, rawPort, rawPath] = match;
  if (!rawHost) return false;

  const sourceScheme = rawScheme ?? "https:";
  if (!schemeMatches(sourceScheme, target.protocol)) return false;

  const host = rawHost.toLowerCase();
  if (host === "*") {
    if (target.hostname.startsWith("[")) return false;
  } else if (host.startsWith("*.")) {
    if (!target.hostname.endsWith(host.slice(1))) return false;
  } else if (target.hostname !== host) {
    return false;
  }

  const targetPort = target.port || defaultPort(target.protocol);
  if (rawPort && rawPort !== "*") {
    if (targetPort !== rawPort) return false;
  } else if (!rawPort) {
    const sourceDefaultPort = defaultPort(
      sourceScheme.endsWith(":") ? sourceScheme.toLowerCase() : `${sourceScheme.toLowerCase()}:`,
    );
    if (targetPort !== sourceDefaultPort && targetPort !== defaultPort(target.protocol)) {
      return false;
    }
  }

  if (!rawPath || rawPath === "/") return true;
  if (rawPath.endsWith("/")) {
    return target.pathname.startsWith(rawPath) || `${target.pathname}/` === rawPath;
  }
  return target.pathname === rawPath;
}

function targetMatchesSources(target: URL | null, sources: string[]): boolean {
  for (const source of sources) {
    const lower = source.toLowerCase();
    if (lower === "'none'") continue;
    if (source === "*") return true;
    if (!target) {
      if (lower === "'self'") return true;
      continue;
    }
    if (lower === "'self'") continue;
    if (/^[a-z][a-z0-9+.-]*:$/i.test(source)) {
      if (schemeMatches(lower, target.protocol)) return true;
      continue;
    }
    if (matchesHostSource(target, source)) return true;
  }
  return false;
}

function matchesSinglePolicy(resolved: string, policy: string): boolean {
  const directives = parseCspDirectives(policy);
  const sources = directives.get("connect-src") ?? directives.get("default-src");
  if (!sources) return true;
  if (sources.length === 0) return false;

  if (resolved === "" || resolved.startsWith("/")) {
    return targetMatchesSources(null, sources);
  }
  return API_PROBE_PATHS.every((probePath) =>
    targetMatchesSources(new URL(`${resolved}${probePath}`), sources),
  );
}

export function isApiBaseAllowedByCsp(apiBase: string, cspHeader: string): boolean {
  const resolved = resolveApiBase(apiBase);
  const policies = cspHeader
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean);
  if (policies.length === 0) return true;
  return policies.every((policy) => matchesSinglePolicy(resolved, policy));
}
