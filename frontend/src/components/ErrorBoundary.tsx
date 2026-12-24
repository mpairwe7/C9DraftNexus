import { AlertTriangle, RotateCcw } from "lucide-react";
import { Component, type ErrorInfo, type ReactNode } from "react";

interface ErrorBoundaryProps {
  children: ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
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
      <div className="flex min-h-screen items-center justify-center bg-canvas px-4 text-ink">
        <div
          role="alert"
          className="w-full max-w-md rounded-lg border border-red-side/40 bg-panel p-6"
        >
          <div className="mb-3 flex items-center gap-2 text-red-side">
            <AlertTriangle className="h-5 w-5" aria-hidden="true" />
            <h1 className="text-base font-semibold text-ink">Interface Recovery</h1>
          </div>
          <p className="mb-4 text-xs text-ink-muted">{this.state.message}</p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="inline-flex items-center gap-1.5 rounded-md bg-c9 px-3 py-1.5 text-xs font-semibold text-[#04131D] hover:bg-[#33C1F5]"
          >
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
            Reload Workstation
          </button>
        </div>
      </div>
    );
  }
}
