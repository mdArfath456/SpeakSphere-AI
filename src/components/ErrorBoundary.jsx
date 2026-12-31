import React from 'react';
import { ERROR_CATEGORIES, logAppError } from '../lib/errorHandler.js';

export class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError() {
    return { hasError: true };
  }

  componentDidCatch(error, info) {
    logAppError({
      error,
      category: ERROR_CATEGORIES.FRONTEND,
      feature: 'error-boundary',
      context: {
        componentStack: String(info?.componentStack || '').slice(0, 160),
      },
    });
  }

  handleRetry = () => {
    this.setState({ hasError: false });
  };

  render() {
    if (this.state.hasError) {
      return (
        <main className="ss-error-boundary-page">
          <div className="surface-card ss-error-boundary-card" role="alert">
            <h1>Something went wrong</h1>
            <p>
              We ran into an unexpected display issue. You can try loading this view again or return to the home page.
            </p>
            <div className="ss-error-boundary-actions">
              <button type="button" className="btn btn-primary" onClick={this.handleRetry}>
                Try Again
              </button>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => window.location.assign('/')}
              >
                Return Home
              </button>
            </div>
          </div>
        </main>
      );
    }
    return this.props.children;
  }
}
