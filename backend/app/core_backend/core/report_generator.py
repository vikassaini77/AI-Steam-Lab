"""
NeuroLab AI: Provenance-Aware Scientific Lab Report Generator
Generates structured lab reports in PDF (ReportLab) or HTML format with:
- Explicit separation of theoretical predictions, user-recorded trials, webcam CV
  measurements, and simulated/demo telemetry.
- Honest verification status and scope (never fabricating "Server Verified",
  "Gravity Verified", or statistical uncertainties when trials < 2).
- Storage & synchronization status disclosure (local vs unauthenticated vs cloud).
- Reproducible SHA-256 content integrity digest (explicitly scoped to payload
  tamper-detection rather than physical/scientific certification).
- Path-traversal filename sanitization and XML/HTML escaping.
"""
import html
import json
import os
import re
import uuid
import hashlib
import tempfile
from datetime import datetime, timezone
from typing import Dict, Any, List, Optional, Tuple
from xml.sax.saxutils import escape as xml_escape
from pydantic import BaseModel, Field

from app.logger import logger

REPORTS_DIR = os.path.join(tempfile.gettempdir(), "neurolab_reports")
os.makedirs(REPORTS_DIR, exist_ok=True)

SAFE_FILENAME_REGEX = re.compile(r"^[a-zA-Z0-9_\-\.]+$")


class VerificationStatusModel(BaseModel):
    status: str = Field(
        default="unverified_computation",
        description="Machine status: unverified_theoretical_only, recorded_user_unverified, simulated_unverified, provenance_hash_present",
    )
    label: str = Field(
        default="Computed Result Only (Physical Measurement Not Independently Verified)",
        description="Human-readable verification status",
    )
    scope: str = Field(
        default="Analytical equations evaluated from configured parameters. Real-world sensor calibration, local gravity, and external timing were not independently verified.",
        description="Explicit scope of what was and was not verified",
    )
    is_scientifically_verified: bool = Field(default=False)
    is_physically_authenticated: bool = Field(default=False)


class StorageSyncStatusModel(BaseModel):
    storage_location: str = Field(
        default="ephemeral_session",
        description="local_browser_archive | cloud_database | local_and_cloud | ephemeral_session",
    )
    sync_state: str = Field(
        default="not_persisted",
        description="local_only | unauthenticated_cloud_skipped | cloud_sync_failed | cloud_synced | not_persisted",
    )
    authenticated: bool = Field(default=False)
    label: str = Field(
        default="Session Snapshot Only (Not Archived to Cloud)",
        description="Clear sync description",
    )


