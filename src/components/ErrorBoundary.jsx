import React from 'react';

export class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error) {
    return {
      hasError: true,
      message: error instanceof Error ? error.message : 'An unexpected error occurred.',
    };
  }

  componentDidCatch(error, info) {
    console.error('UI ErrorBoundary caught:', error, info);
  }

  render() {
    if (this.state.hasError) {
      return (
        <main style={{ minHeight: '100vh', display: 'grid', placeItems: 'center', padding: '24px', background: 'var(--bg-canvas)' }}>
          <div className="surface-card" style={{ maxWidth: 480, textAlign: 'center', display: 'flex', flexDirection: 'column', gap: 14 }}>
            <h1 style={{ fontSize: '1.4rem' }}>Something went wrong</h1>
            <p style={{ color: 'var(--text-secondary)', fontSize: '0.92rem' }}>
              We ran into an unexpected display error. Reloading usually resolves it.
            </p>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => window.location.assign('/')}
            >
              Return Home
            </button>
          </div>
        </main>
      );
    }
    return this.props.children;
  }
}
