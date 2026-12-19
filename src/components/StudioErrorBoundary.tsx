import { Component, type ErrorInfo, type ReactNode } from 'react';
import { AlertTriangle, ExternalLink, RotateCcw } from 'lucide-react';
import { buildGitHubIssueLink } from '../engine/appConfig.ts';
import { resetDuckDbRuntime } from '../engine/duckdbSandbox.ts';

interface StudioErrorBoundaryProps {
  studioName: string;
  resetKey?: string;
  children: ReactNode;
}

interface StudioErrorBoundaryState {
  hasError: boolean;
  error: Error | null;
}

/**
 * Isolates runtime errors to a single studio view so switching tabs,
 * exporting data, or inspecting sibling studios continues unaffected.
 */
export class StudioErrorBoundary extends Component<
  StudioErrorBoundaryProps,
  StudioErrorBoundaryState
> {
  public override state: StudioErrorBoundaryState = {
    hasError: false,
    error: null,
  };

  public static getDerivedStateFromError(error: Error): StudioErrorBoundaryState {
    return { hasError: true, error };
  }

  public override componentDidUpdate(prevProps: StudioErrorBoundaryProps) {
    if (this.state.hasError && prevProps.resetKey !== this.props.resetKey) {
      this.setState({ hasError: false, error: null });
    }
  }

  public override componentDidCatch(error: Error, info: ErrorInfo) {
    console.error(`[StudioErrorBoundary:${this.props.studioName}]`, error, info);
  }

  private handleRetry = () => {
    this.setState({ hasError: false, error: null });
  };

  private handleResetEngine = () => {
    void resetDuckDbRuntime().finally(() => {
      this.setState({ hasError: false, error: null });
    });
  };

  public override render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    const message = this.state.error?.message || 'Unexpected rendering error.';
    const issueUrl = buildGitHubIssueLink(
      `[Bug] Error in ${this.props.studioName}`,
      `### Studio\n${this.props.studioName}\n\n### Error Message\n\`\`\`\n${message}\n\`\`\`\n\n### Steps to Reproduce\n1. `,
    );

    return (
      <section
        role="alert"
        className="border border-[var(--border)] bg-[var(--surface)] rounded-xl p-6 sm:p-8 max-w-2xl mx-auto my-8 space-y-4"
      >
        <div className="flex items-start gap-3">
          <AlertTriangle className="w-5 h-5 text-[var(--status-warn)] shrink-0 mt-0.5" />
          <div className="space-y-1 min-w-0">
            <h2 className="text-[16px] font-semibold text-[var(--fg)]">
              {this.props.studioName} encountered an error
            </h2>
            <p className="text-[13.5px] text-[var(--muted)] leading-relaxed">
              Your other studios and saved local workspace remain intact. You can retry this view,
              reset the local DuckDB worker, or report the issue on GitHub.
            </p>
          </div>
        </div>

        <pre className="font-mono text-[11.5px] text-[var(--muted)] bg-[var(--code-bg)] border border-[var(--border)] rounded-lg p-3 overflow-x-auto max-h-36">
          {message}
        </pre>

        <div className="flex flex-wrap items-center gap-2.5 pt-1">
          <button
            type="button"
            onClick={this.handleRetry}
            className="cursor-pointer h-9 px-3.5 rounded-lg bg-[var(--accent)] text-[var(--accent-fg)] text-[13px] font-semibold hover:opacity-90 inline-flex items-center gap-1.5"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Retry Studio</span>
          </button>

          <button
            type="button"
            onClick={this.handleResetEngine}
            className="cursor-pointer h-9 px-3.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg)] text-[var(--fg)] text-[13px] font-medium hover:border-[var(--accent)]"
          >
            Reset Local Engine
          </button>

          <a
            href={issueUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="h-9 px-3.5 rounded-lg text-[13px] font-medium text-[var(--muted)] hover:text-[var(--accent-text)] inline-flex items-center gap-1.5"
          >
            <span>Report on GitHub</span>
            <ExternalLink className="w-3.5 h-3.5" />
          </a>
        </div>
      </section>
    );
  }
}
