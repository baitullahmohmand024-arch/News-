import { Component, type ErrorInfo, type ReactNode } from 'react';

interface Props {
  children: ReactNode;
}

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends Component<Props, State> {
  state: State = { hasError: false, message: '' };

  static getDerivedStateFromError(error: Error): State {
    return {
      hasError: true,
      message: error.message || 'An unexpected interface error occurred.',
    };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('TrendPulse UI boundary caught error:', error, info.componentStack);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen tp-canvas flex items-center justify-center p-6">
          <div className="tp-surface rounded-xl p-8 max-w-md w-full space-y-4 text-center">
            <h1 className="font-display text-xl font-semibold">Something went wrong</h1>
            <p className="text-xs tp-muted leading-relaxed break-words">{this.state.message}</p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="tp-btn-gold px-5 py-2.5 rounded-lg text-xs font-semibold cursor-pointer"
            >
              Reload TrendPulse AI
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
