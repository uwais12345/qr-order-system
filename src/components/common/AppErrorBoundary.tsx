import React from 'react';

interface AppErrorBoundaryProps {
  children: React.ReactNode;
}

interface AppErrorBoundaryState {
  hasError: boolean;
}

export class AppErrorBoundary extends React.Component<
  AppErrorBoundaryProps,
  AppErrorBoundaryState
> {
  constructor(props: AppErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError(): AppErrorBoundaryState {
    return { hasError: true };
  }

  componentDidCatch(error: Error): void {
    const isDev = Boolean((import.meta as unknown as { env?: { DEV?: boolean } }).env?.DEV);
    if (isDev) {
      console.error('ServeQR UI render error:', error.message);
    }
  }

  private handleReload = (): void => {
    if (typeof window !== 'undefined') {
      window.location.reload();
    }
  };

  private handleReset = (): void => {
    this.setState({ hasError: false });
  };

  render(): React.ReactNode {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <div
        role="alert"
        className="min-h-screen bg-[#F5F7FA] flex items-center justify-center p-4"
      >
        <div className="w-full max-w-md bg-white border border-slate-200 rounded-2xl shadow-sm p-6 text-center space-y-4">
          <div className="mx-auto w-11 h-11 rounded-full bg-red-50 border border-red-200 flex items-center justify-center text-[#FF0033] font-bold text-lg">
            !
          </div>
          <div className="space-y-1.5">
            <h1 className="text-lg font-bold text-[#172B4D]">Something went wrong</h1>
            <p className="text-sm text-slate-600 leading-relaxed">
              An unexpected display error occurred. Please reload the page to continue.
            </p>
          </div>
          <div className="pt-1 flex items-center justify-center gap-2.5">
            <button
              type="button"
              onClick={this.handleReset}
              className="px-4 py-2 text-xs font-semibold text-[#172B4D] bg-white border border-slate-200 hover:bg-slate-50 rounded-lg cursor-pointer transition-colors"
            >
              Try Again
            </button>
            <button
              type="button"
              onClick={this.handleReload}
              className="px-4 py-2 text-xs font-semibold text-white bg-[#087F5B] hover:bg-[#06674A] rounded-lg cursor-pointer transition-colors"
            >
              Reload Page
            </button>
          </div>
        </div>
      </div>
    );
  }
}
