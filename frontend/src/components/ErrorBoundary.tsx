import { Component, type ErrorInfo, type ReactNode } from "react";

interface ErrorBoundaryProps {
  children: ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends Component<
  ErrorBoundaryProps,
  ErrorBoundaryState
> {
  public state: ErrorBoundaryState = {
    hasError: false,
    message: "",
  };

  public static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: error.message || "Unexpected rendering error occurred.",
    };
  }

  public componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error("NexusLib UI ErrorBoundary caught error:", error, info);
  }

  private handleReset = (): void => {
    this.setState({ hasError: false, message: "" });
  };

  public render(): ReactNode {
    if (this.state.hasError) {
      return (
        <div className="app-shell">
          <main className="main-content">
            <div className="state-card error-state" role="alert">
              <h2>Something went wrong while displaying results</h2>
              <p>{this.state.message}</p>
              <button
                type="button"
                className="primary-btn"
                onClick={this.handleReset}
              >
                Return to NexusLib
              </button>
            </div>
          </main>
        </div>
      );
    }

    return this.props.children;
  }
}
