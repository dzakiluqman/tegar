import React from 'react';
import { AlertTriangle, RefreshCw, LayoutDashboard } from 'lucide-react';

export default class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, error: null, errorInfo: null };
  }

  static getDerivedStateFromError(error) {
    return { hasError: true, error };
  }

  componentDidCatch(error, errorInfo) {
    console.error('⚠️ [TEGAR ErrorBoundary] Caught render exception:', error, errorInfo);
    this.setState({ errorInfo });
  }

  handleReload = () => {
    window.location.reload();
  };

  handleGoDashboard = () => {
    window.location.href = '/dashboard';
  };

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[#090d16] text-white font-['Poppins'] flex items-center justify-center p-4 select-none">
          <div className="max-w-md w-full rounded-3xl bg-[#13141f]/95 border border-[#28293F] p-7 shadow-2xl shadow-black/60 backdrop-blur-md flex flex-col items-center text-center">
            <div className="w-14 h-14 rounded-2xl bg-rose-500/10 border border-rose-500/30 flex items-center justify-center text-rose-400 mb-5 shadow-lg shadow-rose-500/10">
              <AlertTriangle className="w-7 h-7" />
            </div>

            <h2 className="text-xl font-bold tracking-tight text-white mb-2">
              Page Rendering Error
            </h2>
            <p className="text-xs text-slate-400 leading-relaxed mb-6">
              The system encountered an error while rendering telemetry visualizations. Your sensor data and account session remain safe.
            </p>

            {this.state.error && (
              <div className="w-full bg-[#090a10] border border-[#1c1d2e] rounded-xl p-3 mb-6 text-left overflow-x-auto">
                <p className="font-mono text-[11px] text-rose-300 break-words">
                  {this.state.error.toString()}
                </p>
              </div>
            )}

            <div className="flex flex-col sm:flex-row items-center gap-3 w-full">
              <button
                onClick={this.handleReload}
                className="w-full sm:flex-1 py-2.5 px-4 rounded-xl bg-gradient-to-r from-[#28293F] to-[#9764E9] text-white text-xs font-semibold shadow-md shadow-[#9764E9]/30 hover:opacity-95 transition-all flex items-center justify-center gap-2 cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Reload Page</span>
              </button>
              <button
                onClick={this.handleGoDashboard}
                className="w-full sm:flex-1 py-2.5 px-4 rounded-xl bg-slate-800/60 border border-slate-700/60 text-slate-200 text-xs font-semibold hover:bg-slate-700/60 transition-all flex items-center justify-center gap-2 cursor-pointer"
              >
                <LayoutDashboard className="w-3.5 h-3.5" />
                <span>Dashboard</span>
              </button>
            </div>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
