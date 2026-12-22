import { Component, type ReactNode } from "react";

type Props = { children: ReactNode; fallback: (error: Error) => ReactNode };
type State = { error: Error | null };

// Catches a rendering error in its children (e.g. one malformed invoice), so the rest
// of the app keeps working. Give it a `key` to reset it when the content changes.
export class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: unknown): State {
    return { error: error instanceof Error ? error : new Error(String(error)) };
  }

  render() {
    return this.state.error ? this.props.fallback(this.state.error) : this.props.children;
  }
}
