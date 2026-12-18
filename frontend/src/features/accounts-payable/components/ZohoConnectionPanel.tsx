import {
  AlertTriangle,
  CheckCircle2,
  Link2,
  Loader2,
  RefreshCw,
  Unlink,
} from 'lucide-react'
import type { ZohoAuthStatus } from '../types'

interface ZohoConnectionPanelProps {
  status: ZohoAuthStatus
  errorMessage: string | null
  onConnect: () => void
  onDisconnect: () => void
}

const STATUS_LABEL: Record<ZohoAuthStatus, string> = {
  disconnected: 'Not Connected',
  connecting: 'Connecting...',
  connected: 'Connected',
  renewing: 'Renewing Session...',
  expired: 'Session Expired',
  'reconnect-required': 'Reconnect Required',
  error: 'Authentication Error',
}

/**
 * Connect / disconnect control and authentication status indicator for the
 * live Zoho Books OAuth session.
 */
export function ZohoConnectionPanel({
  status,
  errorMessage,
  onConnect,
  onDisconnect,
}: ZohoConnectionPanelProps) {
  const isConnected = status === 'connected' || status === 'renewing'
  const needsAttention =
    status === 'expired' || status === 'reconnect-required' || status === 'error'

  return (
    <div className="flex flex-wrap items-center gap-2.5">
      <span
        className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium ${
          isConnected
            ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
            : needsAttention
              ? 'border-amber-200 bg-amber-50 text-amber-800'
              : 'border-slate-200 bg-slate-50 text-slate-700'
        }`}
      >
        {status === 'connecting' || status === 'renewing' ? (
          <Loader2 className="h-3.5 w-3.5 animate-spin" />
        ) : isConnected ? (
          <CheckCircle2 className="h-3.5 w-3.5" />
        ) : needsAttention ? (
          <AlertTriangle className="h-3.5 w-3.5" />
        ) : (
          <Link2 className="h-3.5 w-3.5" />
        )}
        {STATUS_LABEL[status]}
      </span>

      {isConnected ? (
        <button
          type="button"
          onClick={onDisconnect}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 shadow-2xs transition-colors hover:bg-slate-50 focus:outline-none focus:ring-2 focus:ring-blue-600 focus:ring-offset-2"
        >
          <Unlink className="h-3.5 w-3.5 text-slate-600" />
          Disconnect
        </button>
      ) : (
        <button
          type="button"
          onClick={onConnect}
          disabled={status === 'connecting'}
          className="inline-flex items-center gap-1.5 rounded-lg bg-blue-700 px-3 py-1.5 text-xs font-medium text-white shadow-2xs transition-colors hover:bg-blue-800 focus:outline-none focus:ring-2 focus:ring-blue-600 focus:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-70"
        >
          {status === 'reconnect-required' ? (
            <RefreshCw className="h-3.5 w-3.5" />
          ) : (
            <Link2 className="h-3.5 w-3.5" />
          )}
          {needsAttention ? 'Reconnect to Zoho Books' : 'Connect to Zoho Books'}
        </button>
      )}

      {needsAttention && errorMessage && (
        <span role="alert" className="text-xs font-medium text-amber-700">
          {errorMessage}
        </span>
      )}
    </div>
  )
}