class ExperimentReportSnapshot(BaseModel):
    experiment_id: str = Field(default="session")
    experiment_type: str = Field(default="physics")
    experiment_title: str = Field(default="Physics Experiment")
    student_name: str = Field(default="NeuroLab Scholar")
    configuration: Dict[str, Any] = Field(default_factory=dict)
    measurement_provenance: str = Field(default="theoretical_prediction")
    measurement_source_label: str = Field(default="Theoretical Prediction Only (No Physical Trials)")
    recorded_trials: List[float] = Field(default_factory=list)
    recorded_trial_sources: List[str] = Field(default_factory=list)
    trial_unit: str = Field(default="s")
    theoretical_predictions: Dict[str, Any] = Field(default_factory=dict)
    experimental_statistics: Dict[str, Any] = Field(default_factory=dict)
    simulated_telemetry: Optional[Dict[str, Any]] = Field(default=None)
    generated_at: str = Field(default_factory=lambda: datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M:%S UTC"))
    calculation_method: str = Field(default="Analytical Physics Model")
    report_origin: str = Field(default="Server-Generated Report")
    storage_sync_status: StorageSyncStatusModel = Field(default_factory=StorageSyncStatusModel)
    verification_status: VerificationStatusModel = Field(default_factory=VerificationStatusModel)
    summary: str = Field(default="")


def compute_report_digest(payload: Dict[str, Any]) -> str:
    """
    Computes a deterministic SHA-256 content integrity digest (first 16 hex chars
    of full SHA-256) for detecting accidental payload modification.
    Does NOT prove scientific validity or physical authenticity.
    """
    canonical = json.dumps(payload, sort_keys=True, default=str)
    return hashlib.sha256(canonical.encode("utf-8")).hexdigest()[:16]


def compute_report_hash(metadata: Dict[str, Any], metrics: Dict[str, Any]) -> str:
    """Backwards-compatible alias for compute_report_digest."""
    return compute_report_digest({"metadata": metadata, "metrics": metrics})


def _sanitize_legacy_metric_key(key: str) -> str:
    clean = str(key).strip()
    if clean.lower() == "gravity_verified":
        return "Configured Gravity"
    if " " in clean or "(" in clean:
        return clean
    return clean.replace("_", " ").title()


def _sanitize_legacy_metric_value(val: Any) -> str:
    if val is None:
        return "N/A"
    s = str(val)
    if s.strip() in ("Verified (100%)", "Server Verified"):
        return "Unavailable (No Independent Verification)"
    return s


def _format_display_val(val: Any, unit: str = "") -> str:
    if val is None:
        return "N/A"
    if isinstance(val, float):
        if unit:
            return f"{val:.4f} {unit}".strip()
        return f"{val:.4f}"
    s = str(val).strip()
    return s if s else "N/A"


def normalize_report_snapshot(
    experiment_name: str,
    student_name: str,
    metrics: Optional[Dict[str, Any]] = None,
    ai_summary: str = "",
    report_snapshot: Optional[Dict[str, Any]] = None,
) -> ExperimentReportSnapshot:
    """
    Builds a validated ExperimentReportSnapshot from either an explicit structured
    snapshot or legacy flat metrics dictionary without fabricating verification.
    """
    timestamp_str = datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M:%S UTC")

    if report_snapshot and isinstance(report_snapshot, dict):
        merged = dict(report_snapshot)
        merged.setdefault("experiment_title", experiment_name or "Physics Experiment")
        merged.setdefault("student_name", student_name or "NeuroLab Scholar")
        merged["generated_at"] = merged.get("generated_at") or timestamp_str
        merged["report_origin"] = merged.get("report_origin") or "Server-Generated Report"
        if ai_summary and not merged.get("summary"):
            merged["summary"] = ai_summary

        snap = ExperimentReportSnapshot(**merged)
        # Never allow false experimental statistics when 0 trials exist
        n_trials = len(snap.recorded_trials)
        stats = dict(snap.experimental_statistics or {})
        stats["sample_size"] = n_trials
        if n_trials == 0:
            stats["experimental_mean"] = None
            stats["sample_standard_deviation"] = None
            stats["standard_error"] = None
            stats["percentage_error"] = None
            if snap.measurement_provenance not in ("simulated_telemetry", "preset_demo"):
                snap.measurement_provenance = "theoretical_prediction"
                snap.measurement_source_label = "Theoretical Prediction Only (0 Recorded Trials)"
        elif n_trials == 1:
            stats["sample_standard_deviation"] = None
            stats["standard_error"] = None
        snap.experimental_statistics = stats
        return snap

    # Legacy flat metrics compatibility (e.g., direct callers / older archives)
    clean_metrics = {
        _sanitize_legacy_metric_key(k): _sanitize_legacy_metric_value(v)
        for k, v in (metrics or {}).items()
    }
    return ExperimentReportSnapshot(
        experiment_id="legacy_request",
        experiment_type="physics",
        experiment_title=experiment_name or "Physics Experiment",
        student_name=student_name or "NeuroLab Scholar",
        configuration={"Submitted Fields": clean_metrics} if clean_metrics else {},
        measurement_provenance="theoretical_prediction",
        measurement_source_label="Ad-Hoc Summary Metrics (No Structured Trial Log Provided)",
        recorded_trials=[],
        theoretical_predictions=clean_metrics,
        experimental_statistics={
            "sample_size": 0,
            "experimental_mean": None,
            "sample_standard_deviation": None,
            "standard_error": None,
            "percentage_error": None,
        },
        generated_at=timestamp_str,
        calculation_method="Summary Payload Submission",
        report_origin="Server-Generated Report",
        storage_sync_status=StorageSyncStatusModel(
            storage_location="ephemeral_session",
            sync_state="not_persisted",
            authenticated=False,
            label="Session Request Only (Archive Sync State Unknown)",
        ),
        verification_status=VerificationStatusModel(
            status="unverified_summary_payload",
            label="Server-Generated Summary (Not Scientifically or Physically Verified)",
            scope="Generated from client-submitted summary fields without raw trial array verification.",
            is_scientifically_verified=False,
            is_physically_authenticated=False,
        ),
        summary=ai_summary or "No raw experimental trial array was included in this report request.",
    )


def _snapshot_digest_payload(snap: ExperimentReportSnapshot) -> Dict[str, Any]:
    return {
        "experiment_id": snap.experiment_id,
        "experiment_type": snap.experiment_type,
        "experiment_title": snap.experiment_title,
        "student_name": snap.student_name,
        "configuration": snap.configuration,
        "measurement_provenance": snap.measurement_provenance,
        "recorded_trials": snap.recorded_trials,
        "theoretical_predictions": snap.theoretical_predictions,
        "experimental_statistics": snap.experimental_statistics,
        "simulated_telemetry": snap.simulated_telemetry,
        "calculation_method": snap.calculation_method,
    }


_PROVENANCE_SHORT_LABELS = {
    "user_manual": "Manual Entry",
    "user_stopwatch": "Stopwatch Trial",
    "user_mixed": "Stopwatch & Manual",
    "webcam_cv": "Webcam CV",
    "preset_demo": "Demo Preset",
    "simulated_telemetry": "Simulated",
    "theoretical_prediction": "Theoretical",
}


def _format_trial_with_source(index: int, value: float, unit: str, sources: List[str]) -> str:
    base = f"#{index + 1}: {value:.3f} {unit}".strip()
    if 0 <= index < len(sources):
        src_label = _PROVENANCE_SHORT_LABELS.get(sources[index], sources[index])
        return f"{base} [{src_label}]"
    return base


def generate_pdf_report(
    experiment_name: str,
    student_name: str,
    metrics: Dict[str, Any],
    ai_summary: str,
    target_path: str,
    report_snapshot: Optional[Dict[str, Any]] = None,
) -> bool:
    """
    Compiles a structured scientific PDF document using ReportLab with explicit
    provenance, sync state, and verification scope.
    """
    try:
        from reportlab.lib.pagesizes import letter
        from reportlab.lib import colors
        from reportlab.lib.styles import getSampleStyleSheet, ParagraphStyle
        from reportlab.platypus import SimpleDocTemplate, Paragraph, Spacer, Table, TableStyle, HRFlowable

        snap = normalize_report_snapshot(
            experiment_name=experiment_name,
            student_name=student_name,
            metrics=metrics,
            ai_summary=ai_summary,
            report_snapshot=report_snapshot,
        )
        content_digest = compute_report_digest(_snapshot_digest_payload(snap))

        doc = SimpleDocTemplate(
            target_path,
            pagesize=letter,
            rightMargin=40,
            leftMargin=40,
            topMargin=40,
            bottomMargin=40,
        )

        styles = getSampleStyleSheet()
        title_style = ParagraphStyle(
            "DocTitle",
            parent=styles["Heading1"],
            fontSize=20,
            leading=24,
            textColor=colors.HexColor("#0891b2"),
            fontName="Helvetica-Bold",
            spaceAfter=4,
        )
        subtitle_style = ParagraphStyle(
            "DocSubtitle",
            parent=styles["Heading2"],
            fontSize=12.5,
            leading=16,
            textColor=colors.HexColor("#334155"),
            fontName="Helvetica-Bold",
            spaceAfter=12,
        )
        heading_style = ParagraphStyle(
            "SectionHeading",
            parent=styles["Heading3"],
            fontSize=10.5,
            leading=14,
            textColor=colors.HexColor("#0e7490"),
            fontName="Helvetica-Bold",
            spaceBefore=10,
            spaceAfter=5,
        )
        body_style = ParagraphStyle(
            "DocBody",
            parent=styles["Normal"],
            fontSize=9,
            leading=13,
            textColor=colors.HexColor("#1e293b"),
            fontName="Helvetica",
        )
        scope_style = ParagraphStyle(
            "ScopeNote",
            parent=styles["Normal"],
            fontSize=8.5,
            leading=12,
            textColor=colors.HexColor("#334155"),
            fontName="Helvetica",
        )
        footer_style = ParagraphStyle(
            "DocFooter",
            parent=styles["Italic"],
            fontSize=7.5,
            leading=10,
            textColor=colors.HexColor("#64748b"),
            alignment=1,
        )

        def styled_table(rows: List[List[Any]], col_widths: List[int]) -> Table:
            tbl = Table(rows, colWidths=col_widths)
            tbl.setStyle(
                TableStyle([
                    ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#0891b2")),
                    ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
                    ("FONTNAME", (0, 0), (-1, 0), "Helvetica-Bold"),
                    ("FONTSIZE", (0, 0), (-1, 0), 9),
                    ("BOTTOMPADDING", (0, 0), (-1, 0), 6),
                    ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, colors.HexColor("#f8fafc")]),
                    ("GRID", (0, 0), (-1, -1), 0.5, colors.HexColor("#cbd5e1")),
                    ("PADDING", (0, 0), (-1, -1), 5),
                    ("FONTSIZE", (0, 1), (-1, -1), 8.5),
                    ("VALIGN", (0, 0), (-1, -1), "TOP"),
                ])
            )
            return tbl

        elements = []

        # 1. Header
        elements.append(Paragraph("NEUROLAB AI — SCIENTIFIC LAB REPORT", title_style))
        elements.append(Paragraph(f"Experiment: {xml_escape(snap.experiment_title)}", subtitle_style))
        elements.append(HRFlowable(width="100%", thickness=2, color=colors.HexColor("#0891b2"), spaceAfter=12))

        # 2. Provenance, Sync & Verification Metadata Grid
        meta_data = [
            [
                Paragraph("<b>Student / Reporter:</b>", body_style),
                Paragraph(xml_escape(snap.student_name), body_style),
                Paragraph("<b>Generated At:</b>", body_style),
                Paragraph(xml_escape(snap.generated_at), body_style),
            ],
            [
                Paragraph("<b>Experiment Identity:</b>", body_style),
                Paragraph(xml_escape(f"{snap.experiment_type} ({snap.experiment_id})"), body_style),
                Paragraph("<b>Report Origin:</b>", body_style),
                Paragraph(xml_escape(snap.report_origin), body_style),
            ],
            [
                Paragraph("<b>Measurement Source:</b>", body_style),
                Paragraph(xml_escape(snap.measurement_source_label), body_style),
                Paragraph("<b>Calculation Method:</b>", body_style),
                Paragraph(xml_escape(snap.calculation_method), body_style),
            ],
            [
                Paragraph("<b>Storage & Cloud Sync:</b>", body_style),
                Paragraph(xml_escape(snap.storage_sync_status.label), body_style),
                Paragraph("<b>Content Digest (SHA-256):</b>", body_style),
                Paragraph(f"<code>{xml_escape(content_digest)}</code>", body_style),
            ],
            [
                Paragraph("<b>Verification Status:</b>", body_style),
                Paragraph(xml_escape(snap.verification_status.label), body_style),
                Paragraph("<b>Verification Scope:</b>", body_style),
                Paragraph(xml_escape(snap.verification_status.scope), scope_style),
            ],
        ]
        meta_table = Table(meta_data, colWidths=[110, 155, 110, 155])
        meta_table.setStyle(
            TableStyle([
                ("BACKGROUND", (0, 0), (-1, -1), colors.HexColor("#f8fafc")),
                ("BOX", (0, 0), (-1, -1), 0.5, colors.HexColor("#cbd5e1")),
                ("INNERGRID", (0, 0), (-1, -1), 0.5, colors.HexColor("#e2e8f0")),
                ("PADDING", (0, 0), (-1, -1), 5),
                ("VALIGN", (0, 0), (-1, -1), "TOP"),
            ])
        )
        elements.append(meta_table)
        elements.append(Spacer(1, 10))

        # 3. Experiment Configuration
        elements.append(Paragraph("EXPERIMENT CONFIGURATION (INPUT PARAMETERS)", heading_style))
        config_rows: List[List[Any]] = [["Parameter", "Configured Value"]]
        flat_cfg = snap.configuration.get("Submitted Fields") if isinstance(snap.configuration.get("Submitted Fields"), dict) else snap.configuration
        for k, v in (flat_cfg or {}).items():
            config_rows.append([_sanitize_legacy_metric_key(k), _format_display_val(v)])
        if len(config_rows) == 1:
            config_rows.append(["Configuration", "N/A (No parameters provided)"])
        elements.append(styled_table(config_rows, [230, 300]))
        elements.append(Spacer(1, 10))

        # 4. Theoretical Predictions
        elements.append(Paragraph("THEORETICAL PREDICTIONS (ANALYTICAL MODEL)", heading_style))
        theo_rows: List[List[Any]] = [["Theoretical Quantity", "Predicted Value"]]
        for k, v in (snap.theoretical_predictions or {}).items():
            theo_rows.append([_sanitize_legacy_metric_key(k), _format_display_val(v)])
        if len(theo_rows) == 1:
            theo_rows.append(["Theoretical Prediction", "N/A"])
        elements.append(styled_table(theo_rows, [230, 300]))
        elements.append(Spacer(1, 10))

        # 5. Recorded Trials & Experimental Statistics
        elements.append(Paragraph("RECORDED TRIALS & EXPERIMENTAL STATISTICS", heading_style))
        n_trials = len(snap.recorded_trials)
        stats = snap.experimental_statistics or {}
        exp_rows: List[List[Any]] = [["Metric / Observation", "Value"]]
        exp_rows.append(["Measurement Provenance", snap.measurement_source_label])
        exp_rows.append(["Recorded Trial Count (n)", str(n_trials)])
        if n_trials > 0:
            trials_str = ", ".join(
                _format_trial_with_source(i, t, snap.trial_unit, snap.recorded_trial_sources)
                for i, t in enumerate(snap.recorded_trials)
            )
            exp_rows.append(["Individual Trial Values", Paragraph(xml_escape(trials_str), body_style)])
        else:
            exp_rows.append(["Individual Trial Values", "None recorded (0 trials)"])

        exp_rows.append(["Experimental Mean", _format_display_val(stats.get("experimental_mean"), snap.trial_unit)])
        sd_val = stats.get("sample_standard_deviation")
        exp_rows.append([
            "Sample Standard Deviation (n - 1)",
            _format_display_val(sd_val, snap.trial_unit) if sd_val is not None else "N/A (Requires >= 2 trials)",
        ])
        se_val = stats.get("standard_error")
        exp_rows.append([
            "Standard Error of Mean (SD / sqrt(n))",
            _format_display_val(se_val, snap.trial_unit) if se_val is not None else "N/A (Requires >= 2 trials)",
        ])
        pct_val = stats.get("percentage_error")
        exp_rows.append([
            "Percentage Error (|Exp - Theo| / |Theo|)",
            f"{pct_val:.2f}%" if isinstance(pct_val, (int, float)) else _format_display_val(pct_val),
        ])
        elements.append(styled_table(exp_rows, [230, 300]))
        elements.append(Spacer(1, 10))

        # 6. Simulated Telemetry (if explicitly present)
        if snap.simulated_telemetry:
            elements.append(Paragraph("SIMULATED TELEMETRY (NON-PHYSICAL MODEL OUTPUT)", heading_style))
            sim_rows: List[List[Any]] = [["Simulated Metric", "Value"]]
            for k, v in snap.simulated_telemetry.items():
                sim_rows.append([_sanitize_legacy_metric_key(k), _format_display_val(v)])
            elements.append(styled_table(sim_rows, [230, 300]))
            elements.append(Spacer(1, 10))

        # 7. Scientific Analysis & Pedagogical Summary
        elements.append(Paragraph("SCIENTIFIC ANALYSIS & SUMMARY", heading_style))
        summary_text = snap.summary.strip() if snap.summary else "No experimental narrative logged for this session."
        summary_content = []
        for p in summary_text.split("\n\n"):
            if p.strip():
                summary_content.append(Paragraph(xml_escape(p.strip()), body_style))
                summary_content.append(Spacer(1, 4))

        summary_box = Table([[summary_content]], colWidths=[530])
        summary_box.setStyle(
            TableStyle([
                ("BACKGROUND", (0, 0), (-1, -1), colors.HexColor("#f0f9ff")),
                ("BOX", (0, 0), (-1, -1), 0.8, colors.HexColor("#7dd3fc")),
                ("PADDING", (0, 0), (-1, -1), 9),
            ])
        )
        elements.append(summary_box)
        elements.append(Spacer(1, 16))

        # 8. Footer
        elements.append(HRFlowable(width="100%", thickness=0.5, color=colors.HexColor("#cbd5e1"), spaceAfter=8))
        footer_text = (
            f"{snap.report_origin} by NeuroLab AI • Content Integrity Digest (SHA-256): {content_digest} • "
            "Digest detects payload tampering only; it does not constitute independent physical verification."
        )
        elements.append(Paragraph(xml_escape(footer_text), footer_style))

        doc.build(elements)
        logger.info(f"Generated PDF lab report at {target_path}")
        return True
    except Exception as e:
        logger.warning(f"ReportLab PDF generation failed ({e}); falling back to HTML report.")
        return False


