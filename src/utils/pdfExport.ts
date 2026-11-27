import { jsPDF } from 'jspdf';
import type { SafetyEventRecord } from '../types/safety';

export interface ReportSummaryData {
  generatedAt: string;
  reportType: 'daily' | 'events' | 'review_status';
  totals: {
    totalEvents: number;
    pendingReviews: number;
    confirmedIncidents: number;
    rejectedFalsePositives: number;
    escalatedEvents: number;
    resolvedEvents: number;
    aiPredictionsUnverified: number;
  };
  priorityBreakdown: Record<string, number>;
  categoryBreakdown: Record<string, number>;
  events: SafetyEventRecord[];
  sensorSummary: {
    totalReadings: number;
    thresholdExcursions: number;
    latestSource: string;
  };
  disclaimer: string;
}

export function exportSafetyReportPdf(report: ReportSummaryData): void {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageW = doc.internal.pageSize.getWidth();
  let y = 16;

  const ensureSpace = (neededMm: number) => {
    if (y + neededMm > 276) {
      doc.addPage();
      y = 16;
    }
  };

  // Header
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(16);
  doc.setTextColor(15, 23, 42);
  doc.text('PetroGuard AI — Petroleum Safety Inspection Report', 14, y);
  y += 6;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(71, 85, 105);
  doc.text(
    `Report Scope: ${report.reportType.toUpperCase()}  |  Generated: ${new Date(
      report.generatedAt
    ).toLocaleString()}`,
    14,
    y
  );
  y += 6;

  // Governance Disclaimer Box
  doc.setDrawColor(217, 119, 6);
  doc.setFillColor(255, 251, 235);
  doc.rect(14, y, pageW - 28, 14, 'FD');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(146, 64, 14);
  const disclaimerLines = doc.splitTextToSize(report.disclaimer, pageW - 34);
  doc.text(disclaimerLines, 17, y + 5);
  y += 20;

  // Summary Totals
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(15, 23, 42);
  doc.text('1. Executive Summary (AI Predictions vs. Human-Verified Records)', 14, y);
  y += 6;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.setTextColor(30, 41, 59);
  const summaryRows = [
    `Total Recorded Events: ${report.totals.totalEvents}   |   AI Predictions Awaiting Review: ${report.totals.aiPredictionsUnverified}`,
    `Human-Verified Confirmed Incidents: ${report.totals.confirmedIncidents}   |   Resolved: ${report.totals.resolvedEvents}   |   Rejected False Positives: ${report.totals.rejectedFalsePositives}`,
    `Priority Distribution — Urgent: ${report.priorityBreakdown.Urgent ?? 0}, High: ${report.priorityBreakdown.High ?? 0}, Medium: ${report.priorityBreakdown.Medium ?? 0}, Low: ${report.priorityBreakdown.Low ?? 0}`,
    `Sensor Telemetry Context: ${report.sensorSummary.totalReadings} logged samples (${report.sensorSummary.thresholdExcursions} threshold excursions) · Active Source: ${report.sensorSummary.latestSource.toUpperCase()}`,
  ];
  for (const line of summaryRows) {
    doc.text(line, 14, y);
    y += 5.5;
  }
  y += 4;

  // Event Details
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(15, 23, 42);
  doc.text(`2. Inspection Event Records (${report.events.length})`, 14, y);
  y += 6;

  if (report.events.length === 0) {
    doc.setFont('helvetica', 'italic');
    doc.setFontSize(9.5);
    doc.setTextColor(100, 116, 139);
    doc.text('No inspection events recorded for this period.', 14, y);
  }

  for (const ev of report.events.slice(0, 25)) {
    ensureSpace(44);
    doc.setDrawColor(226, 232, 240);
    doc.setFillColor(248, 250, 252);
    doc.rect(14, y, pageW - 28, 38, 'FD');

    const isVerified =
      ev.reviewStatus === 'Confirmed' || ev.reviewStatus === 'Resolved';
    const badgeLabel = isVerified
      ? `HUMAN-VERIFIED (${ev.reviewStatus.toUpperCase()})`
      : `AI PREDICTION (${ev.reviewStatus.toUpperCase()})`;

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.5);
    doc.setTextColor(15, 23, 42);
    doc.text(
      `${ev.id} · ${ev.category} · Priority: ${ev.priority}`,
      17,
      y + 5.5
    );

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(71, 85, 105);
    doc.text(
      `${new Date(ev.timestamp).toLocaleString()} · ${ev.cameraName} · Confidence: ${Math.round(
        ev.confidenceAvg * 100
      )}% · ${badgeLabel}`,
      17,
      y + 10.5
    );

    const textWidth = ev.evidenceImageData.startsWith('data:image/')
      ? pageW - 76
      : pageW - 34;

    doc.setFontSize(8.5);
    doc.setTextColor(30, 41, 59);
    const sumLines = doc.splitTextToSize(ev.summary, textWidth);
    doc.text(sumLines.slice(0, 2), 17, y + 16);

    const sensorLine = ev.sensorSnapshot
      ? `Sensor (${ev.sensorSnapshot.source.toUpperCase()}): H2S ${ev.sensorSnapshot.gasH2sPpm} ppm, CH4 ${ev.sensorSnapshot.gasCh4Lel}% LEL, Temp ${ev.sensorSnapshot.temperatureC} C, Press ${ev.sensorSnapshot.pressureBar} bar`
      : 'Sensor Context: Unavailable';
    doc.setFontSize(8);
    doc.setTextColor(71, 85, 105);
    doc.text(sensorLine, 17, y + 26.5);

    if (ev.reviewer) {
      doc.text(
        `Reviewer: ${ev.reviewer} — ${ev.operatorFeedback || 'Reviewed'}`,
        17,
        y + 32
      );
    }

    if (ev.evidenceImageData && ev.evidenceImageData.startsWith('data:image/jpeg')) {
      try {
        doc.addImage(ev.evidenceImageData, 'JPEG', pageW - 56, y + 4, 39, 24);
      } catch {
        // Ignore non-embeddable image encoding
      }
    }

    y += 42;
  }

  doc.save(
    `petroguard_${report.reportType}_report_${new Date()
      .toISOString()
      .slice(0, 10)}.pdf`
  );
}
