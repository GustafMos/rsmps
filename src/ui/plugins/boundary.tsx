import { Component, type ReactNode } from 'react';

/** A plugin screen that crashes shows its error here instead of taking the app down. */
export class PackBoundary extends Component<{ what: string; children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null };
  static getDerivedStateFromError(error: unknown) {
    return { error: error instanceof Error ? error : new Error(String(error)) };
  }
  componentDidCatch(error: unknown) {
    console.error(`A plugin screen failed (${this.props.what}):`, error);
  }
  render() {
    if (!this.state.error) return this.props.children;
    return <p className="rs-insp__err" role="alert">{this.props.what} failed: {this.state.error.message}</p>;
  }
}
