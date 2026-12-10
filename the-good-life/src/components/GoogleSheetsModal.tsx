import React, { useEffect, useState } from 'react';
import {
  type GoogleSheetsConfig,
  createPlanSpreadsheet,
  extractSpreadsheetId,
  pullPlanFromSheet,
  pushPlanToSheet,
  requestGoogleAccessToken,
} from '../storage/googleSheets';
import {
  loadGoogleSheetsConfig,
  saveGoogleSheetsConfig,
} from '../storage/indexedDb';
import type { AnnualLedgerRow, Plan } from '../types/plan';

export interface GoogleSheetsModalProps {
  open: boolean;
  onClose: () => void;
  plan: Plan;
  ledger: AnnualLedgerRow[];
  onPlanPulled: (nextPlan: Plan) => void;
}

const ENV_CLIENT_ID =
  (import.meta.env.VITE_GOOGLE_CLIENT_ID as string | undefined) ?? '';

export const GoogleSheetsModal: React.FC<GoogleSheetsModalProps> = ({
  open,
  onClose,
  plan,
  ledger,
  onPlanPulled,
}) => {
  const [clientId, setClientId] = useState(ENV_CLIENT_ID);
  const [spreadsheetInput, setSpreadsheetInput] = useState('');
  const [includeLedgerOnPush, setIncludeLedgerOnPush] = useState(true);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | undefined>(undefined);

  const [accessToken, setAccessToken] = useState<string | null>(null);
  const [tokenExpiresAt, setTokenExpiresAt] = useState<number>(0);

  const [busyAction, setBusyAction] = useState<
    null | 'auth' | 'create' | 'pull' | 'push'
  >(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [showSetup, setShowSetup] = useState(false);

  useEffect(() => {
    let mounted = true;
    loadGoogleSheetsConfig().then((cfg) => {
      if (!mounted || !cfg) return;
      if (cfg.clientId) setClientId(cfg.clientId);
      if (cfg.spreadsheetId) setSpreadsheetInput(cfg.spreadsheetId);
      setIncludeLedgerOnPush(cfg.includeLedgerOnPush ?? true);
      setLastSyncedAt(cfg.lastSyncedAt);
    });
    return () => {
      mounted = false;
    };
  }, []);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  const cleanSpreadsheetId = extractSpreadsheetId(spreadsheetInput);
  const sheetUrl = cleanSpreadsheetId
    ? `https://docs.google.com/spreadsheets/d/${cleanSpreadsheetId}/edit`
    : null;
  const isTokenValid = Boolean(accessToken && Date.now() < tokenExpiresAt);
  const currentOrigin = typeof window !== 'undefined' ? window.location.origin : '';
  const isLanIpOrigin = /^http:\/\/\d+\.\d+\.\d+\.\d+/.test(currentOrigin);

  const persistConfig = async (overrides: Partial<GoogleSheetsConfig> = {}) => {
    const next: GoogleSheetsConfig = {
      clientId: (overrides.clientId ?? clientId).trim(),
      spreadsheetId: extractSpreadsheetId(overrides.spreadsheetId ?? spreadsheetInput),
      includeLedgerOnPush: overrides.includeLedgerOnPush ?? includeLedgerOnPush,
      lastSyncedAt: overrides.lastSyncedAt ?? lastSyncedAt,
    };
    await saveGoogleSheetsConfig(next);
  };

  const ensureValidToken = async (): Promise<string> => {
    if (accessToken && Date.now() < tokenExpiresAt) {
      return accessToken;
    }
    const { accessToken: token, expiresAt } = await requestGoogleAccessToken(
      clientId,
      'select_account',
    );
    setAccessToken(token);
    setTokenExpiresAt(expiresAt);
    await persistConfig();
    return token;
  };

  const handleConnect = async () => {
    setErrorMessage(null);
    setStatusMessage(null);
    setBusyAction('auth');
    try {
      await ensureValidToken();
      setStatusMessage('Connected to your private Google account (in-memory session token).');
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Google sign-in failed.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleSignOut = () => {
    if (accessToken && window.google?.accounts?.oauth2?.revoke) {
      window.google.accounts.oauth2.revoke(accessToken);
    }
    setAccessToken(null);
    setTokenExpiresAt(0);
    setStatusMessage('Signed out of Google Sheets session.');
    setErrorMessage(null);
  };

  const handleCreateSheet = async () => {
    setErrorMessage(null);
    setStatusMessage(null);
    setBusyAction('create');
    try {
      const token = await ensureValidToken();
      const created = await createPlanSpreadsheet(
        plan,
        token,
        includeLedgerOnPush ? ledger : undefined,
      );
      const nowIso = new Date().toISOString();
      setSpreadsheetInput(created.spreadsheetId);
      setLastSyncedAt(nowIso);
      await persistConfig({
        spreadsheetId: created.spreadsheetId,
        lastSyncedAt: nowIso,
      });
      setStatusMessage(
        'Created a new private Google Sheet pre-populated with your current plan!',
      );
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Failed to create Google Sheet.',
      );
    } finally {
      setBusyAction(null);
    }
  };

  const handlePull = async () => {
    setErrorMessage(null);
    setStatusMessage(null);
    setBusyAction('pull');
    try {
      const token = await ensureValidToken();
      const pulledPlan = await pullPlanFromSheet(spreadsheetInput, token, plan);
      const nowIso = new Date().toISOString();
      setLastSyncedAt(nowIso);
      await persistConfig({ lastSyncedAt: nowIso });
      onPlanPulled(pulledPlan);
      setStatusMessage(
        `Pulled ${pulledPlan.accounts.length} accounts, ${pulledPlan.liabilities.length} liabilities, ${pulledPlan.incomes.length} incomes, and ${pulledPlan.expenses.length} expenses from Google Sheets.`,
      );
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Failed to pull data from Google Sheets.',
      );
    } finally {
      setBusyAction(null);
    }
  };

  const handlePush = async () => {
    setErrorMessage(null);
    setStatusMessage(null);
    setBusyAction('push');
    try {
      const token = await ensureValidToken();
      await pushPlanToSheet(
        spreadsheetInput,
        plan,
        token,
        includeLedgerOnPush ? ledger : undefined,
      );
      const nowIso = new Date().toISOString();
      setLastSyncedAt(nowIso);
      await persistConfig({ lastSyncedAt: nowIso });
      setStatusMessage(
        includeLedgerOnPush
          ? 'Pushed current plan and Annual Ledger tab to Google Sheets.'
          : 'Pushed current plan tabs to Google Sheets.',
      );
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Failed to push data to Google Sheets.',
      );
    } finally {
      setBusyAction(null);
    }
  };

  const handleClearSaved = async () => {
    handleSignOut();
    setClientId(ENV_CLIENT_ID);
    setSpreadsheetInput('');
    setLastSyncedAt(undefined);
    await saveGoogleSheetsConfig(null);
    setStatusMessage('Cleared saved Google Sheets Client ID and Spreadsheet ID.');
  };

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Private Google Sheets Sync"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="sheets-modal">
        <div className="help-modal-header">
          <div>
            <span className="eyebrow-tag">Private OAuth 2.0 • Sheets API v4 • EXT-07</span>
            <h2 className="section-serif">Google Sheets Two-Way Sync</h2>
          </div>
          <div className="btn-group">
            <span className={isTokenValid ? 'pill-good' : 'pill-subtle'}>
              {isTokenValid ? 'Google Connected' : 'Not Signed In'}
            </span>
            <button
              type="button"
              className="btn btn-ghost"
              onClick={onClose}
              aria-label="Close Google Sheets Sync"
            >
              Close ×
            </button>
          </div>
        </div>

        <div className="sheets-modal-body">
          <p className="chart-subtitle">
            Connect directly from your browser to a <strong>private</strong> Google Sheet — no
            backend server and no public publishing required. Edit your Profile, Accounts,
            Liabilities, Incomes, and Expenses in Google Sheets, then Pull or Push anytime.
          </p>

          {isLanIpOrigin && (
            <div className="sheets-notice">
              <strong>Origin Note:</strong> You are currently accessing the app via LAN IP (
              <code className="guide-code mono">{currentOrigin}</code>). Google Cloud OAuth 2.0
              requires <code className="guide-code mono">http://localhost:5173</code> or an{' '}
              <code className="guide-code mono">https://</code> domain (such as{' '}
              <code className="guide-code mono">https://ph49.github.io</code>) as an Authorized
              JavaScript Origin.
            </div>
          )}

          <div className="form-grid">
            <label className="field field-span-2">
              <span>Google Cloud OAuth 2.0 Web Client ID (stored locally in IndexedDB)</span>
              <input
                type="text"
                className="mono"
                placeholder="1234567890-abcdefg.apps.googleusercontent.com"
                value={clientId}
                onChange={(e) => setClientId(e.target.value)}
                onBlur={() => persistConfig()}
              />
            </label>

            <label className="field field-span-2">
              <span>
                Google Spreadsheet URL or ID{' '}
                {sheetUrl && (
                  <a
                    href={sheetUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="sheets-external-link"
                  >
                    Open in Google Sheets ↗
                  </a>
                )}
              </span>
              <input
                type="text"
                className="mono"
                placeholder="Leave blank to click Create New Sheet, or paste a Google Sheet URL / ID"
                value={spreadsheetInput}
                onChange={(e) => setSpreadsheetInput(e.target.value)}
                onBlur={() => persistConfig()}
              />
            </label>

            <label className="checkbox-field field-span-2">
              <input
                type="checkbox"
                checked={includeLedgerOnPush}
                onChange={(e) => {
                  setIncludeLedgerOnPush(e.target.checked);
                  persistConfig({ includeLedgerOnPush: e.target.checked });
                }}
              />
              <span>
                Also write computed <strong>Annual Ledger</strong> tab when creating or pushing
              </span>
            </label>
          </div>

          <div className="sheets-actions-bar">
            {!isTokenValid ? (
              <button
                type="button"
                className="btn btn-secondary"
                onClick={handleConnect}
                disabled={busyAction !== null || !clientId.trim()}
              >
                {busyAction === 'auth' ? 'Signing in…' : 'Sign In with Google'}
              </button>
            ) : (
              <button
                type="button"
                className="btn btn-ghost"
                onClick={handleSignOut}
                disabled={busyAction !== null}
              >
                Sign Out
              </button>
            )}

            <button
              type="button"
              className="btn btn-gold"
              onClick={handleCreateSheet}
              disabled={busyAction !== null || !clientId.trim()}
            >
              {busyAction === 'create' ? 'Creating Sheet…' : 'Create New Sheet from Plan'}
            </button>

            <button
              type="button"
              className="btn btn-primary"
              onClick={handlePull}
              disabled={busyAction !== null || !clientId.trim() || !cleanSpreadsheetId}
            >
              {busyAction === 'pull' ? 'Pulling…' : 'Pull from Sheet → App'}
            </button>

            <button
              type="button"
              className="btn btn-secondary"
              onClick={handlePush}
              disabled={busyAction !== null || !clientId.trim() || !cleanSpreadsheetId}
            >
              {busyAction === 'push' ? 'Pushing…' : 'Push App → Sheet'}
            </button>
          </div>

          {statusMessage && (
            <div className="sheets-status-ok" role="status">
              {statusMessage}
            </div>
          )}

          {errorMessage && (
            <div className="goalseek-error" role="alert">
              <strong>Sync Error</strong>
              <p>{errorMessage}</p>
            </div>
          )}

          <div className="sheets-meta-row">
            <span className="chart-subtitle mono">
              {lastSyncedAt
                ? `Last synced: ${new Date(lastSyncedAt).toLocaleString()}`
                : 'Not yet synced'}
            </span>
            <div className="btn-group">
              <button
                type="button"
                className="btn btn-ghost"
                onClick={() => setShowSetup((v) => !v)}
              >
                {showSetup ? 'Hide Setup Guide' : 'One-Time Google Cloud Setup (4 steps)'}
              </button>
              <button
                type="button"
                className="btn-link-danger"
                onClick={handleClearSaved}
              >
                Clear Saved IDs
              </button>
            </div>
          </div>

          {showSetup && (
            <div className="sheets-setup-box">
              <h4>One-Time Private OAuth Setup (Free Google Cloud Tier)</h4>
              <ol className="guide-list">
                <li>
                  Open{' '}
                  <a
                    href="https://console.cloud.google.com/apis/library/sheets.googleapis.com"
                    target="_blank"
                    rel="noreferrer"
                  >
                    Google Cloud Console → Google Sheets API
                  </a>
                  , create or select a project, and click <strong>Enable</strong>.
                </li>
                <li>
                  Under <strong>Google Auth Platform → Audience</strong> (OAuth consent screen),
                  choose <strong>External</strong> (Testing mode is fine) and add your own Gmail
                  address under <strong>Test users</strong>.
                </li>
                <li>
                  Under <strong>Clients → Create Client → Web application</strong>, add these{' '}
                  <strong>Authorized JavaScript origins</strong>:
                  <br />
                  <code className="guide-code mono">http://localhost:5173</code> and{' '}
                  <code className="guide-code mono">https://ph49.github.io</code> (leave
                  Redirect URIs blank).
                </li>
                <li>
                  Copy the generated <strong>Client ID</strong> (`...apps.googleusercontent.com`),
                  paste it above, and click <strong>Create New Sheet from Plan</strong>.
                </li>
              </ol>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