def generate_html_report(
    experiment_name: str,
    student_name: str,
    metrics: Dict[str, Any],
    ai_summary: str,
    target_path: str,
    report_snapshot: Optional[Dict[str, Any]] = None,
) -> None:
    """Compiles a responsive, provenance-aware self-contained HTML lab report."""
    snap = normalize_report_snapshot(
        experiment_name=experiment_name,
        student_name=student_name,
        metrics=metrics,
        ai_summary=ai_summary,
        report_snapshot=report_snapshot,
    )
    content_digest = compute_report_digest(_snapshot_digest_payload(snap))

    def dict_rows_html(d: Dict[str, Any], empty_label: str) -> str:
        if not d:
            return f'<tr><td colspan="2" style="padding: 10px; color: #64748b;">{html.escape(empty_label)}</td></tr>'
        return "".join(
            f"""
            <tr>
              <td style="padding: 9px 14px; font-weight: 600; color: #334155; border-bottom: 1px solid #e2e8f0;">{html.escape(_sanitize_legacy_metric_key(k))}</td>
              <td style="padding: 9px 14px; font-weight: 700; color: #0f172a; border-bottom: 1px solid #e2e8f0; font-family: monospace;">{html.escape(_format_display_val(v))}</td>
            </tr>
            """
            for k, v in d.items()
        )

    flat_cfg = snap.configuration.get("Submitted Fields") if isinstance(snap.configuration.get("Submitted Fields"), dict) else snap.configuration
    config_rows_html = dict_rows_html(flat_cfg or {}, "No parameters configured.")
    theo_rows_html = dict_rows_html(snap.theoretical_predictions or {}, "N/A")

    n_trials = len(snap.recorded_trials)
    stats = snap.experimental_statistics or {}
    trials_text = (
        ", ".join(
            _format_trial_with_source(i, t, snap.trial_unit, snap.recorded_trial_sources)
            for i, t in enumerate(snap.recorded_trials)
        )
        if n_trials > 0
        else "None recorded (0 trials)"
    )
    sd_val = stats.get("sample_standard_deviation")
    se_val = stats.get("standard_error")
    pct_val = stats.get("percentage_error")
    exp_dict = {
        "Measurement Provenance": snap.measurement_source_label,
        "Recorded Trial Count (n)": str(n_trials),
        "Individual Trial Values": trials_text,
        "Experimental Mean": _format_display_val(stats.get("experimental_mean"), snap.trial_unit),
        "Sample Standard Deviation (n - 1)": _format_display_val(sd_val, snap.trial_unit) if sd_val is not None else "N/A (Requires >= 2 trials)",
        "Standard Error of Mean (SD / sqrt(n))": _format_display_val(se_val, snap.trial_unit) if se_val is not None else "N/A (Requires >= 2 trials)",
        "Percentage Error (|Exp - Theo| / |Theo|)": f"{pct_val:.2f}%" if isinstance(pct_val, (int, float)) else _format_display_val(pct_val),
    }
    exp_rows_html = dict_rows_html(exp_dict, "No measurements recorded.")

    sim_section_html = ""
    if snap.simulated_telemetry:
        sim_section_html = f"""
        <h2>Simulated Telemetry (Non-Physical Model Output)</h2>
        <table>
          <thead><tr><th>Simulated Metric</th><th>Value</th></tr></thead>
          <tbody>{dict_rows_html(snap.simulated_telemetry, 'None')}</tbody>
        </table>
        """

    clean_summary_html = "<br><br>".join(
        html.escape(p.strip())
        for p in (snap.summary or "No experimental narrative logged for this session.").split("\n\n")
        if p.strip()
    )

    html_content = f"""<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Lab Report: {html.escape(snap.experiment_title)}</title>
  <style>
    body {{ font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; padding: 40px 20px; color: #1e293b; background: #f8fafc; margin: 0; line-height: 1.6; }}
    .container {{ max-width: 820px; margin: 0 auto; background: #ffffff; padding: 40px; border-radius: 16px; box-shadow: 0 4px 20px rgba(0, 0, 0, 0.05); border: 1px solid #e2e8f0; }}
    h1 {{ color: #0891b2; font-size: 24px; margin: 0 0 6px 0; border-bottom: 3px solid #0891b2; padding-bottom: 12px; }}
    .subtitle {{ color: #475569; font-size: 15px; font-weight: 600; margin-bottom: 20px; }}
    .meta-box {{ display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 12px; background: #f1f5f9; padding: 16px 20px; border-radius: 10px; margin-bottom: 26px; font-size: 13px; }}
    .meta-item span {{ display: block; color: #64748b; font-size: 11px; text-transform: uppercase; font-weight: 700; letter-spacing: 0.5px; }}
    .meta-item strong {{ color: #0f172a; font-size: 13px; }}
    h2 {{ color: #0e7490; font-size: 14px; text-transform: uppercase; letter-spacing: 0.5px; margin-top: 26px; margin-bottom: 10px; border-bottom: 1px solid #e2e8f0; padding-bottom: 6px; }}
    table {{ width: 100%; border-collapse: collapse; margin-top: 8px; font-size: 13px; }}
    th {{ background: #0891b2; color: #ffffff; text-align: left; padding: 9px 14px; font-weight: 700; font-size: 11px; text-transform: uppercase; letter-spacing: 0.5px; }}
    .summary-box {{ background: #f0f9ff; border-left: 4px solid #0891b2; padding: 16px 20px; border-radius: 8px; margin-top: 12px; font-size: 13.5px; color: #0f172a; line-height: 1.65; }}
    .footer {{ margin-top: 34px; font-size: 11.5px; color: #64748b; text-align: center; border-top: 1px solid #e2e8f0; padding-top: 18px; }}
  </style>
</head>
<body>
  <div class="container">
    <h1>NEUROLAB AI — SCIENTIFIC LAB REPORT</h1>
    <div class="subtitle">{html.escape(snap.experiment_title)}</div>

    <div class="meta-box">
      <div class="meta-item"><span>Student / Reporter</span><strong>{html.escape(snap.student_name)}</strong></div>
      <div class="meta-item"><span>Generated At</span><strong>{html.escape(snap.generated_at)}</strong></div>
      <div class="meta-item"><span>Experiment Identity</span><strong>{html.escape(snap.experiment_type)} ({html.escape(snap.experiment_id)})</strong></div>
      <div class="meta-item"><span>Report Origin</span><strong>{html.escape(snap.report_origin)}</strong></div>
      <div class="meta-item"><span>Measurement Source</span><strong>{html.escape(snap.measurement_source_label)}</strong></div>
      <div class="meta-item"><span>Calculation Method</span><strong>{html.escape(snap.calculation_method)}</strong></div>
      <div class="meta-item"><span>Storage &amp; Cloud Sync</span><strong>{html.escape(snap.storage_sync_status.label)}</strong></div>
      <div class="meta-item"><span>Content Integrity Digest (SHA-256)</span><strong style="font-family: monospace;">{html.escape(content_digest)}</strong></div>
      <div class="meta-item" style="grid-column: 1 / -1;">
        <span>Verification Status &amp; Actual Scope</span>
        <strong>{html.escape(snap.verification_status.label)}</strong>
        <div style="font-size: 12px; color: #475569; margin-top: 4px;">{html.escape(snap.verification_status.scope)}</div>
      </div>
    </div>

    <h2>Experiment Configuration (Input Parameters)</h2>
    <table><thead><tr><th>Parameter</th><th>Configured Value</th></tr></thead><tbody>{config_rows_html}</tbody></table>

    <h2>Theoretical Predictions (Analytical Model)</h2>
    <table><thead><tr><th>Theoretical Quantity</th><th>Predicted Value</th></tr></thead><tbody>{theo_rows_html}</tbody></table>

    <h2>Recorded Trials &amp; Experimental Statistics</h2>
    <table><thead><tr><th>Metric / Observation</th><th>Value</th></tr></thead><tbody>{exp_rows_html}</tbody></table>

    {sim_section_html}

    <h2>Scientific Analysis &amp; Summary</h2>
    <div class="summary-box">{clean_summary_html}</div>

    <div class="footer">
      {html.escape(snap.report_origin)} by NeuroLab AI • Content Integrity Digest (SHA-256): {html.escape(content_digest)} • Digest detects payload tampering only; it does not certify physical measurement authenticity.
    </div>
  </div>
</body>
</html>
"""
    with open(target_path, "w", encoding="utf-8") as f:
        f.write(html_content)
    logger.info(f"Generated HTML lab report at {target_path}")


