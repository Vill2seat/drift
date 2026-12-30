import { Component, type ErrorInfo, type ReactNode } from 'react';

interface ErrorBoundaryProps {
  children: ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  public state: ErrorBoundaryState = { hasError: false, message: '' };

  public static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { hasError: true, message: error.message || 'Непредвиденная ошибка интерфейса.' };
  }

  public componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('[ErrorBoundary]', error, info.componentStack);
  }

  public render() {
    if (!this.state.hasError) return this.props.children;
    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#0b0d11] p-6 text-center text-neutral-100">
        <div className="max-w-md rounded-sm border border-red-500/35 bg-[#121620] p-6">
          <h2 className="font-display text-lg font-bold text-white">Сбой отображения</h2>
          <p className="mt-2 text-xs leading-relaxed text-neutral-300">{this.state.message}</p>
          <div className="mt-5 flex items-center justify-center gap-2">
            <button
              type="button"
              onClick={() => this.setState({ hasError: false, message: '' })}
              className="rounded-sm border border-white/20 px-4 py-2 text-xs font-semibold text-white hover:border-white/40 cursor-pointer"
            >
              Повторить
            </button>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="rounded-sm bg-amber-500 px-4 py-2 text-xs font-bold text-[#0b0d11] hover:bg-amber-400 cursor-pointer"
            >
              Перезагрузить
            </button>
          </div>
        </div>
      </div>
    );
  }
}
