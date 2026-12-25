import { AlertTriangle, RotateCcw, Trash2 } from "lucide-react";
import { Component, type ErrorInfo, type ReactNode } from "react";

interface ErrorBoundaryProps {
  children: ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

function clearSavedPreferences() {
  try {
    const keys: string[] = [];
    for (let i = 0; i < window.localStorage.length; i += 1) {
      const k = window.localStorage.key(i);
      if (k && k.startsWith("c9-dn-")) keys.push(k);
    }
    for (const k of keys) {
      window.localStorage.removeItem(k);
    }
  } catch (err) {
    console.warn("Unable to clear saved preferences:", err);
  }
  window.location.reload();
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { hasError: false, message: "" };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { hasError: true, message: error.message || "Unexpected rendering failure." };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error("C9 DraftNexus UI error boundary:", error, info.componentStack);
  }

  render() {
    if (!this.state.hasError) return this.props.children;
    return (
      <div className="flex min-h-dvh items-center justify-center bg-canvas px-4 text-ink">
        <div
          role="alert"
          className="ds-panel w-full max-w-md border-red-side/45 p-6"
        >
          <div className="mb-3 flex items-center gap-2 text-red-side">
            <AlertTriangle className="h-5 w-5" aria-hidden="true" />
            <h1 className="text-base font-semibold text-ink">Interface Recovery</h1>
          </div>
          <p className="mb-4 text-xs text-ink-muted">{this.state.message}</p>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="ds-btn ds-btn-primary"
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              Reload Workstation
            </button>
            <button
              type="button"
              onClick={clearSavedPreferences}
              className="ds-btn ds-btn-subtle"
            >
              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
              Clear Preferences &amp; Reload
            </button>
          </div>
        </div>
      </div>
    );
  }
}
