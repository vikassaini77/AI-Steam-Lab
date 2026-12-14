// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import ExperimentWorkspace from '../ExperimentWorkspace';
import LabHistory from '../../../pages/dashboard/LabHistory';
import ChallengesPage from '../../dashboard/ChallengesPage';
import AITutorPanel from '../../ai-tutor/AITutorPanel';
import {
  buildExperimentReportSnapshot,
  buildOfflineHtmlReport,
  buildOfflinePdfReport,
  triggerReportDownload,
} from '../../../lib/reportSnapshot';
import { DEFAULT_EXPERIMENT_CONFIG } from '../../../lib/experimentDefinitions';
import { buildLocalTutorChatReply } from '../../../lib/offlinePhysicsTutor';
import { getOrCreateAnnaSession, resetAnnaSession, runAnnaTurn } from '../../../lib/annaAgentService';
import { useExperimentSessionStore } from '../../../store/useExperimentSessionStore';

vi.mock('../../../lib/api', () => ({
  getApiBaseUrl: () => 'http://localhost:8000',
  getAuthHeaders: async () => ({ 'Content-Type': 'application/json' }),
}));

vi.mock('../../../lib/notificationStore', () => ({
  pushNotification: vi.fn(),
}));

class ResizeObserverMock {
  observe() {}
  unobserve() {}
  disconnect() {}
}

