import { Component, type ReactNode } from "react";
import { errorMessage } from "../format";

/** 画面の表示中に起きた想定外のエラーで、アプリ全体が真っ白になるのを防ぐ */
export class ErrorBoundary extends Component<{ children: ReactNode }, { error: unknown }> {
  override state: { error: unknown } = { error: null };

  static getDerivedStateFromError(error: unknown) {
    return { error };
  }

  override render() {
    if (this.state.error === null) return this.props.children;
    return (
      <section>
        <p className="error" role="alert">
          この画面を表示できませんでした: {errorMessage(this.state.error)}
        </p>
        <button type="button" onClick={() => this.setState({ error: null })}>
          もう一度表示する
        </button>
      </section>
    );
  }
}
