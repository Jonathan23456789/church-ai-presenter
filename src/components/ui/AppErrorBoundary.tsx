// © 2026 Jonathan. All Rights Reserved.
import React from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';

interface AppErrorBoundaryProps {
  children: React.ReactNode;
  surfaceName?: string;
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
    // Log sanitized diagnostic without crashing the full browser tree
    console.error('[Churchly UI Recovery]', this.props.surfaceName || 'app', error.message);
  }

  private handleReset = () => {
    this.setState({ hasError: false });
  };

  private handleReload = () => {
    window.location.reload();
  };

  render() {
    if (this.state.hasError) {
      const isAr =
        typeof document !== 'undefined' && document.documentElement.lang === 'ar';
      return (
        <div
          dir={isAr ? 'rtl' : 'ltr'}
          className="min-h-screen bg-[var(--bg-canvas)] text-[var(--text-primary)] flex items-center justify-center p-6"
        >
          <div className="max-w-md w-full studio-surface rounded-2xl p-6 text-center space-y-4">
            <div className="w-12 h-12 rounded-2xl bg-[var(--semantic-danger)]/15 text-[var(--semantic-danger)] flex items-center justify-center mx-auto">
              <AlertTriangle className="w-6 h-6" />
            </div>
            <div className="space-y-1.5">
              <h1 className="text-base font-bold text-[var(--text-primary)]">
                {isAr
                  ? 'حدث خطأ غير متوقع في الواجهة'
                  : 'An unexpected interface error occurred'}
              </h1>
              <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
                {isAr
                  ? 'قاعدة البيانات وبيانات الخدمة محفوظة بأمان. يمكنك المحاولة مرة أخرى أو تحديث الصفحة.'
                  : 'Your database and service data remain safely saved. You can retry or reload the page.'}
              </p>
            </div>
            <div className="flex items-center justify-center gap-2.5 pt-1">
              <button
                type="button"
                onClick={this.handleReset}
                className="studio-btn-secondary px-4 py-2 rounded-xl text-xs font-semibold cursor-pointer"
              >
                {isAr ? 'إعادة المحاولة' : 'Try Again'}
              </button>
              <button
                type="button"
                onClick={this.handleReload}
                className="studio-btn-primary inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>{isAr ? 'تحديث الصفحة' : 'Reload Page'}</span>
              </button>
            </div>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
