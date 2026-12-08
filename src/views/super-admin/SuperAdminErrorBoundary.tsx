import React from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';

interface SuperAdminErrorBoundaryProps {
  children: React.ReactNode;
  resetKey?: string | null;
  onReset?: () => void;
}

interface SuperAdminErrorBoundaryState {
  hasError: boolean;
}

/**
 * Isolates unexpected render errors within the Super Admin Console so
 * users see a safe recovery prompt instead of a blank screen or raw stack trace.
 */
export class SuperAdminErrorBoundary extends React.Component<
  SuperAdminErrorBoundaryProps,
  SuperAdminErrorBoundaryState
> {
  constructor(props: SuperAdminErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError(): SuperAdminErrorBoundaryState {
    return { hasError: true };
  }

  componentDidUpdate(prevProps: SuperAdminErrorBoundaryProps): void {
    if (this.state.hasError && prevProps.resetKey !== this.props.resetKey) {
      this.setState({ hasError: false });
    }
  }

  private handleRecover = () => {
    this.setState({ hasError: false });
    this.props.onReset?.();
  };

  render(): React.ReactNode {
    if (this.state.hasError) {
      return (
        <div
          role="alert"
          className="bg-white border border-red-200 rounded-xl p-6 sm:p-8 max-w-xl mx-auto my-8 text-center shadow-sm space-y-4"
        >
          <div className="w-11 h-11 rounded-full bg-red-50 text-red-600 mx-auto flex items-center justify-center">
            <AlertTriangle className="w-5 h-5" />
          </div>
          <div className="space-y-1.5">
            <h2 className="font-display text-lg font-bold text-[#172B4D]">
              Unable to display this console view
            </h2>
            <p className="text-sm text-slate-600">
              An unexpected display issue occurred while loading this Super Admin view. No
              workspace data was modified.
            </p>
          </div>
          <button
            type="button"
            onClick={this.handleRecover}
            className="inline-flex items-center gap-2 px-4 py-2.5 min-h-[42px] text-sm font-semibold text-white bg-[#087F5B] hover:bg-[#06674A] rounded-lg cursor-pointer"
          >
            <RotateCcw className="w-4 h-4" />
            Recover View
          </button>
        </div>
      );
    }

    return this.props.children;
  }
}
