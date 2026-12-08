import { Component, type ErrorInfo, type ReactNode } from 'react'

interface ErrorBoundaryProps {
  children: ReactNode
}

interface ErrorBoundaryState {
  error: Error | null
}

/** Catches render errors so one broken view can't blank the whole terminal. */
export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { error: null }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { error }
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('Unhandled UI error', error, info.componentStack)
  }

  render() {
    if (!this.state.error) return this.props.children
    return (
      <div className="flex min-h-screen items-center justify-center bg-[var(--bg-app)] p-6 text-center">
        <div className="max-w-md space-y-3">
          <h1 className="font-display text-xl font-bold text-[var(--text-primary)]">Something broke in this view</h1>
          <p className="break-words text-sm text-[var(--text-secondary)]">{this.state.error.message}</p>
          <button
            type="button"
            onClick={() => {
              this.setState({ error: null })
              window.location.reload()
            }}
            className="rounded-full bg-[var(--accent)] px-4 py-1.5 text-xs font-bold text-[#07111a] hover:bg-[var(--accent-bright)] cursor-pointer"
          >
            Reload TapePulse
          </button>
        </div>
      </div>
    )
  }
}