def build_lab_report(
    experiment_name: str,
    student_name: str = "NeuroLab Scholar",
    metrics: Optional[Dict[str, Any]] = None,
    ai_summary: str = "",
    preferred_format: str = "pdf",
    report_snapshot: Optional[Dict[str, Any]] = None,
) -> Tuple[str, str, str]:
    """
    Builds a provenance-aware lab report and saves it to REPORTS_DIR.
    Returns: (filename, relative_download_url, format_used)
    """
    metrics = metrics or {}
    uid = uuid.uuid4().hex[:10]
    clean_exp_name = re.sub(r"[^a-zA-Z0-9_]", "_", experiment_name.lower().strip())[:30]

    if preferred_format.lower() == "pdf":
        filename = f"neurolab_report_{clean_exp_name}_{uid}.pdf"
        target_path = os.path.join(REPORTS_DIR, filename)
        pdf_success = generate_pdf_report(
            experiment_name=experiment_name,
            student_name=student_name,
            metrics=metrics,
            ai_summary=ai_summary,
            target_path=target_path,
            report_snapshot=report_snapshot,
        )
        if pdf_success:
            return filename, f"/api/experiments/reports/{filename}", "pdf"

    filename = f"neurolab_report_{clean_exp_name}_{uid}.html"
    target_path = os.path.join(REPORTS_DIR, filename)
    generate_html_report(
        experiment_name=experiment_name,
        student_name=student_name,
        metrics=metrics,
        ai_summary=ai_summary,
        target_path=target_path,
        report_snapshot=report_snapshot,
    )
    return filename, f"/api/experiments/reports/{filename}", "html"