describe('Candidate v0.1.9 Review Changes Regression Suite', () => {
  beforeEach(() => {
    vi.stubGlobal('ResizeObserver', ResizeObserverMock);
    localStorage.clear();
    useExperimentSessionStore.getState().resetSession();
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('reproduces reviewer fixture (4.800 & 5.200 manual trials -> History Mean Period 5.000 s -> offline PDF binary)', async () => {
    const capturedDownloads: Array<{ blob: Blob; filename: string }> = [];

    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.reject(new Error('Offline review environment'))),
    );
    vi.spyOn(URL, 'createObjectURL').mockImplementation((obj: Blob | MediaSource) => {
      if (obj instanceof Blob) {
        capturedDownloads.push({ blob: obj, filename: '' });
      }
      return 'blob:mock-download';
    });
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      if (capturedDownloads.length > 0 && !capturedDownloads[capturedDownloads.length - 1].filename) {
        capturedDownloads[capturedDownloads.length - 1].filename = this.download;
      }
    });

    const { unmount } = render(
      <MemoryRouter initialEntries={['/dashboard/experiments/pendulum']}>
        <Routes>
          <Route path="/dashboard/experiments/:expId" element={<ExperimentWorkspace />} />
        </Routes>
      </MemoryRouter>,
    );

    // Select Moon 1.62 and length 1.0 m
    fireEvent.click(await screen.findByRole('button', { name: /2\. Setup Parameters/i }));
    fireEvent.click(await screen.findByRole('button', { name: /Moon \(1\.62\)/i }));
    fireEvent.click(screen.getByRole('button', { name: '1.0 m' }));

    // Enter 4.800 and 5.200 via Add Trial (without using stopwatch)
    fireEvent.click(screen.getByRole('button', { name: /3\. Record Measurements/i }));
    const manualInput = screen.getByLabelText('Manual trial measurement');

    fireEvent.change(manualInput, { target: { value: '4.800' } });
    fireEvent.click(screen.getByRole('button', { name: /^Add Trial$/i }));
    fireEvent.change(manualInput, { target: { value: '5.200' } });
    fireEvent.click(screen.getByRole('button', { name: /^Add Trial$/i }));

    // Verify chips are labeled Manual Entry, NEVER Stopwatch Trial
    const manualChips = screen.getAllByText(/Manual Entry/i);
    expect(manualChips.length).toBeGreaterThanOrEqual(2);
    expect(screen.queryByText(/Trial #1\s*·\s*Stopwatch Trial/i)).toBeNull();

    // Compute offline & check Results + provenance
    fireEvent.click(screen.getByRole('button', { name: /Compute Results & Scientific Error Analysis/i }));
    await waitFor(() => {
      expect(screen.getByText(/5\.000s/)).toBeTruthy();
      expect(screen.getByText(/Experimental Measurements \(Manual Entry\)/i)).toBeTruthy();
    });
    expect(screen.queryByText(/User-Recorded Stopwatch Trials/i)).toBeNull();

    // Offline AI Tutor Tab 5 explanation still produces usable physics output
    fireEvent.click(screen.getByRole('button', { name: /Ask AI Tutor to Explain Results/i }));
    await waitFor(() => {
      expect(screen.getByText(/Offline Physics Analysis/i)).toBeTruthy();
    });

    // Save to local archive and inspect History
    fireEvent.click(screen.getByRole('button', { name: /Save Experiment/i }));
    await waitFor(() => {
      const db = JSON.parse(localStorage.getItem('local_stem_db') || '{}');
      expect(db.experiments?.length).toBe(1);
      expect(db.experiments[0].data_source).toBe('user_manual');
    });

    // Export Report PDF offline -> MUST deliver genuine .pdf Blob starting with %PDF-, NOT .html
    fireEvent.click(screen.getByRole('button', { name: /Export Report PDF/i }));
    await waitFor(() => expect(capturedDownloads.length).toBe(1));
    expect(capturedDownloads[0].filename.endsWith('.pdf')).toBe(true);
    expect(capturedDownloads[0].blob.type).toContain('pdf');
    const pdfBytes = new Uint8Array(await capturedDownloads[0].blob.arrayBuffer());
    const pdfHeader = String.fromCharCode(...pdfBytes.slice(0, 5));
    expect(pdfHeader).toBe('%PDF-');

    // Explicit Export HTML option produces HTML with manual provenance
    fireEvent.click(screen.getByRole('button', { name: /^Export HTML$/i }));
    await waitFor(() => expect(capturedDownloads.length).toBe(2));
    expect(capturedDownloads[1].filename.endsWith('.html')).toBe(true);
    const htmlText = await capturedDownloads[1].blob.text();
    expect(htmlText).toContain('<!DOCTYPE html>');
    expect(htmlText).toContain('User-Entered Manual Trials');
    expect(htmlText).not.toContain('User-Recorded Stopwatch Trials');

    unmount();

    // Now render History & Records page with the saved archive entry
    render(
      <MemoryRouter initialEntries={['/dashboard/history']}>
        <Routes>
          <Route path="/dashboard/history" element={<LabHistory />} />
        </Routes>
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByText('Mean Period')).toBeTruthy();
      expect(screen.getByText('5.000 s')).toBeTruthy();
      expect(screen.getByText('User Manual Entry')).toBeTruthy();
    });
    expect(screen.queryByText(/Peak Velocity/i)).toBeNull();
    expect(screen.queryByText(/User Stopwatch Trial/i)).toBeNull();

    // Download Lab PDF from History offline -> MUST deliver genuine .pdf Blob
    fireEvent.click(screen.getByRole('button', { name: /Download Lab PDF/i }));
    await waitFor(() => expect(capturedDownloads.length).toBe(3));
    expect(capturedDownloads[2].filename.endsWith('.pdf')).toBe(true);
    const histPdfHeader = String.fromCharCode(
      ...new Uint8Array(await capturedDownloads[2].blob.arrayBuffer()).slice(0, 5),
    );
    expect(histPdfHeader).toBe('%PDF-');
  });

  it('distinguishes stopwatch trials and mixed sessions accurately in snapshot and HTML/PDF exports', async () => {
    const snapshotManual = buildExperimentReportSnapshot({
      expId: 'pendulum',
      config: { ...DEFAULT_EXPERIMENT_CONFIG, length: 1.0, gravity: 1.62 },
      trials: [
        { id: 'm1', value: 4.8, provenance: 'user_manual', recordedAt: '2026-12-07T00:00:00Z', configKey: 'k' },
        { id: 'm2', value: 5.2, provenance: 'user_manual', recordedAt: '2026-12-07T00:01:00Z', configKey: 'k' },
      ],
      theoreticalData: { primary_theoretical_value: 4.9365 },
      experimentResult: null,
    });
    expect(snapshotManual.measurement_provenance).toBe('user_manual');
    expect(snapshotManual.measurement_source_label).toBe('User-Entered Manual Trials');
    expect(snapshotManual.recorded_trial_sources).toEqual(['user_manual', 'user_manual']);
    const manualHtml = buildOfflineHtmlReport(snapshotManual);
    expect(manualHtml).toContain('Manual Entry');
    expect(manualHtml).not.toContain('User-Recorded Stopwatch Trials');

    const manualPdf = await buildOfflinePdfReport(snapshotManual);
    expect(manualPdf.type).toContain('pdf');
    expect(manualPdf.size).toBeGreaterThan(500);

    const snapshotMixed = buildExperimentReportSnapshot({
      expId: 'pendulum',
      config: { ...DEFAULT_EXPERIMENT_CONFIG, length: 1.0, gravity: 1.62 },
      trials: [
        { id: 'm1', value: 4.8, provenance: 'user_manual', recordedAt: '2026-12-07T00:00:00Z', configKey: 'k' },
        { id: 's1', value: 5.0, provenance: 'user_stopwatch', recordedAt: '2026-12-07T00:01:00Z', configKey: 'k' },
      ],
      theoreticalData: { primary_theoretical_value: 4.9365 },
      experimentResult: null,
    });
    expect(snapshotMixed.measurement_provenance).toBe('user_mixed');
    expect(snapshotMixed.measurement_source_label).toContain('Stopwatch & Manual Entry');

    // Also test triggerReportDownload falls back to local_pdf even if server returns HTML instead of PDF
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(JSON.stringify({ status: 'success', format: 'html', filename: 'bad.html', download_url: '/api/bad.html' }), { status: 200 })),
    );
    const downloads: Blob[] = [];
    vi.spyOn(URL, 'createObjectURL').mockImplementation((b: Blob | MediaSource) => {
      if (b instanceof Blob) downloads.push(b);
      return 'blob:local-pdf';
    });
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});

    const res = await triggerReportDownload(snapshotManual, 'http://localhost:8000', {}, 'pdf');
    expect(res.mode).toBe('local_pdf');
    expect(res.filename.endsWith('.pdf')).toBe(true);
    expect(downloads[0].type).toContain('pdf');
  });

  it('guards empty Anna host agent responses and provides offline physics chat replies', async () => {
    const emptySession = {
      uuid: 'anna-empty-sess',
      run: vi.fn(async () => ({ content: '' })),
      refresh: vi.fn(async () => {}),
    };
    vi.stubGlobal('anna', {
      agent: {
        session: Object.assign(
          vi.fn(async () => emptySession),
          { attach: vi.fn(async () => emptySession) },
        ),
      },
    });

    resetAnnaSession('chat-empty-test');
    const session = await getOrCreateAnnaSession('chat-empty-test');
    expect(session).not.toBeNull();
    await expect(
      runAnnaTurn(session!, 'Explain pendulum period', false, null, () => {}),
    ).rejects.toThrow(/empty response/i);

    const offlineReply = buildLocalTutorChatReply(
      'How does length affect pendulum period?',
      { experiment_type: 'Simple Pendulum', current_metrics: { angle: 15, speed: 0.42 } },
      'guided_learning',
    );
    expect(offlineReply).toContain('$$T_0 = 2\\pi\\sqrt{\\frac{L}{g}}$$');
    expect(offlineReply).toContain('Offline Physics Reference Mode');
  });

  it('returns real MCQs with A/B/C/D options in offline Quiz mode and grades learner answers', async () => {
    const q1 = buildLocalTutorChatReply(
      'Give me a multiple-choice question about conservation of momentum',
      null,
      'quiz',
      [],
    );
    expect(q1).toContain('[Quiz ID: momentum-1]');
    expect(q1).toContain('**A)**');
    expect(q1).toContain('**B)**');
    expect(q1).toContain('**C)**');
    expect(q1).toContain('**D)**');
    expect(q1).toContain('Offline Quiz Mode');

    // Selecting option C grades correctly
    const gradeCorrect = buildLocalTutorChatReply('C', null, 'quiz', [
      { role: 'assistant', content: q1 },
    ]);
    expect(gradeCorrect).toContain('Correct! Option C');
    expect(gradeCorrect).toContain('Law of Conservation of Linear Momentum');

    // Follow-up quiz request rotates to momentum-2 instead of repeating momentum-1
    const q2 = buildLocalTutorChatReply(
      'Ask another momentum quiz question',
      null,
      'quiz',
      [{ role: 'assistant', content: q1 }],
    );
    expect(q2).toContain('[Quiz ID: momentum-2]');
    expect(q2).toContain('**A)**');

    // Full AITutorPanel integration in Quiz mode when both Anna host and backend fail
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.reject(new Error('Offline'))),
    );
    render(
      <MemoryRouter>
        <AITutorPanel />
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByRole('button', { name: /^Quiz$/i }));
    const textarea = screen.getByPlaceholderText('Ask me anything...');
    fireEvent.change(textarea, {
      target: { value: 'Ask me a multiple-choice question on conservation of momentum' },
    });
    fireEvent.keyDown(textarea, { key: 'Enter', shiftKey: false });

    await waitFor(() => {
      expect(screen.getByText(/Offline Quiz Mode/i)).toBeTruthy();
      expect(screen.getByText(/Two carts on a frictionless linear track collide/i)).toBeTruthy();
      expect(screen.getByText(/Reply with/i)).toBeTruthy();
    });
  });

  it('opens Pendulum immediately from Challenges -> Launch Lab even when backend requests hang', async () => {
    // Simulate hung/unreachable network proxy where fetch never settles on its own
    vi.stubGlobal(
      'fetch',
      vi.fn(() => new Promise<Response>(() => {})),
    );

    render(
      <MemoryRouter initialEntries={['/dashboard/challenges']}>
        <Routes>
          <Route path="/dashboard/challenges" element={<ChallengesPage />} />
          <Route path="/dashboard/experiments/:expId" element={<ExperimentWorkspace />} />
        </Routes>
      </MemoryRouter>,
    );

    const questTitle = await screen.findByText('Pendulum Period Quest');
    expect(questTitle).toBeTruthy();
    const launchButtons = screen.getAllByRole('button', { name: /Launch Lab|Rerun Lab/i });
    fireEvent.click(launchButtons[0]);

    // Workspace must render immediately using synchronous default curriculum without waiting 15s
    await waitFor(() => {
      expect(screen.getByText('Simple Pendulum Harmonic Motion')).toBeTruthy();
      expect(screen.getByRole('button', { name: /1\. Guide & Objectives/i })).toBeTruthy();
      expect(screen.getByRole('button', { name: /2\. Setup Parameters/i })).toBeTruthy();
      expect(screen.getByText(/T₀ = 2π√\(L \/ g\)/)).toBeTruthy();
    });
    expect(screen.queryByText(/Loading scientific experiment curriculum/i)).toBeNull();
  });
});
