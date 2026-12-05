import React, { useEffect, useState } from 'react';
import { Download, FileSpreadsheet, FileText, Mail, Printer } from 'lucide-react';
import { downloadReportPdf } from '../lib/api';
import { exportRowsToCsv, exportRowsToExcel, exportRowsToPdf } from '../lib/exportUtils';
import {
  dispatchReportEmailFs,
  getEmailSettingsFs,
  getEventBundleFs,
  getExportRowsFs,
  listReportsAndEmailLogsFs,
  saveEmailSettingsFs,
} from '../lib/firestoreStore';
import { DbUser, UserRole } from '../types';

const REPORT_TYPES = [
  'Individual Event Report',
  'Daily BTL Report',
  'Weekly BTL Performance Report',
  'Monthly Marketing Intelligence Report',
  'Customer Feedback Report',
  'Product Performance Report',
  'Competitor Intelligence Report',
  'Location-wise Performance Report',
  'Team Performance Report',
];

export const ReportsView: React.FC<{ currentUser: DbUser }> = ({ currentUser }) => {
  const [reports, setReports] = useState<any[]>([]);
  const [selectedType, setSelectedType] = useState(REPORT_TYPES[0]);
  const [previewRows, setPreviewRows] = useState<Record<string, any>[]>([]);
  const [loading, setLoading] = useState(true);
  const [exportLoading, setExportLoading] = useState(false);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadReports = async () => {
    setLoading(true);
    try {
      const res = await listReportsAndEmailLogsFs();
      setReports(res.reports || []);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const loadExportPreview = async (type: string) => {
    setExportLoading(true);
    try {
      const rows = await getExportRowsFs(type);
      setPreviewRows(rows);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setExportLoading(false);
    }
  };

  const handleDownloadPdf = async (r: any) => {
    setDownloadingId(r.id);
    setError(null);
    try {
      const bundle = await getEventBundleFs(r.eventId, currentUser);
      await downloadReportPdf(
        {
          event: bundle.event,
          sales: bundle.sales,
          feedback: bundle.feedback,
          competitors: bundle.competitors,
          trials: bundle.trials,
          leadsCount: bundle.leads.length,
          reportData: r.reportData || {},
          reportVersion: r.reportVersion || 1,
        },
        `${r.eventCode}_Intelligence_v${r.reportVersion}.pdf`
      );
    } catch (err: any) {
      setError(err.message);
    } finally {
      setDownloadingId(null);
    }
  };

  useEffect(() => {
    loadReports();
  }, []);

  useEffect(() => {
    loadExportPreview(selectedType);
  }, [selectedType]);

  return (
    <div className="space-y-6">
      {error && <div className="p-3 bg-[#FEF2F2] border border-[#FECACA] rounded-lg text-xs text-[#991B1B]">{error}</div>}
      {/* Multi-Format Report Builder */}
      <div className="bg-white border border-[#E2EAE3] rounded-xl p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <h2 className="text-base font-semibold text-[#111C14]">BTL Reports &amp; Data Exports</h2>
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <select
              value={selectedType}
              onChange={(e) => setSelectedType(e.target.value)}
              className="px-3 py-2 border border-[#E2EAE3] rounded-lg bg-white font-medium"
            >
              {REPORT_TYPES.map((t) => (
                <option key={t} value={t}>{t}</option>
              ))}
            </select>
            <button
              onClick={() => exportRowsToPdf(selectedType.replace(/\s+/g, '_'), selectedType, previewRows)}
              disabled={previewRows.length === 0}
              className="flex items-center gap-1.5 px-3 py-2 bg-[#166534] text-white rounded-lg font-medium disabled:opacity-40 cursor-pointer"
            >
              <FileText className="w-3.5 h-3.5" />
              PDF
            </button>
            <button
              onClick={() => exportRowsToExcel(selectedType.replace(/\s+/g, '_'), selectedType, previewRows)}
              disabled={previewRows.length === 0}
              className="flex items-center gap-1.5 px-3 py-2 border border-[#166534] text-[#166534] rounded-lg font-medium disabled:opacity-40 cursor-pointer"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              Excel
            </button>
            <button
              onClick={() => exportRowsToCsv(selectedType.replace(/\s+/g, '_'), previewRows)}
              disabled={previewRows.length === 0}
              className="flex items-center gap-1.5 px-3 py-2 border border-[#E2EAE3] rounded-lg font-medium disabled:opacity-40 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              CSV
            </button>
            <button
              onClick={() => window.print()}
              className="flex items-center gap-1.5 px-3 py-2 border border-[#E2EAE3] rounded-lg font-medium cursor-pointer no-print"
            >
              <Printer className="w-3.5 h-3.5" />
              Print
            </button>
          </div>
        </div>

        <div className="overflow-x-auto border border-[#E2EAE3] rounded-lg">
          {exportLoading ? (
            <div className="p-6 text-center text-xs text-[#526658]">Preparing report dataset...</div>
          ) : previewRows.length === 0 ? (
            <div className="p-6 text-center text-xs text-[#526658]">No records available for this report type.</div>
          ) : (
            <table className="w-full text-left text-xs">
              <thead className="bg-[#F8FAF8] border-b border-[#E2EAE3] text-[#526658]">
                <tr>
                  {Object.keys(previewRows[0]).map((col) => (
                    <th key={col} className="py-2.5 px-3 font-medium whitespace-nowrap">{col}</th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2EAE3]">
                {previewRows.slice(0, 20).map((row, idx) => (
                  <tr key={idx}>
                    {Object.values(row).map((val, cIdx) => (
                      <td key={cIdx} className="py-2 px-3 text-[#111C14] whitespace-nowrap max-w-[260px] truncate">
                        {String(val ?? '')}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>

      {/* Generated Individual Event Intelligence Reports */}
      <div className="bg-white border border-[#E2EAE3] rounded-xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-[#E2EAE3] text-sm font-semibold text-[#111C14]">
          AI-Generated Event Intelligence Reports ({reports.length})
        </div>
        {loading ? (
          <div className="p-6 text-xs text-[#526658]">Loading reports...</div>
        ) : reports.length === 0 ? (
          <div className="p-8 text-center text-xs text-[#526658]">
            Mark an event COMPLETED or click "Generate AI Report" on any event profile to create an executive PDF report.
          </div>
        ) : (
          <div className="divide-y divide-[#E2EAE3]">
            {reports.map((r) => (
              <div key={r.id} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
                <div>
                  <div className="font-semibold text-[#111C14]">{r.title}</div>
                  <div className="text-[#526658] mt-0.5">
                    {r.eventCode} · Version v{r.reportVersion} · Status: {r.status} · {new Date(r.createdAt).toLocaleString()}
                  </div>
                </div>
                <button
                  onClick={() => handleDownloadPdf(r)}
                  disabled={downloadingId === r.id}
                  className="flex items-center gap-1.5 px-3.5 py-2 border border-[#166534] text-[#166534] rounded-lg font-medium hover:bg-[#F0F7F2] cursor-pointer shrink-0 disabled:opacity-50"
                >
                  <FileText className="w-3.5 h-3.5" />
                  {downloadingId === r.id ? 'Generating...' : 'Download PDF'}
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};

export const EmailAutomationView: React.FC<{ currentUser: DbUser; userRole: UserRole }> = ({
  currentUser,
  userRole,
}) => {
  const [cfg, setCfg] = useState<any>(null);
  const [reports, setReports] = useState<any[]>([]);
  const [emailLogs, setEmailLogs] = useState<any[]>([]);
  const [recipientsText, setRecipientsText] = useState('');
  const [ccText, setCcText] = useState('');
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirmReport, setConfirmReport] = useState<any>(null);

  const loadAll = async () => {
    try {
      const [settings, rRes] = await Promise.all([getEmailSettingsFs(), listReportsAndEmailLogsFs()]);
      setCfg(settings);
      setRecipientsText((settings.recipients || []).join(', '));
      setCcText((settings.ccRecipients || []).join(', '));
      setReports(rRes.reports || []);
      setEmailLogs(rRes.emailLogs || []);
    } catch (err: any) {
      setError(err.message);
    }
  };

  useEffect(() => {
    loadAll();
  }, []);

  const handleSaveConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setMsg(null);
    setError(null);
    try {
      const updated = {
        ...cfg,
        recipients: recipientsText.split(',').map((s) => s.trim()).filter(Boolean),
        ccRecipients: ccText.split(',').map((s) => s.trim()).filter(Boolean),
      };
      await saveEmailSettingsFs(currentUser, updated);
      setCfg(updated);
      setMsg('Leadership distribution list and email template saved.');
    } catch (err: any) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  const handleDispatchEmail = async (report: any) => {
    setConfirmReport(null);
    setMsg(null);
    setError(null);
    try {
      const res = await dispatchReportEmailFs(report, currentUser);
      await loadAll();
      if (res.sendResult?.success) {
        setMsg(`Email sent via ${res.sendResult.provider} to ${(cfg?.recipients || []).join(', ')}.`);
      } else {
        setError(res.sendResult?.error || 'Email delivery pending authorization.');
      }
    } catch (err: any) {
      setError(err.message);
    }
  };

  if (!cfg) return <div className="p-8 text-xs text-[#526658]">Loading email automation settings...</div>;

  const canEdit = userRole === 'Leadership Team' || userRole === 'Team Leader';

  return (
    <div className="space-y-6">
      {msg && <div className="p-3 bg-[#F0F7F2] border border-[#BBF7D0] rounded-lg text-xs text-[#166534]">{msg}</div>}
      {error && <div className="p-3 bg-[#FEF2F2] border border-[#FECACA] rounded-lg text-xs text-[#991B1B]">{error}</div>}

      <form onSubmit={handleSaveConfig} className="bg-white border border-[#E2EAE3] rounded-xl p-5 space-y-4 text-xs">
        <h2 className="text-base font-semibold text-[#111C14]">Leadership Email Automation (Gmail API)</h2>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label className="block font-medium text-[#111C14] mb-1">Leadership Recipients (comma-separated)</label>
            <input
              disabled={!canEdit}
              value={recipientsText}
              onChange={(e) => setRecipientsText(e.target.value)}
              placeholder="ceo@sidsfarm.com, marketing.head@sidsfarm.com"
              className="w-full px-3 py-2 border border-[#E2EAE3] rounded-lg"
            />
          </div>
          <div>
            <label className="block font-medium text-[#111C14] mb-1">CC Recipients (comma-separated)</label>
            <input
              disabled={!canEdit}
              value={ccText}
              onChange={(e) => setCcText(e.target.value)}
              placeholder="btl.ops@sidsfarm.com"
              className="w-full px-3 py-2 border border-[#E2EAE3] rounded-lg"
            />
          </div>
          <div>
            <label className="block font-medium text-[#111C14] mb-1">Email Subject Template</label>
            <input
              disabled={!canEdit}
              value={cfg.subjectTemplate}
              onChange={(e) => setCfg({ ...cfg, subjectTemplate: e.target.value })}
              className="w-full px-3 py-2 border border-[#E2EAE3] rounded-lg"
            />
          </div>
          <div>
            <label className="block font-medium text-[#111C14] mb-1">Sender Display Name</label>
            <input
              disabled={!canEdit}
              value={cfg.senderDisplayName}
              onChange={(e) => setCfg({ ...cfg, senderDisplayName: e.target.value })}
              className="w-full px-3 py-2 border border-[#E2EAE3] rounded-lg"
            />
          </div>
        </div>

        <div className="flex flex-wrap gap-6 pt-1">
          <label className="flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              disabled={!canEdit}
              checked={cfg.autoSendOnComplete}
              onChange={(e) => setCfg({ ...cfg, autoSendOnComplete: e.target.checked })}
              className="accent-[#166534]"
            />
            Auto-send report email when event status becomes COMPLETED
          </label>
          <label className="flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              disabled={!canEdit}
              checked={cfg.includePdfAttachment}
              onChange={(e) => setCfg({ ...cfg, includePdfAttachment: e.target.checked })}
              className="accent-[#166534]"
            />
            Attach generated PDF Intelligence Report
          </label>
        </div>

        {canEdit && (
          <button
            type="submit"
            disabled={saving}
            className="px-4 py-2 bg-[#166534] text-white rounded-lg font-medium cursor-pointer"
          >
            {saving ? 'Saving...' : 'Save Distribution Settings'}
          </button>
        )}
      </form>

      {/* Dispatch Queue & Audit Trail */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white border border-[#E2EAE3] rounded-xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-[#E2EAE3] text-sm font-semibold text-[#111C14]">
            Reports Available to Dispatch
          </div>
          <div className="divide-y divide-[#E2EAE3]">
            {reports.map((r) => (
              <div key={r.id} className="p-4 text-xs flex items-center justify-between gap-3">
                <div>
                  <div className="font-medium text-[#111C14]">{r.eventName} (v{r.reportVersion})</div>
                  <div className="text-[#526658]">Status: {r.status}</div>
                </div>
                <button
                  onClick={() => setConfirmReport(r)}
                  className="flex items-center gap-1.5 px-3 py-1.5 bg-[#166534] text-white rounded-lg font-medium cursor-pointer shrink-0"
                >
                  <Mail className="w-3.5 h-3.5" />
                  Send Email
                </button>
              </div>
            ))}
          </div>
        </div>

        <div className="bg-white border border-[#E2EAE3] rounded-xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-[#E2EAE3] text-sm font-semibold text-[#111C14]">
            Email Delivery Audit Trail
          </div>
          <div className="divide-y divide-[#E2EAE3]">
            {emailLogs.length === 0 ? (
              <div className="p-6 text-xs text-[#526658]">No email dispatches logged yet.</div>
            ) : (
              emailLogs.map((log) => (
                <div key={log.id} className="p-4 text-xs space-y-1">
                  <div className="flex justify-between">
                    <span className="font-semibold text-[#111C14]">{log.eventCode} · {log.deliveryStatus}</span>
                    <span className="font-mono text-[11px] text-[#6B7F71]">{new Date(log.sentAt).toLocaleString()}</span>
                  </div>
                  <div className="text-[#526658]">To: {(log.recipients || []).join(', ')} ({log.provider})</div>
                  {log.failureReason && <div className="text-[#92400E] text-[11px]">{log.failureReason}</div>}
                </div>
              ))
            )}
          </div>
        </div>
      </div>

      {confirmReport && (
        <div className="fixed inset-0 bg-black/40 flex items-center justify-center p-4 z-50">
          <div className="bg-white border border-[#E2EAE3] rounded-xl max-w-md w-full p-6 space-y-4 text-xs">
            <h3 className="text-base font-semibold text-[#111C14]">Confirm Sending Leadership Email</h3>
            <p className="text-[#526658] leading-relaxed">
              Send <strong>{confirmReport.emailSubject}</strong> with PDF attachment to{' '}
              <strong>{recipientsText || 'configured recipients'}</strong> via Gmail?
            </p>
            <div className="flex justify-end gap-2">
              <button onClick={() => setConfirmReport(null)} className="px-4 py-2 border border-[#E2EAE3] rounded-lg cursor-pointer">
                Cancel
              </button>
              <button
                onClick={() => handleDispatchEmail(confirmReport)}
                className="px-4 py-2 bg-[#166534] text-white rounded-lg font-medium cursor-pointer"
              >
                Confirm &amp; Send
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
